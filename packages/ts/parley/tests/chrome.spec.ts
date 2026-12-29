/**
 * The page's chrome in a real browser, in both styles: the contents button and its floating
 * contents, the status island, the corner island and its fold-out, the Style setting, the line
 * down the right edge, the margin pins and the `?` keys sheet. Also a phone's width, print and
 * axe. Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { renderDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { replyIn } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  click(selector: string): Promise<void>
  hover(selector: string): Promise<void>
  tap(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  mouse: {
    move(x: number, y: number, opts?: { steps: number }): Promise<void>
    click(x: number, y: number): Promise<void>
    down(): Promise<void>
    up(): Promise<void>
  }
  touchscreen: { tap(x: number, y: number): Promise<void> }
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> }
  addInitScript(script: string): Promise<void>
  emulateMedia(opts: { media?: 'print' | 'screen'; colorScheme?: 'light' | 'dark' }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  close(): Promise<void>
}
interface Browser {
  newPage(opts?: { hasTouch?: boolean }): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
let base: string
let file: string
const WAIT = { timeout: 45_000 }
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const BARS = `localStorage.setItem('parley:style', 'bars')`
const SENT = '2026-10-21T10:00:00.000Z'

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-chrome-'))
  file = join(base, 'page.html')
  const doc = JSON.parse(
    readFileSync(
      join(import.meta.dirname, '..', 'examples', 'sql', 'orders-design-review.json'),
      'utf8',
    ),
  )
  // Two threads with a place in the reading (one on quoted words with a new reply, one on an
  // item) and the whole document's conversation, which has none.
  // The first-visit card is closed, so the conversation starts closed: `orientation.spec.ts` has
  // the load with the card still due.
  const answers = {
    ...emptyAnswers(doc.id),
    settings: { intro: SENT },
    comments: [
      {
        id: 'c1',
        node: 'intro',
        text: 'Is one column enough?',
        selector: { type: 'TextQuoteSelector', exact: 'one typed column' },
        at: SENT,
        sent: SENT,
        replies: [{ id: 'm1', from: 'agent', text: 'Yes, with an enum.', at: SENT }],
      },
      { id: 'c2', node: 'op-backfill', text: 'How long does this run?', at: SENT, sent: SENT },
      { id: 'c3', node: doc.id, text: 'Thanks for the walk through.', at: SENT, sent: SENT },
    ],
  }
  writeFileSync(file, renderDoc(doc, undefined, { static: true, answers }))
})
test.afterAll(async () => {
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

/** A fresh browser profile on the static page; `init` runs before the page's own script. */
const open = async (init = '', width = 1440, hasTouch = false): Promise<Page> => {
  const page = cspSafe(await browser!.newPage({ hasTouch }))
  if (init) await page.addInitScript(init)
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`file://${file}`)
  // The marks are drawn a moment after the threads and the tree.
  await page.waitForFunction(`document.querySelector('#line .line-mark')`, undefined, WAIT)
  return page
}
const has = (page: Page, cls: string) =>
  page.evaluate<boolean>(`document.body.classList.contains('${cls}')`)
const attr = (page: Page, sel: string, name: string) =>
  page.evaluate<string | null>(`document.querySelector('${sel}').getAttribute('${name}')`)
const text = (page: Page, sel: string) =>
  page.evaluate<string>(`document.querySelector('${sel}').textContent.trim()`)
const shown = (page: Page, sel: string) =>
  page.evaluate<boolean>(
    `[...document.querySelectorAll('${sel}')].some((e) => e.getClientRects().length > 0)`,
  )
const count = (page: Page, sel: string) =>
  page.evaluate<number>(`document.querySelectorAll('${sel}').length`)
const box = (page: Page, sel: string) =>
  page.evaluate<{ x: number; y: number; width: number; height: number }>(
    `(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`,
  )
/** An element's width as laid out: an opening card is scaled while it animates. */
const layoutWidth = (page: Page, sel: string) =>
  page.evaluate<number>(`document.querySelector('${sel}').offsetWidth`)
const centre = async (page: Page, sel: string) => {
  const b = await box(page, sel)
  return [b.x + b.width / 2, b.y + b.height / 2] as const
}
const style = (page: Page) =>
  page.evaluate<string>(`document.documentElement.dataset.style || 'islands'`)
const stored = (page: Page, key: string) =>
  page.evaluate<string | null>(`localStorage.getItem('parley:${key}')`)
const scrollTop = (page: Page) => page.evaluate<number>(`document.querySelector('#left').scrollTop`)
const tab = (page: Page) =>
  page.evaluate<string>(`document.querySelector('.tabs [aria-selected="true"]').dataset.tab`)

test.describe('the contents button and the floating contents', () => {
  test('Islands is the default: both panes float and start closed', async () => {
    const page = await open()
    expect(await style(page)).toBe('islands')
    expect(await has(page, 'right-float')).toBe(true)
    expect(await has(page, 'nav-open')).toBe(false)
    expect(await has(page, 'right-open')).toBe(false)
    expect(await attr(page, '#thumb', 'aria-expanded')).toBe('false')
    expect(await attr(page, '#talk', 'aria-expanded')).toBe('false')
    expect(await shown(page, '#nav-pane')).toBe(false)
    // The reading is one column of at most 860 px.
    expect((await box(page, '.left-inner')).width).toBe(860)
    await page.close()
  })

  test('hover opens the contents over the reading and leaving closes them', async () => {
    test.setTimeout(60_000)
    const page = await open()
    const before = (await box(page, '.left-inner')).x
    await page.hover('#thumb')
    await page.waitForFunction(`document.body.classList.contains('nav-open')`, undefined, WAIT)
    expect(await attr(page, '#thumb', 'aria-expanded')).toBe('true')
    // A card over the reading: the reading does not move.
    expect((await box(page, '.left-inner')).x).toBe(before)
    // The title heads the card, beside the thumb.
    expect(await shown(page, '.top-title h1')).toBe(true)
    expect((await box(page, '.top-title h1')).width).toBeGreaterThan(50)
    // Moving from the thumb into the card keeps it open.
    await page.hover('#nav [data-node="orders"]')
    await sleep(600)
    expect(await has(page, 'nav-open')).toBe(true)
    await page.mouse.move(900, 500)
    await page.waitForFunction(`!document.body.classList.contains('nav-open')`, undefined, WAIT)
    await page.close()
  })

  test('a press holds the contents open; Esc closes them and returns the focus', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#thumb')
    expect(await has(page, 'nav-open')).toBe(true)
    await page.mouse.move(900, 500)
    await sleep(600)
    expect(await has(page, 'nav-open')).toBe(true)
    // A row picked in the contents selects its item and leaves them open.
    await page.click('#nav [data-node="orders"]')
    expect(await has(page, 'nav-open')).toBe(true)
    await page.keyboard.press('Escape')
    expect(await has(page, 'nav-open')).toBe(false)
    expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('thumb')
    // A press elsewhere closes them too, and [ opens and closes them.
    await page.click('#thumb')
    await page.click('.doc-title')
    expect(await has(page, 'nav-open')).toBe(false)
    await page.keyboard.press('[')
    expect(await has(page, 'nav-open')).toBe(true)
    await page.keyboard.press('[')
    expect(await has(page, 'nav-open')).toBe(false)
    await page.close()
  })

  test('the ring fills with the share of questions answered', async () => {
    test.setTimeout(60_000)
    const page = await open()
    const ring = () =>
      page.evaluate<string>(`document.querySelector('#thumb').style.getPropertyValue('--p')`)
    expect(await ring()).toBe('0')
    expect(await text(page, '#island-n')).toBe('0/5 answered')
    await page.evaluate(
      `document.querySelector('.question[data-question="q-batch"] input[type="radio"]').click()`,
    )
    await page.waitForFunction(
      `document.querySelector('#island-n').textContent === '1/5 answered'`,
      undefined,
      WAIT,
    )
    expect(await ring()).toBe('20')
    // Its mark on the line and its pin say answered.
    await page.waitForFunction(`document.querySelector('.line-mark.q.answered')`, undefined, WAIT)
    expect(await count(page, '.line-mark.q.open')).toBe(4)
    expect(await count(page, '.pins .pin.q.answered')).toBe(1)
    await page.close()
  })
})

test.describe('the status island', () => {
  test('it folds out with the meter, the open questions, the save state and the actions', async () => {
    test.setTimeout(60_000)
    const page = await open()
    expect(await shown(page, '#island-more')).toBe(false)
    expect(await text(page, '#island-new')).toBe('1 new')
    expect(await attr(page, '#island-bar', 'aria-label')).toBe(
      'Review status: 0 of 5 questions answered, 1 new reply',
    )
    await page.click('#island-bar')
    expect(await attr(page, '#island-bar', 'aria-expanded')).toBe('true')
    for (const sel of ['#qbar', '#persist', '#unread', '#export', '#finish'])
      expect(await shown(page, `#island-more ${sel}`)).toBe(true)
    expect(await text(page, '#island-talk')).toBe('2 threads, 1 new reply')
    // Four open questions, then how many more.
    expect(await count(page, '#island-open a')).toBe(4)
    expect(await text(page, '#island-open .more')).toBe('1 more')
    // An open question goes to its card and closes the island behind it.
    await page.click('#island-open a')
    expect(await has(page, 'right-open')).toBe(true)
    expect(await tab(page)).toBe('questions')
    expect(await shown(page, '#island-more')).toBe(false)
    await page.close()
  })

  test('Esc closes it and returns the focus; one fold-out is open at a time', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#island-bar')
    await page.focus('#finish')
    await page.keyboard.press('Escape')
    expect(await shown(page, '#island-more')).toBe(false)
    expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('island-bar')
    await page.click('#island-bar')
    await page.click('#corner-btn')
    expect(await shown(page, '#island-more')).toBe(false)
    expect(await shown(page, '#corner-more')).toBe(true)
    await page.click('#thumb')
    expect(await shown(page, '#corner-more')).toBe(false)
    expect(await has(page, 'nav-open')).toBe(true)
    await page.close()
  })

  test('hover opens it and leaving closes it', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.hover('#island-bar')
    await page.waitForFunction(`!document.querySelector('#island-more').hidden`, undefined, WAIT)
    await page.hover('#island-more #finish')
    await sleep(600)
    expect(await shown(page, '#island-more')).toBe(true)
    await page.mouse.move(700, 700)
    await page.waitForFunction(`document.querySelector('#island-more').hidden`, undefined, WAIT)
    await page.close()
  })

  test('Finish review, from the island or the palette, opens its sheet', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#island-bar')
    await page.click('#finish')
    expect(await shown(page, '#finish-sheet')).toBe(true)
    expect(await shown(page, '#island-more')).toBe(false)
    await page.click('#finish-cancel')
    // The island is closed: the palette still lists what it holds.
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('Finish review')
    await page.keyboard.press('Enter')
    expect(await shown(page, '#finish-sheet')).toBe(true)
    await page.close()
  })
})

test.describe('the corner island', () => {
  test('its button opens and closes the conversation and carries the thread count', async () => {
    test.setTimeout(60_000)
    const page = await open()
    expect(await text(page, '#talk-n')).toBe('2')
    expect(await page.evaluate<boolean>(`document.querySelector('#talk').matches('.unread')`)).toBe(
      true,
    )
    await page.click('#talk')
    expect(await has(page, 'right-open')).toBe(true)
    expect(await attr(page, '#talk', 'aria-expanded')).toBe('true')
    // A card over the reading, which moves aside for it on a wide screen.
    const conv = await box(page, '#conv')
    expect(conv.width).toBe(400)
    await page.waitForFunction(
      `document.querySelector('.left-inner').getBoundingClientRect().right < ${conv.x}`,
      undefined,
      WAIT,
    )
    await page.click('[data-conv-close]')
    expect(await has(page, 'right-open')).toBe(false)
    expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('talk')
    await page.keyboard.press(']')
    expect(await has(page, 'right-open')).toBe(true)
    await page.close()
  })

  test('the fold-out’s Appearance is the one light and dark switch, and Settings shows the same choice', async () => {
    test.setTimeout(60_000)
    const page = await open()
    expect(await count(page, '#corner .corner-btn')).toBe(2)
    await page.click('#corner-btn')
    await page.click('#corner-more [data-theme-choice="dark"]')
    expect(await page.evaluate<string>(`document.documentElement.dataset.theme`)).toBe('dark')
    expect(await stored(page, 'theme')).toBe('dark')
    expect(await attr(page, '#theme [data-theme-choice="dark"]', 'aria-checked')).toBe('true')
    await page.close()
  })

  test('the fold-out sets text size and density, and holds the tools', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('#corner-btn')
    expect(await attr(page, '#corner-btn', 'aria-expanded')).toBe('true')
    await page.click('#corner-more [data-text-choice="large"]')
    expect(await page.evaluate<string>(`document.documentElement.dataset.text`)).toBe('large')
    expect(await attr(page, '#text-size [data-text-choice="large"]', 'aria-checked')).toBe('true')
    // The arrow keys move a choice, as they do in Settings.
    await page.focus('#corner-more [data-density-choice="normal"]')
    await page.keyboard.press('ArrowRight')
    expect(await page.evaluate<string>(`document.documentElement.dataset.density`)).toBe('cozy')
    expect(await shown(page, '#corner-more')).toBe(true)
    // Settings opens from the fold-out, which closes; closing Settings returns the focus to its button.
    await page.click('#settings-btn')
    expect(await shown(page, '#settings')).toBe(true)
    expect(await shown(page, '#corner-more')).toBe(false)
    await page.click('#settings-close')
    expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('corner-btn')
    await page.click('#corner-btn')
    await page.click('#palette-btn')
    expect(await shown(page, '#palette')).toBe(true)
    await page.close()
  })
})

test('a matrix’s corner cell stays in its table, and the corner island’s buttons are on top', async () => {
  test.setTimeout(60_000)
  const matrix = join(base, 'matrix.html')
  const doc = {
    id: 'matrix-page',
    title: 'A matrix',
    blocks: [
      {
        id: 'm',
        type: 'matrix',
        title: 'Stores',
        rowsTitle: 'System',
        columnsTitle: 'Property',
        columns: [{ id: 'ordered', title: 'Ordered' }],
        rows: [{ id: 'queue', title: 'Queue' }],
      },
    ],
  }
  writeFileSync(matrix, renderDoc(doc as never, undefined, { static: true }))
  for (const init of ['', BARS]) {
    const page = cspSafe(await browser!.newPage())
    if (init) await page.addInitScript(init)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`file://${matrix}`)
    await page.waitForFunction(`document.querySelector('#left th.corner')`, undefined, WAIT)
    expect(
      await page.evaluate<string>(`getComputedStyle(document.querySelector('th.corner')).position`),
    ).toBe('static')
    // The element at each button's centre is the button itself.
    expect(
      await page.evaluate<string[]>(
        `['talk', 'corner-btn'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at.closest('button') ? at.closest('button').id : at.outerHTML.slice(0, 60) })`,
      ),
    ).toEqual(['talk', 'corner-btn'])
    await page.close()
  }
})

test.describe('the Style setting', () => {
  test('Bars sets one top bar and, on a wide screen, the panes as columns', async () => {
    test.setTimeout(60_000)
    const page = await open()
    const islands = await box(page, '#island')
    await page.click('#corner-btn')
    await page.click('#corner-more [data-style-choice="bars"]')
    expect(await style(page)).toBe('bars')
    expect(await stored(page, 'style')).toBe('bars')
    expect(await attr(page, '#style [data-style-choice="bars"]', 'aria-checked')).toBe('true')
    expect(await has(page, 'right-float')).toBe(false)
    // The contents open as a column; the conversation too, since the page has questions.
    expect(await has(page, 'nav-open')).toBe(true)
    expect(await has(page, 'right-open')).toBe(true)
    expect((await box(page, '#nav-pane')).width).toBe(260)
    expect((await box(page, '#conv')).width).toBe(400)
    // One bar across the top holds the thumb, the title, the status and the corner.
    const bar = await box(page, '.bar')
    expect(bar.height).toBe(48)
    for (const sel of ['#thumb', '.top-title h1', '#island-bar', '#talk']) {
      const b = await box(page, sel)
      expect(b.y).toBeGreaterThanOrEqual(bar.y)
      expect(b.y + b.height).toBeLessThanOrEqual(bar.y + bar.height)
    }
    expect((await box(page, '#island')).y).not.toBe(islands.y)
    // The thumb shows and hides the column; a pointer leaving does not close it.
    await page.mouse.move(900, 500)
    await sleep(500)
    expect(await has(page, 'nav-open')).toBe(true)
    await page.click('#thumb')
    expect(await has(page, 'nav-open')).toBe(false)
    expect(await stored(page, 'pane:nav')).toBe('0')
    await page.close()
  })

  test('Bars is kept across a reload, with the columns the reader left open', async () => {
    test.setTimeout(60_000)
    const page = await open(BARS)
    expect(await style(page)).toBe('bars')
    expect(await has(page, 'nav-open')).toBe(true)
    await page.click('[data-conv-close]')
    expect(await has(page, 'right-open')).toBe(false)
    await page.reload()
    await page.waitForFunction(`document.querySelector('#line .line-mark')`, undefined, WAIT)
    expect(await style(page)).toBe('bars')
    expect(await has(page, 'nav-open')).toBe(true)
    expect(await has(page, 'right-open')).toBe(false)
    expect(await attr(page, '#talk', 'aria-expanded')).toBe('false')
    expect(await attr(page, '#thumb', 'aria-expanded')).toBe('true')
    // Up to 1100 px the panes float and start closed; wide again, the columns come back.
    await page.setViewportSize({ width: 1000, height: 900 })
    await page.waitForFunction(`document.body.classList.contains('right-float')`, undefined, WAIT)
    expect(await has(page, 'nav-open')).toBe(false)
    await page.click('#thumb')
    expect(await has(page, 'nav-open')).toBe(true)
    expect((await box(page, '.bar')).height).toBe(48)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForFunction(`!document.body.classList.contains('right-float')`, undefined, WAIT)
    expect(await has(page, 'nav-open')).toBe(true)
    expect(await has(page, 'right-open')).toBe(false)
    await page.close()
  })

  test('a column resizes by its gutter and keeps its width', async () => {
    test.setTimeout(60_000)
    const page = await open(BARS)
    await page.focus('[data-gutter="nav"]')
    await page.keyboard.press('ArrowRight')
    expect((await box(page, '#nav-pane')).width).toBe(276)
    expect(await stored(page, 'pane:nav:w')).toBe('276')
    // Islands has fixed widths: no gutter shows.
    await page.click('#corner-btn')
    await page.click('#corner-more [data-style-choice="islands"]')
    expect(await has(page, 'right-float')).toBe(true)
    expect(await shown(page, '.gutter')).toBe(false)
    expect(await has(page, 'nav-open')).toBe(false)
    await page.close()
  })

  test('the palette and Settings set the style', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('Style: Bars')
    expect(
      await page.evaluate<string[]>(
        `Array.from(document.querySelectorAll('#palette-list [role=option]'), (o) => o.textContent)`,
      ),
    ).toEqual([expect.stringContaining('Style: Bars')])
    await page.keyboard.press('Enter')
    expect(await style(page)).toBe('bars')
    await page.click('#corner-btn')
    await page.click('#settings-btn')
    await page.click('#style [data-style-choice="islands"]')
    expect(await style(page)).toBe('islands')
    expect(await attr(page, '#corner-more [data-style-choice="islands"]', 'aria-checked')).toBe(
      'true',
    )
    await page.close()
  })
})

test.describe('the line and the pins', () => {
  test('the line marks every question and every thread with a place', async () => {
    test.setTimeout(60_000)
    const page = await open()
    expect(await count(page, '.line-mark.q.open')).toBe(5)
    expect(await count(page, '.line-mark.t')).toBe(2)
    expect(await count(page, '.line-mark.t.new')).toBe(1)
    expect(await attr(page, '.line-mark.t.new', 'aria-label')).toBe(
      'Thread, 2 messages, new reply: Is one column enough?',
    )
    // In reading order: the thread on the summary's words comes first.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('.line-mark').matches('.t.new') && [...document.querySelectorAll('.line-mark')].every((m, i, all) => !i || parseFloat(m.style.top) > parseFloat(all[i - 1].style.top))`,
      ),
    ).toBe(true)
    // The span in view starts at the top of the line.
    expect((await box(page, '.line-view')).y).toBe((await box(page, '#line')).y)
    await page.close()
  })

  test('a click on a mark opens it; a click elsewhere on the line goes there', async () => {
    test.setTimeout(60_000)
    const page = await open()
    const [qx, qy] = await centre(page, '.line-mark.q')
    await page.mouse.click(qx, qy)
    expect(await has(page, 'right-open')).toBe(true)
    expect(await tab(page)).toBe('questions')
    const [tx, ty] = await centre(page, '.line-mark.t.new')
    await page.mouse.click(tx, ty)
    expect(await tab(page)).toBe('threads')
    expect(await shown(page, '#right li[data-comment="c1"]')).toBe(true)
    // Between marks: the reading scrolls to that part.
    const line = await box(page, '#line')
    expect(await scrollTop(page)).toBeLessThan(400)
    await page.mouse.click(line.x + line.width / 2, line.y + line.height - 3)
    await page.waitForFunction(`document.querySelector('#left').scrollTop > 1000`, undefined, WAIT)
    await page.waitForFunction(
      `document.querySelector('.line-view').getBoundingClientRect().top > ${line.y + line.height / 2}`,
      undefined,
      WAIT,
    )
    await page.close()
  })

  test('hover names a mark; a drag scrubs the reading and opens nothing', async () => {
    test.setTimeout(60_000)
    const page = await open()
    const [x, y] = await centre(page, '.line-mark.t.new')
    await page.mouse.move(x, y)
    await page.waitForFunction(`!document.querySelector('#line-tip').hidden`, undefined, WAIT)
    expect(await text(page, '#line-tip')).toBe(
      'Thread, 2 messages, new reply: Is one column enough?',
    )
    const line = await box(page, '#line')
    await page.mouse.down()
    await page.mouse.move(x, line.y + line.height * 0.6, { steps: 8 })
    expect(await scrollTop(page)).toBeGreaterThan(1000)
    await page.mouse.up()
    expect(await has(page, 'right-open')).toBe(false)
    expect(await shown(page, '#line-tip')).toBe(false)
    await page.close()
  })

  for (const how of ['the capture is let go', 'the window loses the focus'] as const)
    test(`a press that ends with no pointerup, as ${how}, does not leave the line dead`, async () => {
      test.setTimeout(60_000)
      const page = await open()
      const line = await box(page, '#line')
      const [x, y] = [line.x + line.width / 2, line.y + 20]
      await page.mouse.move(x, y)
      await page.mouse.down()
      if (how === 'the capture is let go') {
        // The button then comes up away from the line, which never sees it.
        // The browser here sends no lostpointercapture for a script's release, so the test sends it.
        await page.evaluate(
          `(() => { const l = document.querySelector('#line'); l.releasePointerCapture(1); l.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 })) })()`,
        )
        await page.mouse.move(600, 500)
        await page.mouse.up()
      } else {
        // A later move with the button still down does not scrub.
        await page.evaluate(`dispatchEvent(new Event('blur'))`)
        const before = await scrollTop(page)
        await page.mouse.move(x, line.y + line.height * 0.6, { steps: 8 })
        expect(await scrollTop(page)).toBe(before)
        await page.mouse.up()
      }
      // The next press opens its mark.
      const [qx, qy] = await centre(page, '.line-mark.q')
      await page.mouse.click(qx, qy)
      await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
      await page.close()
    })

  test('touch: a tap near a mark opens the nearest one', async () => {
    test.setTimeout(60_000)
    const page = await open('', 390, true)
    const [x, y] = await centre(page, '.line-mark.t.new')
    await page.touchscreen.tap(x - 4, y + 6)
    await page.waitForFunction(`document.body.classList.contains('right-open')`, undefined, WAIT)
    expect(await tab(page)).toBe('threads')
    await page.close()
  })

  test('a pin sits beside its place and opens its thread or question', async () => {
    test.setTimeout(60_000)
    const page = await open()
    expect(await count(page, '.pins .pin.q')).toBe(5)
    expect(await count(page, '.pins .pin.t')).toBe(2)
    // In the margin to the right of the column, level with the quoted words.
    const pin = await box(page, '.pins .pin.t.new')
    const col = await box(page, '.left-inner')
    expect(pin.x).toBeGreaterThanOrEqual(col.x + col.width)
    const words = await page.evaluate<{ top: number; bottom: number }>(
      `(() => { const b = document.querySelector('.pins .pin-box.t').getBoundingClientRect(); return { top: b.top, bottom: b.bottom } })()`,
    )
    expect(pin.y).toBeGreaterThanOrEqual(words.top - 2)
    expect(pin.y).toBeLessThan(words.bottom + 24)
    expect(await attr(page, '.pins .pin.t.new', 'data-t')).toMatch(/^2 messages · /)
    // A bubble, not a digit: a number there would read as an item's.
    expect(
      await page.evaluate<string>(
        `getComputedStyle(document.querySelector('.pins .pin.t.new'), '::before').content`,
      ),
    ).toBe('""')
    // Its outline and hairline light up with it.
    await page.hover('.pins .pin.t.new')
    expect(await count(page, '.pins .pin-box.hot')).toBeGreaterThan(0)
    expect(await count(page, '.pins path.hot')).toBe(1)
    await page.click('.pins .pin.t.new')
    expect(await has(page, 'right-open')).toBe(true)
    expect(await tab(page)).toBe('threads')
    expect(await shown(page, '#right li[data-comment="c1"]')).toBe(true)
    await page.click('.pins .pin.q')
    expect(await tab(page)).toBe('questions')
    // No two pins overlap.
    expect(
      await page.evaluate<boolean>(
        `[...document.querySelectorAll('.pins .pin')].map((p) => p.getBoundingClientRect().top).sort((a, b) => a - b).every((t, i, all) => !i || t - all[i - 1] >= 24)`,
      ),
    ).toBe(true)
    await page.close()
  })

  test('the pins follow the reading when a pane takes room', async () => {
    test.setTimeout(60_000)
    const page = await open(BARS)
    const before = (await box(page, '.pins .pin.t.new')).x
    await page.click('[data-conv-close]')
    // The reading widens, and the pin is drawn again in its new margin.
    await page.waitForFunction(
      `(() => { const pin = document.querySelector('.pins .pin.t.new').getBoundingClientRect(), col = document.querySelector('.left-inner').getBoundingClientRect(); return pin.x > ${before + 100} && pin.x >= col.right })()`,
      undefined,
      WAIT,
    )
    // Nothing in the margin makes the reading scroll sideways.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#left').scrollWidth <= document.querySelector('#left').clientWidth`,
      ),
    ).toBe(true)
    await page.close()
  })
})

test.describe('the keys sheet', () => {
  test('? shows the page’s list of keys and Esc closes it', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await page.click('.doc-title')
    await page.keyboard.press('?')
    expect(await shown(page, '#keys')).toBe(true)
    const keys = (sel: string) =>
      page.evaluate<string[]>(
        `Array.from(document.querySelectorAll('${sel} .keylist dt'), (d) => d.textContent)`,
      )
    expect(await keys('#keys')).toEqual(await keys('#settings'))
    expect(await keys('#keys')).toContain('?')
    // The page's single keys wait while it is open.
    await page.keyboard.press(']')
    expect(await has(page, 'right-open')).toBe(false)
    await page.keyboard.press('Escape')
    expect(await shown(page, '#keys')).toBe(false)
    await page.keyboard.press('?')
    await page.keyboard.press('?')
    expect(await shown(page, '#keys')).toBe(false)
    // Typed in a field, ? is a character: the chat box, a reply box, a question's note, the comment
    // box and the palette.
    const typed = async (field: string) => {
      await page.keyboard.type('Why?')
      expect(await shown(page, '#keys'), field).toBe(false)
      expect(
        await page.evaluate<string>(
          `document.activeElement.matches('textarea, input') ? document.activeElement.value : 'no field has the focus'`,
        ),
        field,
      ).toBe('Why?')
    }
    await page.keyboard.press('m')
    await typed('the chat box')
    await replyIn(page, 'c1')
    await typed('a reply box')
    await page.click('#tab-questions')
    await page.click('#q-q-batch textarea')
    await typed('a question note')
    await page.click('#left [data-node="op-type"]')
    await page.keyboard.press('c')
    await typed('the comment box')
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+k')
    await typed('the palette')
    await page.close()
  })
})

test.describe('a phone', () => {
  for (const init of ['', BARS]) {
    test(`one pane at a time, as wide as the screen${init ? ', in Bars' : ''}`, async () => {
      test.setTimeout(60_000)
      const page = await open(init, 390, true)
      expect(await has(page, 'right-float')).toBe(true)
      // Nothing is wider than the screen.
      expect(await page.evaluate<number>(`document.documentElement.scrollWidth`)).toBe(390)
      for (const sel of ['#thumb', '#island-bar', '#talk', '#corner-btn']) {
        const b = await box(page, sel)
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(b.x + b.width).toBeLessThanOrEqual(390)
      }
      await page.tap('#thumb')
      expect(await has(page, 'nav-open')).toBe(true)
      expect(await layoutWidth(page, '#nav-pane')).toBe(374)
      await page.tap('#talk')
      expect(await has(page, 'right-open')).toBe(true)
      expect(await has(page, 'nav-open')).toBe(false)
      expect(await layoutWidth(page, '#conv')).toBe(374)
      expect(
        await page.evaluate<boolean>(
          `document.querySelector('#left').scrollWidth <= document.querySelector('#left').clientWidth`,
        ),
      ).toBe(true)
      await page.tap('#thumb')
      expect(await has(page, 'right-open')).toBe(false)
      // A row picked in the contents closes them: they cover the reading.
      await page.tap('#nav [data-node="orders"]')
      expect(await has(page, 'nav-open')).toBe(false)
      // The fold-outs fit the screen.
      await page.tap('#island-bar')
      const more = await box(page, '#island-more')
      expect(more.x).toBeGreaterThanOrEqual(0)
      expect(more.x + more.width).toBeLessThanOrEqual(390)
      // Open, the island is as wide as the screen and lies over the corner until a tap on its bar
      // closes it.
      await page.tap('#island-bar')
      expect(await shown(page, '#island-more')).toBe(false)
      await page.tap('#corner-btn')
      expect(await shown(page, '#corner-more [data-theme-choice="dark"]')).toBe(true)
      const tools = await box(page, '#corner-more')
      expect(tools.x).toBeGreaterThanOrEqual(0)
      expect(tools.x + tools.width).toBeLessThanOrEqual(390)
      await page.close()
    })
  }
})

test('print shows the reading with no chrome, line or pins', async () => {
  test.setTimeout(60_000)
  for (const init of ['', BARS]) {
    const page = await open(init)
    await page.click('#talk')
    await page.emulateMedia({ media: 'print' })
    expect(await shown(page, '.bar *, #line, .pins, #nav-pane, [data-conv-close]')).toBe(false)
    expect(await shown(page, '.doc-title')).toBe(true)
    expect(
      await page.evaluate<string>(`getComputedStyle(document.querySelector('#left')).padding`),
    ).toBe('0px')
    expect(
      await page.evaluate<string>(`getComputedStyle(document.querySelector('#conv')).position`),
    ).toBe('static')
    await page.close()
  }
})

/** Serious and critical axe issues in the page as it is; `AXE` is in it. */
const audit = (page: Page) =>
  page.evaluate<string[]>(
    `axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'], resultTypes: ['violations'] }).then((r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))`,
  )

for (const scheme of ['light', 'dark'] as const) {
  for (const init of ['', BARS]) {
    test(`no serious or critical axe issue, ${init ? 'Bars' : 'Islands'}, ${scheme}`, async () => {
      test.setTimeout(90_000)
      const page = await open(init)
      await page.emulateMedia({ colorScheme: scheme })
      await page.evaluate(AXE)
      expect(await audit(page)).toEqual([])
      // Each fold-out open, then the panes.
      await page.click('#island-bar')
      await sleep(300)
      expect(await audit(page)).toEqual([])
      await page.click('#corner-btn')
      await sleep(300)
      expect(await audit(page)).toEqual([])
      await page.click('#corner-btn')
      // The conversation first: a press on its button would close floating contents.
      if (!(await has(page, 'right-open'))) await page.click('#talk')
      if (!(await has(page, 'nav-open'))) await page.click('#thumb')
      expect([await has(page, 'nav-open'), await has(page, 'right-open')]).toEqual([true, true])
      await sleep(300)
      expect(await audit(page)).toEqual([])
      await page.keyboard.press('?')
      expect(await audit(page)).toEqual([])
      await page.close()
    })
  }
}

for (const init of ['', BARS]) {
  test(`no serious or critical axe issue at a phone’s width with each piece open, ${init ? 'Bars' : 'Islands'}`, async () => {
    test.setTimeout(90_000)
    const page = await open(init, 390, true)
    await page.evaluate(AXE)
    for (const button of ['', '#thumb', '#talk', '#island-bar', '#corner-btn']) {
      if (button) await page.tap(button)
      await sleep(300)
      if (button) expect(await attr(page, button, 'aria-expanded'), button).toBe('true')
      expect(await audit(page), button).toEqual([])
      if (button) await page.tap(button === '#talk' ? '[data-conv-close]' : button)
    }
    await page.close()
  })
}
