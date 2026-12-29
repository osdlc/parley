/**
 * The canvas layout: a document with `layout: "canvas"` lays its blocks out as cards on a plane the
 * reader pans and zooms. Fit frames every card, the zoom keys and the zoom control zoom, Show in
 * page pans and zooms to a place, Layout picks Linear or Canvas per document in this browser, and
 * a phone and print read one column.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn, showConversation, showTab } from './panes.ts'

const DOC = 'canvas-board'
const LINEAR = 'linear-board'
const REWRITE = 'rewrite-board'
const PLACE = 'place-board'
const RELOAD = 'reload-board'
const NAMES = 'names-board'
const svg = (w: number, h: number) =>
  `data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22${w}%22 height=%22${h}%22%3E%3Crect width=%22${w}%22 height=%22${h}%22 fill=%22%23888%22/%3E%3C/svg%3E`
let blocks: unknown[] = []
let questions: unknown[] = []
const board = (id: string, layout: string, extra: unknown[] = []) => ({
  id,
  title: `Board ${layout}`,
  created: '2026-12-25',
  layout,
  blocks: [...extra, ...blocks],
  questions,
})
const AT = '2026-12-25T10:00:00.000Z'
const WAIT = { timeout: 15_000 }
const example = (path: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'examples', path), 'utf8')) as {
    blocks: unknown[]
    questions?: unknown[]
  }

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-canvas-'))
  mkdirSync(join(base, 'docs'))
  // Headings, prose, a trace and questions, then a workflow whose steps are diagram nodes.
  const plan = example('process/release-plan.json')
  const flow = example('process/pr-review.json')
  // A picture, to load late in one test.
  blocks = [
    ...plan.blocks,
    { type: 'figure', id: 'shot', src: svg(400, 200), alt: 'a grey box' },
    ...flow.blocks,
  ]
  questions = plan.questions ?? []
  for (const [id, layout] of [
    [DOC, 'canvas'],
    [LINEAR, 'linear'],
    [REWRITE, 'canvas'],
    [PLACE, 'canvas'],
    [RELOAD, 'canvas'],
  ] as const) {
    writeFileSync(join(base, 'docs', `${id}.json`), JSON.stringify(board(id, layout)))
    writeFileSync(
      join(base, 'docs', `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), settings: { intro: AT } }),
    )
  }
  // A block with no title.
  writeFileSync(
    join(base, 'docs', `${NAMES}.json`),
    JSON.stringify(
      board(NAMES, 'canvas', [
        {
          type: 'prose',
          id: 'note',
          text: 'Read **the plan** through before the [rollout](#rollout) starts.',
        },
      ]),
    ),
  )
  // Many threads on one item.
  writeFileSync(
    join(base, 'docs', `${NAMES}.answers.json`),
    JSON.stringify({
      ...emptyAnswers(NAMES),
      settings: { intro: AT },
      comments: Array.from({ length: 24 }, (_, i) => ({
        id: `c${i}`,
        node: 'scope',
        text: `Thread ${i} on what ships.`,
        at: AT,
        sent: AT,
      })),
    }),
  )
  server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

async function open(
  doc = DOC,
  { width = 1440, height = 900, init = '', touch = false } = {},
): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch })
  const page = cspSafe(await context.newPage()) as Page
  // Each test starts with the conversation closed, so the plane has the whole width.
  await page.addInitScript(
    `try { if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.setItem('parley:pane:right', '0'); ${init} } } catch {}`,
  )
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(`/saved/.test(document.querySelector('#persist').textContent)`)
  return page
}
const Z = `Number(getComputedStyle(document.querySelector('#left')).getPropertyValue('--z'))`
const zoom = (page: Page) => page.evaluate<number>(Z)
const canvas = (page: Page) => page.evaluate<boolean>(`document.body.classList.contains('canvas')`)
interface Box {
  l: number
  t: number
  r: number
  b: number
}
/** Every card's box on screen, and the reading pane's. */
const boxes = (page: Page) =>
  page.evaluate<{ view: Box; cards: Box[] }>(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom } }
    const cards = Array.from(document.querySelectorAll('.left-inner > :not(.pins)'))
    return { view: r(document.querySelector('#left')), cards: cards.map(r) }
  })()`)
/** Each card's column and its box in the reading pane (a banner may move the pane), by id. */
const cards = (page: Page) =>
  page.evaluate<Record<string, { col: string; x: number; y: number; r: number; b: number }>>(
    `(() => { const v = document.querySelector('#left').getBoundingClientRect(); return Object.fromEntries(Array.from(document.querySelectorAll('.left-inner > [id]')).map((c) => { const b = c.getBoundingClientRect(); return [c.id, { col: c.dataset.cv, x: b.left - v.left, y: b.top - v.top, r: b.right - v.left, b: b.bottom - v.top }] })) })()`,
  )
/**
 * Waits for the plane to stop: its zoom and scroll the same over five frames in a row. A glide
 * steps on animation frames, which a busy machine draws late, so a fixed wait can end mid-glide.
 */
const STILL = `new Promise((done) => {
  const left = document.querySelector('#left')
  const at = () => [getComputedStyle(left).getPropertyValue('--z'), left.scrollLeft, left.scrollTop].join()
  let last = at(), still = 0
  const frame = () => {
    const now = at()
    still = now === last ? still + 1 : 0
    last = now
    if (still >= 5) done(true)
    else requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
})`
/** The wait it had, for what starts late (a layout after a swap), then until the plane is still. */
const settle = async (page: Page) => {
  await page.waitForTimeout(600)
  await page.evaluate(STILL)
}
const scrolled = (page: Page) =>
  page.evaluate<number>(
    `document.querySelector('#left').scrollLeft + document.querySelector('#left').scrollTop`,
  )

test('a canvas document lays its blocks out as cards that do not overlap', async () => {
  const page = await open()
  expect(await canvas(page)).toBe(true)
  await expect(page.locator('#cv-foot')).toBeVisible()
  const { cards } = await boxes(page)
  expect(cards.length).toBeGreaterThan(5)
  for (const [i, a] of cards.entries())
    for (const b of cards.slice(i + 1))
      expect(a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1).toBe(true)
  // Prose is a narrow card, the workflow a wide one.
  const widths = await page.evaluate<boolean[]>(
    `['#block-review', '.left-inner > .doc-head'].map((s) => document.querySelector(s).classList.contains('cv-wide'))`,
  )
  expect(widths).toEqual([true, false])
  await page.context().close()
})

test('Fit frames every card, and the zoom keys and the zoom control zoom', async () => {
  const page = await open()
  const fit = await zoom(page)
  expect(fit).toBeLessThan(1)
  const inside = async () => {
    const { view, cards } = await boxes(page)
    return cards.every(
      (c) => c.l >= view.l - 1 && c.r <= view.r + 1 && c.t >= view.t - 1 && c.b <= view.b + 1,
    )
  }
  expect(await inside()).toBe(true)
  await page.keyboard.press('+')
  await page.waitForFunction(`${Z} > ${fit * 1.2}`, undefined, WAIT)
  await expect(page.locator('#cv-zoom .cv-z')).toHaveText(`${Math.round(fit * 125)}%`)
  await page.keyboard.press('-')
  await page.keyboard.press('-')
  await page.waitForFunction(`${Z} < ${fit * 0.9}`, undefined, WAIT)
  await page.click('#cv-zoom [data-cv="+"]')
  await page.click('#cv-zoom [data-cv="+"]')
  await page.waitForFunction(`${Z} > ${fit * 1.1}`, undefined, WAIT)
  await page.click('#cv-zoom [data-cv="0"]')
  await page.waitForFunction(
    `Math.abs(Number(getComputedStyle(document.querySelector('#left')).getPropertyValue('--z')) - ${fit}) < 0.001`,
    undefined,
    WAIT,
  )
  expect(await inside()).toBe(true)
  // Ctrl and the wheel zoom at the pointer.
  await page.mouse.move(700, 450)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -200)
  await page.keyboard.up('Control')
  await page.waitForFunction(`${Z} > ${fit * 1.1}`, undefined, WAIT)
  await page.context().close()
})

test('a drag on the empty plane pans it', async () => {
  const page = await open()
  await page.click('#cv-zoom [data-cv="+"]')
  await page.click('#cv-zoom [data-cv="+"]')
  await page.click('#cv-zoom [data-cv="+"]')
  await page.waitForTimeout(500)
  const before = await scrolled(page)
  // A point of the plane with no card on it.
  const at = await page.evaluate<{ x: number; y: number }>(`(() => {
    const l = document.querySelector('#left'), v = l.getBoundingClientRect()
    for (let y = v.top + 80; y < v.bottom - 80; y += 10)
      for (let x = v.left + 120; x < v.right - 40; x += 10) if (document.elementFromPoint(x, y) === l) return { x, y }
  })()`)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x - 100, at.y - 50, { steps: 5 })
  await page.mouse.up()
  expect(await scrolled(page)).toBeGreaterThan(before)
  await page.context().close()
})

test('Show in page pans and zooms to a diagram node, and flashes it', async () => {
  const page = await open()
  const fit = await zoom(page)
  await page.click('#left [data-node="w-open"]')
  await showConversation(page)
  await page.click('#show-here')
  await page.waitForFunction(
    `document.querySelector('#left [data-node="w-open"]').classList.contains('goto-flash')`,
    undefined,
    WAIT,
  )
  await page.waitForTimeout(600)
  expect(await zoom(page)).toBeGreaterThan(Math.max(fit, 0.84))
  const { node, view } = await page.evaluate<{
    node: { x: number; t: number; b: number }
    view: Box
  }>(`(() => {
    const b = document.querySelector('#left [data-node="w-open"]').getBoundingClientRect()
    const v = document.querySelector('#left').getBoundingClientRect()
    return { node: { x: (b.left + b.right) / 2, t: b.top, b: b.bottom }, view: { l: v.left, r: v.right, t: v.top, b: v.bottom } }
  })()`)
  expect(node.x).toBeGreaterThan(view.l)
  expect(node.x).toBeLessThan(view.r)
  expect(node.t).toBeGreaterThan(view.t)
  expect(node.b).toBeLessThan(view.b)
  await page.context().close()
})

test('a diagram node opens its callout under it, inside its card, and it stays there as the plane zooms', async () => {
  const page = await open()
  await page.click('#left [data-node="w-open"]')
  await page.waitForFunction(`document.querySelector('#callout')`, undefined, WAIT)
  // The plane comes to a size to read the callout, and no fold opens to push the cards.
  await page.waitForFunction(`${Z} >= 0.6`, undefined, WAIT)
  await page.waitForTimeout(500)
  expect(
    await page.evaluate<number>(`document.querySelectorAll('#left .at-node[open]').length`),
  ).toBe(0)
  const place = () =>
    page.evaluate<{
      gap: number
      mid: number
      tip: number
      inCard: boolean
      seen: boolean
    }>(`(() => {
      const n = document.querySelector('#left [data-node="w-open"]').getBoundingClientRect(), c = document.querySelector('#callout'), r = c.getBoundingClientRect(), v = document.querySelector('#left').getBoundingClientRect()
      const z = ${Z}, tip = parseFloat(getComputedStyle(c).getPropertyValue('--tip')) * z
      return { gap: (r.top - n.bottom) / z, mid: (n.left + n.right) / 2, tip: r.left + tip, inCard: !!c.closest('.left-inner > *'), seen: r.top >= v.top && r.bottom <= v.bottom && r.left >= v.left && r.right <= v.right }
    })()`)
  const at = await place()
  expect(at.inCard).toBe(true)
  expect(at.seen).toBe(true)
  expect(at.gap).toBeCloseTo(10, 0)
  expect(Math.abs(at.tip - at.mid)).toBeLessThan(3)
  await page.keyboard.press('-')
  await page.waitForTimeout(600)
  const out = await place()
  expect(out.gap).toBeCloseTo(10, 0)
  expect(Math.abs(out.tip - out.mid)).toBeLessThan(3)
  await page.context().close()
})

test('a heading and the block after it are one card', async () => {
  const page = await open()
  const pairs = await page.evaluate<
    { joined: boolean; same: boolean }[]
  >(`Array.from(document.querySelectorAll('.left-inner > .heading-block.cv-lead')).map((h) => {
    const a = h.getBoundingClientRect(), b = h.nextElementSibling.getBoundingClientRect()
    return { joined: h.nextElementSibling.classList.contains('cv-led') && Math.abs(a.bottom - b.top) < 1, same: Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1 }
  })`)
  expect(pairs.length).toBeGreaterThan(0)
  for (const p of pairs) expect(p).toEqual({ joined: true, same: true })
  await page.context().close()
})

test('the zoom keys are listed only on a canvas', async () => {
  const listed = async (page: Page) => {
    await page.keyboard.press('ControlOrMeta+K')
    await page.fill('#palette-input', 'zoom the canvas')
    const n = await page.evaluate<number>(
      `Array.from(document.querySelectorAll('#palette-list .pal-label')).filter((e) => /canvas/.test(e.textContent)).length`,
    )
    const keys = await page.evaluate<string>(
      `getComputedStyle(document.querySelector('.keylist dt.cv-only')).display`,
    )
    return { n, shown: keys !== 'none' }
  }
  const page = await open()
  expect(await listed(page)).toEqual({ n: 2, shown: true })
  const flat = await open(LINEAR)
  expect(await listed(flat)).toEqual({ n: 0, shown: false })
  await page.context().close()
  await flat.context().close()
})

// An open panel is a margin of the plane in every mode, so no card is ever under it. Either style
// floats a pinned conversation below 1000 px, and a Rail or Hover one at any width. A floating
// conversation is as tall as what it holds.
for (const [style, width, mode] of [
  ['islands', 900, 'pinned'],
  ['bars', 900, 'pinned'],
  ['islands', 1000, 'hover'],
  ['islands', 1280, 'rail'],
  ['bars', 1000, 'hover'],
  ['bars', 1280, 'rail'],
] as const) {
  test(`${style} at ${width} px, ${mode}: an open conversation insets the plane and the banners, as tall as it needs`, async () => {
    const page = await open(DOC, {
      width,
      height: 860,
      init: `localStorage.setItem('parley:style', '${style}'); localStorage.setItem('parley:pane:right:mode', '${mode}')`,
    })
    await page.click('#left [data-node="scope"]')
    await page.keyboard.press(']')
    await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
    await page.click('#tab-threads')
    await settle(page)
    const r = await page.evaluate<{
      float: boolean
      plane: number
      foot: number
      conv: number
      h: number
      room: number
      over: number
      banners: number
    }>(
      `(() => { const c = document.querySelector('#conv'), l = document.querySelector('#left'), b = c.getBoundingClientRect(); const n = document.querySelector('.banners'), nb = n.getBoundingClientRect(), ns = getComputedStyle(n); return { float: document.body.classList.contains('right-float'), plane: l.getBoundingClientRect().right, foot: document.querySelector('#cv-foot').getBoundingClientRect().right, conv: b.left, h: b.height, room: l.clientHeight, over: c.scrollHeight - c.clientHeight, banners: nb.right - parseFloat(ns.paddingRight) } })()`,
    )
    expect(r.float).toBe(true)
    expect(r.plane).toBeLessThanOrEqual(r.conv + 1)
    expect(r.foot).toBeLessThanOrEqual(r.conv + 1)
    // The banners' words, the how-to strip among them, end where the card starts too.
    expect(r.banners).toBeLessThanOrEqual(r.conv + 1)
    // An item with no threads: a short card, and nothing in it cut off.
    expect(r.h).toBeLessThan(r.room / 2)
    expect(r.over).toBeLessThanOrEqual(1)
    // Scrolled all the way right, the last card is in view, clear of the card.
    const far = await page.evaluate<{ last: number; edge: number }>(
      `(() => { const l = document.querySelector('#left'); l.scrollLeft = l.scrollWidth; const v = l.getBoundingClientRect(); return { last: Math.max(...Array.from(document.querySelectorAll('.left-inner > [id]')).map((c) => c.getBoundingClientRect().right)), edge: v.left + l.clientWidth } })()`,
    )
    expect(far.last).toBeLessThanOrEqual(far.edge + 1)
    expect(far.last).toBeLessThanOrEqual(r.conv + 1)
    await page.context().close()
  })
}

for (const [style, width] of [
  ['islands', 1000],
  ['islands', 1280],
  ['bars', 1000],
  ['bars', 1280],
] as const) {
  test(`${style} at ${width} px: the contents open over the plane inset it and the banners from the left`, async () => {
    const page = await open(DOC, {
      width,
      height: 860,
      init: `localStorage.setItem('parley:style', '${style}'); localStorage.setItem('parley:pane:nav:mode', 'hover')`,
    })
    await page.keyboard.press('[')
    await page.waitForFunction(`document.body.classList.contains('nav-open')`, undefined, WAIT)
    await settle(page)
    const r = await page.evaluate<{ float: boolean; plane: number; nav: number; banners: number }>(
      `(() => { const n = document.querySelector('.banners'), nb = n.getBoundingClientRect(), ns = getComputedStyle(n); return { float: document.body.classList.contains('nav-float'), plane: document.querySelector('#left').getBoundingClientRect().left, nav: document.querySelector('#nav-pane').getBoundingClientRect().right, banners: nb.left + parseFloat(ns.paddingLeft) } })()`,
    )
    expect(r.float).toBe(true)
    expect(r.plane).toBeGreaterThanOrEqual(r.nav - 1)
    expect(r.banners).toBeGreaterThanOrEqual(r.nav - 1)
    await page.context().close()
  })
}

test('a pinned conversation where there is room insets the plane', async () => {
  const page = await open(DOC, { init: `localStorage.setItem('parley:pane:right:mode', 'pinned')` })
  await page.keyboard.press(']')
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await page.waitForTimeout(400)
  const r = await page.evaluate<{ plane: number; conv: number; foot: number }>(
    `(() => ({ plane: document.querySelector('#left').getBoundingClientRect().right, conv: document.querySelector('#conv').getBoundingClientRect().left, foot: document.querySelector('#cv-foot').getBoundingClientRect().right }))()`,
  )
  expect(r.plane).toBeLessThanOrEqual(r.conv + 1)
  expect(r.foot).toBeLessThanOrEqual(r.conv + 1)
  await page.context().close()
})

test('an untitled block is named by its first words, in the item line and the contents', async () => {
  const page = await open(NAMES, { width: 1280 })
  await page.click('#left [data-node="note"]')
  await showTab(page, 'threads')
  const name = await page.locator('#here-name b').textContent()
  expect(name).toBe('Read the plan through before the')
  // The contents give it one row under that name, not a fold named for its type.
  const rows = await page.evaluate<string[]>(
    `Array.from(document.querySelectorAll('#nav-pane .nav-title')).map((t) => t.textContent)`,
  )
  expect(rows).not.toContain('prose')
  expect(rows).toContain(name)
  // A figure with no title goes by its words for the eye, not by "figure".
  await page.click('#left [data-node="shot"]')
  await expect(page.locator('#here-name b')).toHaveText('a grey box')
  await page.context().close()
})

test("a floating conversation with many threads stops at the plane's bottom edge and scrolls inside", async () => {
  const page = await open(NAMES, {
    width: 900,
    height: 760,
    init: `localStorage.setItem('parley:pane:right:mode', 'pinned')`,
  })
  await page.click('#left [data-node="scope"]')
  await showTab(page, 'threads')
  await settle(page)
  const r = await page.evaluate<{ bottom: number; foot: number; inner: number; held: number }>(
    `(() => { const c = document.querySelector('#conv').getBoundingClientRect(), p = document.querySelector('#right'); return { bottom: c.bottom, foot: document.querySelector('#cv-foot').getBoundingClientRect().top, inner: p.scrollHeight, held: p.clientHeight } })()`,
  )
  expect(r.bottom).toBeLessThanOrEqual(r.foot + 1)
  expect(r.inner).toBeGreaterThan(r.held + 100)
  await page.context().close()
})

test('opening and closing a panel after the reader moved the plane keeps the place', async () => {
  const page = await open(DOC, {
    width: 1280,
    init: `localStorage.setItem('parley:pane:right:mode', 'hover')`,
  })
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await settle(page)
  await page.evaluate(`document.querySelector('#left').scrollTo(300, 200)`)
  await settle(page)
  const at = async () => ({
    z: await zoom(page),
    x: await scrolled(page),
    card: (await cards(page))['block-db-ops'],
  })
  const was = await at()
  await page.keyboard.press(']')
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await settle(page)
  expect(await at()).toEqual(was)
  await page.keyboard.press(']')
  await page.waitForFunction(`!document.body.classList.contains('right-open')`, undefined, WAIT)
  await settle(page)
  expect(await at()).toEqual(was)
  await page.context().close()
})

for (const width of [820, 900]) {
  test(`at ${width} px a pinned conversation and the contents on Hover leave the plane room to read`, async () => {
    const page = await open(DOC, {
      width,
      init: `localStorage.setItem('parley:pane:right:mode', 'pinned'); localStorage.setItem('parley:pane:nav:mode', 'hover')`,
    })
    await page.keyboard.press(']')
    await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
    await page.keyboard.press('[')
    await page.waitForFunction(`document.body.classList.contains('nav-open')`, undefined, WAIT)
    await settle(page)
    const room = () =>
      page.evaluate<{ w: number; both: boolean }>(
        `({ w: document.querySelector('#left').clientWidth, both: document.body.classList.contains('nav-open') && document.body.classList.contains('right-open') })`,
      )
    // The contents opened last stay; the conversation closes, as on a phone.
    expect(await room()).toEqual({ w: expect.any(Number), both: false })
    expect((await room()).w).toBeGreaterThanOrEqual(200)
    expect(await zoom(page)).toBeGreaterThan(0)
    await page.context().close()
  })
}

test('a pinned conversation the contents crowd out comes back when they close', async () => {
  const page = await open(DOC, {
    width: 900,
    init: `localStorage.setItem('parley:pane:right:mode', 'pinned')`,
  })
  await page.keyboard.press(']')
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  const opens = (k: string) =>
    page.waitForFunction(`document.body.classList.contains('${k}-open')`, undefined, WAIT)
  const shuts = (k: string) =>
    page.waitForFunction(`!document.body.classList.contains('${k}-open')`, undefined, WAIT)
  // The pointer passes over the thumb: the contents open and close again.
  const t = (await page.locator('#thumb').boundingBox())!
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
  await opens('nav')
  await shuts('right')
  await page.mouse.move(450, 500)
  await shuts('nav')
  await opens('right')
  // The same from the keyboard.
  await page.keyboard.press('[')
  await opens('nav')
  await shuts('right')
  await page.keyboard.press('Escape')
  await shuts('nav')
  await opens('right')
  await page.context().close()
})

test('a conversation crowded out and then set to Hover stays closed when the contents close', async () => {
  const page = await open(DOC, {
    width: 900,
    init: `localStorage.setItem('parley:pane:right:mode', 'pinned')`,
  })
  await page.keyboard.press(']')
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await page.keyboard.press('[')
  await page.waitForFunction(
    `document.body.classList.contains('nav-open') && !document.body.classList.contains('right-open')`,
    undefined,
    WAIT,
  )
  // Its menu picks Hover while it is closed, as another tab's pick would.
  await page.evaluate(
    `document.querySelector('.panel-at[data-panel="right"] [data-panel-mode="hover"]').click()`,
  )
  await page.keyboard.press('Escape')
  await page.waitForFunction(`!document.body.classList.contains('nav-open')`, undefined, WAIT)
  await settle(page)
  expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(false)
  await page.context().close()
})

test("closing the contents gives the focus back to a pinned conversation's button", async () => {
  const page = await open(DOC, {
    width: 1280,
    init: `localStorage.setItem('parley:pane:right:mode', 'pinned')`,
  })
  await page.focus('#talk')
  await page.keyboard.press('[')
  await page.waitForFunction(`document.body.classList.contains('nav-open')`, undefined, WAIT)
  await page.keyboard.press('Escape')
  await page.waitForFunction(`!document.body.classList.contains('nav-open')`, undefined, WAIT)
  expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('talk')
  expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(false)
  await page.context().close()
})

test('a window too short for the plane still zooms above 0', async () => {
  const page = await open(DOC, { width: 1280, height: 100 })
  await settle(page)
  expect(await zoom(page)).toBeGreaterThan(0)
  await page.context().close()
})

test('a window that narrows with both panels open closes the contents and keeps the plane readable', async () => {
  const page = await open(DOC, {
    width: 1280,
    init: `localStorage.setItem('parley:pane:right:mode', 'pinned'); localStorage.setItem('parley:pane:nav:mode', 'hover')`,
  })
  await page.keyboard.press(']')
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await page.keyboard.press('[')
  await page.waitForFunction(`document.body.classList.contains('nav-open')`, undefined, WAIT)
  await page.setViewportSize({ width: 900, height: 900 })
  await page.waitForFunction(`!document.body.classList.contains('nav-open')`, undefined, WAIT)
  await settle(page)
  expect(
    await page.evaluate<number>(`document.querySelector('#left').clientWidth`),
  ).toBeGreaterThanOrEqual(200)
  expect(await zoom(page)).toBeGreaterThan(0)
  await page.context().close()
})

test('Layout still picks Canvas when the browser keeps nothing', async () => {
  const page = await open(LINEAR, {
    init: `for (const k of ['getItem', 'setItem', 'removeItem']) Storage.prototype[k] = () => { throw new Error('blocked') }`,
  })
  await pressIn(page, '#corner-more [data-layout-choice="canvas"]')
  expect(await canvas(page)).toBe(true)
  await expect(page.locator('#corner-more [data-layout-choice="canvas"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await pressIn(page, '#corner-more [data-layout-choice="linear"]')
  expect(await canvas(page)).toBe(false)
  await page.context().close()
})

test('a rewrite keeps each card in its column and the card in view where it was', async () => {
  const page = await open(REWRITE)
  await page.click('#left [data-node="w-open"]')
  await page.waitForFunction(`document.querySelector('#callout')`, undefined, WAIT)
  await settle(page)
  const id = await page.evaluate<string>(
    `document.querySelector('#left [data-node="w-open"]').closest('.left-inner > *').id`,
  )
  const [z, before] = [await zoom(page), await cards(page)]
  writeFileSync(
    join(base, 'docs', `${REWRITE}.json`),
    JSON.stringify(
      board(REWRITE, 'canvas', [
        {
          type: 'prose',
          id: 'added',
          title: 'Added',
          text: 'A paragraph the agent added at the top. '.repeat(8),
        },
      ]),
    ),
  )
  await page.waitForFunction(`document.querySelector('#block-added')`, undefined, WAIT)
  await settle(page)
  const after = await cards(page)
  expect(await zoom(page)).toBeCloseTo(z, 3)
  expect(Math.abs(after[id]!.x - before[id]!.x)).toBeLessThan(2)
  expect(Math.abs(after[id]!.y - before[id]!.y)).toBeLessThan(2)
  for (const k of Object.keys(before)) expect(after[k]?.col).toBe(before[k]!.col)
  await page.context().close()
})

test('a picture that loads after the reader moved the plane leaves the columns alone', async () => {
  const page = await open()
  await page.keyboard.press('+')
  await settle(page)
  const before = await cards(page)
  await page.evaluate(
    `document.querySelector('#block-shot img').src = ${JSON.stringify(svg(300, 900))}`,
  )
  await page.waitForFunction(
    `document.querySelector('#block-shot img').naturalHeight === 900`,
    undefined,
    WAIT,
  )
  await settle(page)
  const after = await cards(page)
  for (const k of Object.keys(before)) expect(after[k]!.col).toBe(before[k]!.col)
  expect(
    await page.evaluate<boolean>(
      `document.querySelector('#block-shot').classList.contains('cv-wide')`,
    ),
  ).toBe(false)
  await page.context().close()
})

test('j and k on a small plane zoom to the item, at a size to read', async () => {
  const page = await open()
  expect(await zoom(page)).toBeLessThan(0.5)
  await page.keyboard.press('j')
  // A key pressed mid-glide finds the next item already in view, and the glide then ends on the
  // first: a busy machine sends the second key late.
  await settle(page)
  await page.keyboard.press('j')
  await settle(page)
  expect(await zoom(page)).toBeGreaterThanOrEqual(0.6)
  const seen = await page.evaluate<boolean>(`(() => {
    const el = document.querySelector('#left .on[data-node]'), b = el.getBoundingClientRect(), v = document.querySelector('#left').getBoundingClientRect()
    return b.left >= v.left && b.right <= v.right && b.top >= v.top && b.bottom <= v.bottom
  })()`)
  expect(seen).toBe(true)
  await page.context().close()
})

test('Show in page keeps a wide card clear of a conversation open over the plane', async () => {
  const page = await open(DOC, {
    width: 1280,
    init: `localStorage.setItem('parley:pane:right:mode', 'hover')`,
  })
  expect(
    await page.evaluate<boolean>(
      `document.querySelector('#block-db-ops').classList.contains('cv-wide')`,
    ),
  ).toBe(true)
  // A row of the wide card is as wide as the card.
  await page.click('#left [data-node="op-add"] .title')
  await page.keyboard.press(']')
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await page.click('#tab-threads')
  await page.click('#show-here')
  await settle(page)
  const r = await page.evaluate<{
    w: number
    l: number
    r: number
    pane: number
    conv: number
    z: number
  }>(
    `(() => { const b = document.querySelector('#left [data-node="op-add"]').getBoundingClientRect(); return { w: b.width, l: b.left, r: b.right, pane: document.querySelector('#left').getBoundingClientRect().left, conv: document.querySelector('#conv').getBoundingClientRect().left, z: ${Z} } })()`,
  )
  expect(r.z).toBeGreaterThanOrEqual(0.6)
  expect(r.w).toBeGreaterThan(600)
  expect(r.l).toBeGreaterThanOrEqual(r.pane)
  expect(r.r).toBeLessThanOrEqual(r.conv)
  await page.context().close()
})

test('a plain wheel scrolls a linear page, and Space with a drag pans over a diagram node without selecting it', async () => {
  const flat = await open(LINEAR)
  await flat.mouse.move(600, 450)
  await flat.mouse.wheel(0, 600)
  await flat.waitForFunction(`document.querySelector('#left').scrollTop > 0`, undefined, WAIT)
  await flat.context().close()
  const page = await open()
  const node = page.locator('#left [data-node="w-open"]')
  // Zoom in on the node, so the plane has room to pan and the node stays under the pointer.
  let b = (await node.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -300)
  await page.keyboard.up('Control')
  await settle(page)
  b = (await node.boundingBox())!
  const before = await scrolled(page)
  await page.keyboard.down('Space')
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 - 120, b.y + b.height / 2 - 60, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  expect(await scrolled(page)).not.toBe(before)
  await expect(node).not.toHaveClass(/\bon\b/)
  // A plain click on the node does select it.
  await node.click()
  await expect(node).toHaveClass(/\bon\b/)
  await page.context().close()
})

test('the bottom line pans the plane, and a mark on it opens', async () => {
  const page = await open()
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await settle(page)
  const x = () => page.evaluate<number>(`document.querySelector('#left').scrollLeft`)
  const v = (await page.locator('#cv-line .cv-view').boundingBox())!
  const x0 = await x()
  await page.mouse.move(v.x + v.width / 2, v.y + v.height / 2)
  await page.mouse.down()
  await page.mouse.move(v.x + v.width / 2 + 60, v.y + v.height / 2, { steps: 4 })
  await page.mouse.up()
  expect(await x()).toBeGreaterThan(x0)
  // A press elsewhere on the line goes there.
  const line = (await page.locator('#cv-line').boundingBox())!
  const x1 = await x()
  await page.mouse.click(line.x + 4, line.y + line.height / 2)
  await page.waitForFunction(`document.querySelector('#left').scrollLeft < ${x1}`, undefined, WAIT)
  // A question's mark opens it in the conversation.
  const m = (await page.locator('#cv-line .cv-mark.q').first().boundingBox())!
  await page.mouse.click(m.x + m.width / 2, m.y + m.height / 2)
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await page.context().close()
})

test("the right-edge line's span in view is a handle: the plane moves as far as it is dragged", async () => {
  const page = await open()
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await settle(page)
  const at = () =>
    page.evaluate<{ top: number; h: number; line: number }>(
      `({ top: document.querySelector('#left').scrollTop, h: document.querySelector('#left').scrollHeight, line: document.querySelector('.line').clientHeight })`,
    )
  const a = await at()
  const v = (await page.locator('.line-view').boundingBox())!
  // Pressed near the span's lower end, it does not jump to the pointer.
  const x = v.x + v.width / 2,
    y = v.y + v.height - 3
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 30, { steps: 5 })
  await page.mouse.up()
  const b = await at()
  expect(Math.abs(b.top - a.top - (30 / a.line) * a.h)).toBeLessThan(4)
  await page.context().close()
})

test("a finger's tap on the line's span in view still opens the nearest mark; only a drag moves the plane", async () => {
  const page = await open(DOC, { touch: true })
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await settle(page)
  // The span in view over the first question's mark.
  await page.evaluate(
    `(() => { const m = document.querySelector('#line .line-mark.q').getBoundingClientRect(), l = document.querySelector('#line').getBoundingClientRect(), left = document.querySelector('#left'); left.scrollTop = (m.top + m.height / 2 - l.top) / l.height * left.scrollHeight - left.clientHeight / 2 })()`,
  )
  await settle(page)
  const m = (await page.locator('#line .line-mark.q').first().boundingBox())!
  const v = (await page.locator('.line-view').boundingBox())!
  const y = m.y + m.height / 2
  // The mark is on the span in view, where a drag would take the plane.
  expect(y > v.y - 12 && y < v.y + v.height + 12).toBe(true)
  await page.touchscreen.tap(m.x + m.width / 2, y)
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await page.context().close()
})

test('a saved place lets go once the reader scrolls: a later resize leaves the view alone', async () => {
  const page = await open(PLACE)
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await settle(page)
  writeFileSync(
    join(base, 'docs', `${PLACE}.json`),
    JSON.stringify(
      board(PLACE, 'canvas', [
        {
          type: 'prose',
          id: 'added',
          title: 'Added',
          text: 'A paragraph the agent added at the top. '.repeat(8),
        },
      ]),
    ),
  )
  await page.waitForFunction(`document.querySelector('#block-added')`, undefined, WAIT)
  await settle(page)
  // The reader scrolls with the scrollbar, then a pinned conversation opens and the pane narrows.
  await page.evaluate(`document.querySelector('#left').scrollBy(0, 300)`)
  const top = await page.evaluate<number>(`document.querySelector('#left').scrollTop`)
  await page.keyboard.press(']')
  await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
  await settle(page)
  expect(
    Math.abs((await page.evaluate<number>(`document.querySelector('#left').scrollTop`)) - top),
  ).toBeLessThan(2)
  await page.context().close()
})

test("the page's own reload puts the reader's place back", async () => {
  const page = await open(RELOAD)
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await settle(page)
  await page.evaluate(`document.querySelector('#left').scrollBy(120, 200)`)
  const [z, before] = [await zoom(page), await cards(page)]
  // The next fetch of the document answers 404, which reloads the page.
  let gone = false
  await page.route(`**/d/${RELOAD}`, (route) => {
    if (!gone && route.request().resourceType() === 'fetch') {
      gone = true
      return route.fulfill({ status: 404, body: 'gone' })
    }
    return route.continue()
  })
  const loaded = page.waitForEvent('load')
  writeFileSync(
    join(base, 'docs', `${RELOAD}.json`),
    JSON.stringify(board(RELOAD, 'canvas')) + '\n',
  )
  await loaded
  await page.waitForFunction(
    `/saved/.test(document.querySelector('#persist').textContent)`,
    undefined,
    WAIT,
  )
  await settle(page)
  expect(gone).toBe(true)
  expect(await zoom(page)).toBeCloseTo(z, 3)
  const after = await cards(page)
  for (const k of Object.keys(before)) {
    expect(after[k]!.col).toBe(before[k]!.col)
    expect(Math.abs(after[k]!.x - before[k]!.x)).toBeLessThan(2)
    expect(Math.abs(after[k]!.y - before[k]!.y)).toBeLessThan(2)
  }
  await page.context().close()
})

test('in Bars the canvas ends at a bar across its bottom', async () => {
  const page = await open(DOC, { init: `localStorage.setItem('parley:style', 'bars')` })
  const r = await page.evaluate<{ pos: string; h: number; plane: number; foot: number }>(`(() => {
    const f = document.querySelector('#cv-foot'), b = f.getBoundingClientRect()
    return { pos: getComputedStyle(f).position, h: b.height, plane: document.querySelector('#left').getBoundingClientRect().bottom, foot: b.top }
  })()`)
  expect(r.pos).toBe('relative')
  expect(r.h).toBeCloseTo(30, 0)
  expect(r.plane).toBeLessThanOrEqual(r.foot + 1)
  await page.context().close()
})

test('Layout picks Linear or Canvas for one document, and the pick outlasts a reload', async () => {
  const page = await open()
  await pressIn(page, '#corner-more [data-layout-choice="linear"]')
  expect(await canvas(page)).toBe(false)
  await expect(page.locator('#cv-foot')).toBeHidden()
  expect(await page.evaluate(`localStorage.getItem('parley:layout:canvas-board')`)).toBe('linear')
  await page.reload()
  await page.waitForFunction(`/saved/.test(document.querySelector('#persist').textContent)`)
  expect(await canvas(page)).toBe(false)
  await expect(page.locator('#layout [data-layout-choice="linear"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  // Another document keeps its own layout.
  await page.goto(`http://127.0.0.1:${port}/d/${LINEAR}`)
  await page.waitForFunction(`/saved/.test(document.querySelector('#persist').textContent)`)
  expect(await canvas(page)).toBe(false)
  // A linear document can be read as a canvas.
  await pressIn(page, '#corner-more [data-layout-choice="canvas"]')
  expect(await canvas(page)).toBe(true)
  await expect(page.locator('#corner-more [data-layout-choice="canvas"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.context().close()
})

test('a phone reads a canvas document as one column, with a note', async () => {
  const page = await open(DOC, { width: 390, height: 844 })
  expect(await canvas(page)).toBe(false)
  await expect(page.locator('#cv-note')).toBeVisible()
  await expect(page.locator('#cv-foot')).toBeHidden()
  // Wider again, it is a canvas.
  await page.setViewportSize({ width: 1280, height: 844 })
  await page.waitForFunction(`document.body.classList.contains('canvas')`, undefined, WAIT)
  await expect(page.locator('#cv-note')).toBeHidden()
  await page.context().close()
})

test('print reads a canvas document as one column', async () => {
  const page = await open()
  await page.emulateMedia({ media: 'print' })
  const looks = await page.evaluate(`(() => {
    const st = (s) => getComputedStyle(document.querySelector(s))
    return { position: st('#block-review').position, transform: st('.left-inner').transform, foot: st('#cv-foot').display }
  })()`)
  expect(looks).toEqual({ position: 'static', transform: 'none', foot: 'none' })
  await page.context().close()
})
