/**
 * What the page says it did, and what it keeps. Deleting a thread or a draft: a labelled button, a
 * notice with Undo, and an answers file that loses the thread only once the Undo has gone, so what
 * the agent wrote comes back with it. Then a send and a verdict when no agent listens, a drag over
 * words, the seen marks this browser keeps, the first visit's strip, the state of each pin and row, and where
 * a label and a notice sit.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Answers, type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { dragOver, openThread, pressIn, replyIn, SETTLED, showStatus, showTab } from './panes.ts'

const DOC = 'orders-design-review'
const AT = '2026-10-20T10:00:00.000Z'
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const LATER = '2026-10-20T10:04:00.000Z'
const COMMENTS: Comment[] = [
  {
    id: 'c1',
    node: 'customers',
    text: 'Is this measured?',
    at: AT,
    sent: AT,
    agentAck: LATER,
    replies: [{ id: 'r1', from: 'agent', text: 'On the replica.', at: LATER }],
  },
  { id: 'c2', node: 'orders', text: 'How long is the lock?', at: AT, sent: AT },
  { id: 'draft', node: 'op-type', text: 'A note', at: AT },
]

type Saved = Answers & { settings?: { intro?: string } }

let browser: Browser
let base: string
let server: Server
let port = 0
const file = () => join(base, 'docs', `${DOC}.answers.json`)
const saved = () => JSON.parse(readFileSync(file(), 'utf8')) as Saved
const ids = () => saved().comments.map((c) => c.id)
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-review-states-'))
  mkdirSync(join(base, 'docs'))
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(base, 'docs', `${DOC}.json`),
  )
  server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ mode: 'serial', timeout: 45_000 })

async function open({
  width = 1280,
  touch = false,
  comments = COMMENTS,
  more = {} as Partial<Saved>,
} = {}): Promise<Page> {
  writeFileSync(
    file(),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: AT }, comments, ...more }),
  )
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
  })
  const page = cspSafe(await context.newPage()) as Page
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await loaded(page)
  return page
}
const loaded = (page: Page) =>
  page.waitForFunction(
    `document.querySelector('#persist').textContent === 'saved to server' && document.body.dataset.agent === 'off'`,
  )
/** Answers a question, whatever tab is in front. */
const pick = (page: Page) =>
  page.evaluate(
    `document.querySelector('.question[data-question="q-batch"] input[type="radio"]').click()`,
  )
const text = (page: Page, sel: string) => page.locator(sel).evaluate((e) => e.textContent)

test('a deleted thread comes back whole: its place, the agent’s reply and its seen mark', async () => {
  const page = await open()
  await openThread(page, 'c1')
  await expect(page.locator('[data-delete="c1"]')).toHaveText('Delete thread')
  await page.click('[data-delete="c1"]')
  await expect(page.locator('#right [data-comment="c1"]')).toHaveCount(0)
  await expect(page.locator('#notice')).toContainText('Thread deleted')
  // Another change is saved meanwhile. The file still holds the thread.
  await pick(page)
  await expect.poll(() => saved().choices['q-batch']?.selected?.length).toBe(1)
  expect(ids()).toEqual(['c1', 'c2', 'draft'])
  await page.click('#notice button')
  await expect(page.locator('#notice')).toBeHidden()
  await expect(page.locator('#right [data-comment="c1"]')).toHaveCount(1)
  await replyIn(page, 'c2')
  await page.keyboard.type('Any news?')
  await page.keyboard.press('Enter')
  await expect.poll(() => saved().comments[1]?.replies?.length).toBe(1)
  expect(saved().comments[0]).toMatchObject({ ...COMMENTS[0] })
  await page.context().close()
})

test('with no Undo it leaves the file after five seconds; a page that closes takes it at once', async () => {
  const page = await open()
  await openThread(page, 'c2')
  await page.click('[data-delete="c2"]')
  await page.mouse.move(5, 400)
  await page.waitForTimeout(2500)
  expect(ids()).toContain('c2')
  await expect.poll(ids, { timeout: 8000 }).toEqual(['c1', 'draft'])
  await expect(page.locator('#notice')).toBeHidden()
  // A draft has the same button, beside Send.
  await openThread(page, 'draft')
  await expect(page.locator('[data-delete="draft"]')).toHaveText('Delete draft')
  await page.click('[data-delete="draft"]')
  await page.goto('about:blank')
  await expect.poll(ids).toEqual(['c1'])
  await page.context().close()
})

test('from the keyboard the focus goes to Undo and back to the conversation; it waits while it has the focus', async () => {
  const page = await open()
  await openThread(page, 'c2')
  await page.focus('[data-delete="c2"]')
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice button')).toBeFocused()
  await page.waitForTimeout(6000)
  await expect(page.locator('#notice button')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#right [data-comment="c2"]')).toHaveCount(1)
  expect(await page.evaluate<boolean>(`document.activeElement !== document.body`)).toBe(true)
  expect(ids()).toEqual(['c1', 'c2', 'draft'])
  await page.context().close()
})

test('touch: the button is in sight, not only under a pointer', async () => {
  const page = await open({ width: 390, touch: true })
  await page.tap('#talk')
  await showTab(page, 'threads')
  await openThread(page, 'c2')
  const del = page.locator('[data-delete="c2"]')
  await expect(del).toBeVisible()
  await expect(del).toHaveCSS('opacity', '1')
  await page.context().close()
})

test('with no agent listening a send, a verdict and a reopening say the agent gets it later', async () => {
  const page = await open()
  await replyIn(page, 'c2')
  await page.keyboard.type('Any news?')
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice')).toHaveText('Saved. The agent gets it when it listens again')
  await pressIn(page, '#finish')
  await expect(page.locator('label[for="finish-summary"]')).toHaveText('Note with your verdict')
  // Why Approve cannot be pressed is said in words, not only in a tooltip.
  await expect(page.locator('#finish-why')).toHaveText('Answer every question to approve.')
  await page.click('#finish-changes')
  await expect(page.locator('#notice')).toHaveText(
    'Changes requested. The agent gets it when it listens again',
  )
  // Finished: the verdict is in the bar, and Finish review is not offered again.
  expect(await text(page, '#island-n')).toContain('Changes requested')
  await showTab(page, 'questions')
  await expect(page.locator('[data-finish]')).toHaveText('Change verdict')
  await showStatus(page)
  await expect(page.locator('#finish')).toBeHidden()
  await page.context().close()
})

test('a drag over words selects the words, not the item; a click selects the item', async () => {
  const page = await open()
  const p = '#left [data-node="op-backfill"]'
  await page.waitForFunction(`document.querySelector('${p}')`)
  await dragOver(page, p)
  expect(await page.evaluate<string>(`String(getSelection()).trim()`)).not.toBe('')
  expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(false)
  expect(await page.locator(p).evaluate((e) => e.classList.contains('on'))).toBe(false)
  await page.keyboard.press('Escape')
  await page.locator(p).click({ position: { x: 4, y: 4 } })
  expect(await page.locator(p).evaluate((e) => e.classList.contains('on'))).toBe(true)
  await page.context().close()
})

test('a reply seen here stays seen over a reload, and opening the page writes nothing', async () => {
  const page = await open()
  const fresh = () => page.evaluate<string>(`document.querySelector('#island-new').textContent`)
  expect(await fresh()).toBe('1 new')
  const before = readFileSync(file(), 'utf8')
  await openThread(page, 'c1')
  await expect.poll(fresh, { timeout: 10_000 }).toBe('')
  await page.reload()
  await loaded(page)
  expect(await fresh()).toBe('')
  expect(readFileSync(file(), 'utf8')).toBe(before)
  // Nor does a re-read of the answers lose it: the agent writes in another thread.
  const a = saved()
  a.comments[1]!.replies = [{ id: 'r2', from: 'agent', text: 'A second.', at: LATER }]
  writeFileSync(file(), JSON.stringify(a))
  await expect.poll(fresh, { timeout: 15_000 }).toBe('1 new')
  await expect(page.locator('[data-msg="r1"]')).not.toHaveClass(/unread/)
  await expect(page.locator('[data-msg="r2"]')).toHaveClass(/unread/)
  // The next action saves the mark.
  await pick(page)
  await expect.poll(() => Object.keys(saved().seenReplies ?? {})).toContain('r1')
  await page.context().close()
})

test('under 1000 px the first visit’s card is a strip over the reading, shown once', async () => {
  const page = await open({ width: 800, comments: [], more: { settings: {} } })
  const strip = page.locator('.banners > #intro')
  await expect(strip).toBeVisible()
  await expect(strip).toContainText('Open the conversation, top right')
  await page.click('#intro-close')
  await expect(strip).toBeHidden()
  await expect.poll(() => !!saved().settings?.intro).toBe(true)
  await page.reload()
  await loaded(page)
  await expect(page.locator('#intro')).toBeHidden()
  await page.context().close()
})

test('a question’s pin and its mark show its state, and a new reply on either', async () => {
  const page = await open({
    more: {
      choices: {
        'q-batch': { selected: [], ask: true, note: 'Which table?', at: AT, sent: AT },
        'q-enum-vs-table': {
          selected: ['enum'],
          at: AT,
          sent: AT,
          replies: [{ id: 'q1', from: 'agent', text: 'Noted.', at: LATER }],
        },
      } as never,
    },
  })
  await page.waitForFunction(`document.querySelectorAll('.pins .pin.q').length === 5`)
  for (const sel of ['.pins .pin.q', '.line-mark.q']) {
    await expect(page.locator(`${sel}.asked`), sel).toHaveCount(1)
    await expect(page.locator(`${sel}.answered.new`), sel).toHaveCount(1)
  }
  await expect(page.locator('.line-mark.q.answered')).toHaveAttribute(
    'aria-label',
    /^Question, answered, new reply: /,
  )
  await expect(page.locator('.line-mark.q.asked')).toHaveAttribute(
    'aria-label',
    /^Question, asked back: /,
  )
  const colour = (sel: string) =>
    page.locator(sel).evaluate((e) => e.ownerDocument.defaultView!.getComputedStyle(e).color)
  expect(await colour('.pins .pin.q.asked')).not.toBe(await colour('.pins .pin.q.open >> nth=0'))
  await page.context().close()
})

/** A state set by hand on the first question's pin and mark, so each mix of states is tried; then the colours drawn. */
const drawn = (page: Page, state: string) =>
  page.evaluate<{ pin: string; mark: string; fill: string; ratio: number }>(`(() => {
    const el = (sel) => { const e = document.querySelector(sel); e.style.transition = 'none'; return e; };
    const pin = el('.pins .pin.q'), mark = el('.line-mark.q'), i = mark.firstChild, bg = (e) => getComputedStyle(e).backgroundColor;
    pin.className = 'pin q ${state}'; mark.className = 'line-mark q ${state}';
    const probe = document.body.appendChild(document.createElement('i')); probe.style.background = 'var(--accent-fill)'; const fill = bg(probe); probe.remove();
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const page = bg(document.querySelector('.center')) === 'rgba(0, 0, 0, 0)' ? bg(document.body) : bg(document.querySelector('.center'));
    const lum = (...cs) => { for (const c of [page, ...cs]) { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); } const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const l = lum(bg(pin)), at = (pseudo) => { const t = lum(bg(pin), getComputedStyle(pin, pseudo).color); return (Math.max(l, t) + 0.05) / (Math.min(l, t) + 0.05); };
    return { pin: bg(pin), mark: getComputedStyle(i).borderTopColor + ' ' + bg(i), fill, ratio: Math.min(at('::before'), ${/\bhot\b/.test(state)} ? at('::after') : 99) };
  })()`)

for (const theme of ['light', 'dark'])
  test(`a pin's words are readable in every state, and a new reply is blue in all of them: ${theme}`, async () => {
    const page = await open()
    await page.waitForFunction(`document.querySelector('.pins .pin.q')`)
    await page.evaluate(`document.documentElement.dataset.theme = '${theme}'`)
    for (const state of [
      'open',
      'asked',
      'answered',
      'open blocking',
      'asked blocking',
      'answered blocking',
    ])
      for (const more of ['', ' new', ' hot', ' new hot']) {
        const now = await drawn(page, state + more)
        expect(now.ratio, state + more).toBeGreaterThanOrEqual(4.5)
        if (more !== ' new') continue
        expect(now.pin, state).toBe(now.fill)
        const accent = await drawn(page, 'open new')
        expect(now.mark, state).toBe(accent.mark)
      }
    await page.context().close()
  })

test('notices that come while Undo is up show after it, each in turn', async () => {
  const page = await open()
  await openThread(page, 'draft')
  await page.evaluate(
    `(() => { const n = document.querySelector('#notice'), said = (window.said = []); new MutationObserver(() => { if (!n.hidden && said.at(-1) !== n.textContent) said.push(n.textContent) }).observe(n, { childList: true, attributes: true }) })()`,
  )
  await page.click('[data-delete="draft"]')
  await expect(page.locator('#notice button')).toBeVisible()
  // A reply from the agent, then a reply sent.
  const a = saved()
  a.comments[1]!.replies = [{ id: 'r2', from: 'agent', text: 'A second.', at: LATER }]
  writeFileSync(file(), JSON.stringify(a))
  await expect(page.locator('[data-msg="r2"]')).toHaveCount(1)
  await replyIn(page, 'c1')
  await page.keyboard.type('Thanks')
  await page.keyboard.press('Enter')
  const said = () => page.evaluate<string[]>('window.said')
  await expect.poll(async () => (await said()).length, { timeout: 15_000 }).toBe(3)
  expect(await said()).toEqual([
    expect.stringMatching(/^Draft deleted/),
    'New reply from the agent',
    expect.stringMatching(/^Saved\. The agent gets it/),
  ])
  await page.context().close()
})

/** The left border and the inner shadow of what `sel` finds: a stripe is either one. */
const stripes = (page: Page, sel: string) =>
  page.evaluate<string[]>(
    `[...document.querySelectorAll('${sel}')].filter((e) => { const s = getComputedStyle(e); return s.borderLeftWidth !== s.borderTopWidth || s.borderLeftColor !== s.borderTopColor || s.boxShadow.includes('inset') }).map((e) => e.className)`,
  )

test('no state is a stripe: a new reply is a dot and bold words, a wait a clock, a draft a pencil', async () => {
  const page = await open()
  await showTab(page, 'threads')
  const row = (id: string) => page.locator(`#right li[data-comment="${id}"]`)
  await expect(row('c1').locator('.row-new')).toHaveCSS('font-weight', '600')
  expect(
    await page.evaluate<string[]>(
      `['c1', 'c2'].map((id) => getComputedStyle(document.querySelector('#right li[data-comment="' + id + '"]'), '::before').borderRadius)`,
    ),
  ).toEqual(['50%', expect.not.stringContaining('50%')])
  await expect(row('c1').locator('.thread-open svg')).toHaveCount(0)
  await expect(row('c2').locator('.thread-open use[href="#i-clock"]')).toHaveCount(1)
  await expect(row('draft').locator('.thread-open svg')).toHaveCount(1)
  await expect(row('draft')).toHaveCSS('outline-style', 'dashed')
  expect(await stripes(page, '#right .thread, .q-link')).toEqual([])
  // Neither the questions, whatever their priority, nor the Finish sheet's warning.
  expect(await stripes(page, '.question, .finish-warn')).toEqual([])
  await page.context().close()
})

test('one selected look: a 2 px ring on a card, a contents row and a migration step', async () => {
  const page = await open({ width: 1440 })
  const ring = (sel: string) =>
    page.evaluate<string[]>(
      `(() => { const s = getComputedStyle(document.querySelector('${sel}')); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.backgroundColor] })()`,
    )
  const looks: string[][] = []
  for (const id of ['customers', 'op-backfill']) {
    await page.locator(`#left [data-node="${id}"]`).click({ position: { x: 4, y: 4 } })
    looks.push(
      await ring(`#left [data-node="${id}"].on`),
      await ring(`#nav [data-node="${id}"].on`),
    )
  }
  expect(new Set(looks.map(String)).size, JSON.stringify(looks)).toBe(1)
  expect(looks[0]!.slice(0, 2)).toEqual(['solid', '2px'])
  await page.context().close()
})

/** Notes when the reading last changed size and when the pins were last drawn. */
const TRACK_PINS = `(() => {
  const t = (window.__pins = { resized: 0, drawn: 0 }), left = document.querySelector('#left')
  const ro = new ResizeObserver(() => (t.resized = performance.now()))
  ro.observe(left)
  ro.observe(document.querySelector('.left-inner'))
  new MutationObserver((ms) => {
    if (ms.some((m) => m.target.classList && m.target.classList.contains('pins'))) t.drawn = performance.now()
  }).observe(left, { childList: true, subtree: true })
})()`
/**
 * Resolves once the pins were drawn after the reading's last change of size, two frames on, so a
 * resize the drawing itself caused has been seen. They are drawn a moment after each change, and
 * a pin hovered before then is replaced under the pointer.
 */
const PINS_DRAWN = `new Promise((done) => {
  const frames = (n, then) => (n ? requestAnimationFrame(() => frames(n - 1, then)) : then())
  const check = () => frames(2, () => (window.__pins.drawn > window.__pins.resized ? done(true) : setTimeout(check, 50)))
  check()
})`

test('a pin with no room for its words says them in a label to its left', async () => {
  // The conversation takes the room to the right of the pins.
  const page = await open({ width: 1180 })
  await page.evaluate(TRACK_PINS)
  await page.click('#talk')
  await page.waitForFunction(SETTLED)
  await page.evaluate(PINS_DRAWN)
  await expect(page.locator('.left-inner > .pins')).toHaveClass(/tight/)
  const pin = page.locator('.left-inner .pin.t').first()
  await pin.hover()
  const tip = page.locator('#line-tip')
  await expect(tip).toHaveText(/^Thread, 2 messages, new reply: Is this measured\?$/)
  const [t, p] = [(await tip.boundingBox())!, (await pin.boundingBox())!]
  expect(t.x + t.width).toBeLessThanOrEqual(p.x)
  expect(p.width).toBe(18)
  await page.mouse.move(300, 500)
  await expect(tip).toBeHidden()
  await page.context().close()
})

test('a sheet that closes under the pointer opens no fold-out; moving onto the button does', async () => {
  const page = await open()
  const b = (await page.locator('#island-bar').boundingBox())!
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
  await page.keyboard.press('?')
  await page.mouse.move(x, y)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await expect(page.locator('#island-more')).toBeHidden()
  await page.mouse.move(x, y + 200)
  await page.mouse.move(x, y, { steps: 4 })
  await expect(page.locator('#island-more')).toBeVisible()
  await page.context().close()
})

test('a notice sits above the message box, not over it', async () => {
  const page = await open({ width: 390, touch: true })
  await page.tap('#talk')
  await showTab(page, 'doc')
  await page.fill('#chat textarea', 'Hello')
  await page.press('#chat textarea', 'Enter')
  const notice = page.locator('#notice')
  await expect(notice).toContainText('The agent gets it when it listens again')
  const [n, c] = [(await notice.boundingBox())!, (await page.locator('#chat').boundingBox())!]
  expect(n.y + n.height).toBeLessThanOrEqual(c.y)
  await page.context().close()
})

test('in Agent chat, Undo brings the conversation back and stays on that tab', async () => {
  const chat: Comment = { id: 'chat', node: DOC, text: 'Hello', at: AT, sent: AT }
  const page = await open({ comments: [...COMMENTS, chat] })
  await showTab(page, 'doc')
  await page.click('[data-delete="chat"]')
  await expect(page.locator('#panel-doc [data-comment="chat"]')).toHaveCount(0)
  await page.click('#notice button')
  await expect(page.locator('#panel-doc [data-comment="chat"]')).toBeVisible()
  await expect(page.locator('#tab-doc')).toHaveAttribute('aria-selected', 'true')
  expect(ids()).toContain('chat')
  await page.context().close()
})

for (const theme of ['light', 'dark'])
  test(`a selected contents row, card and step pass axe’s contrast rule: ${theme}`, async () => {
    const page = await open()
    await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' })
    await page.click('#thumb')
    await page.click('#nav [data-node="op-backfill"]')
    await expect(page.locator('#nav [data-node="op-backfill"]')).toHaveClass(/\bon\b/)
    await page.evaluate(AXE)
    const bad = await page.evaluate<unknown[]>(
      `axe.run('.nav-item.on, #left [data-node].on', { runOnly: ['color-contrast'] }).then((r) => r.violations.flatMap((v) => v.nodes.map((n) => [n.target, n.failureSummary])))`,
    )
    expect(bad).toEqual([])
    await page.context().close()
  })

test('a place inside a closed fold is outlined on its card, and on itself once the fold opens', async () => {
  const page = await open()
  const card = page.locator('#left .card[data-node="orders"]')
  // By the pin's number, read each time: the marks are numbered down the page.
  const outline = async () => {
    const i = await page
      .locator('.pins .pin[aria-label*="total_cents"]')
      .getAttribute('data-i', { timeout: 1000 })
    return (await page.locator(`.pin-box[data-i="${i}"]`).boundingBox({ timeout: 1000 }))!
  }
  await expect(async () => {
    const [c, o] = [(await card.boundingBox())!, await outline()]
    expect(Math.abs(o.x + 8 - c.x)).toBeLessThan(2)
    expect(Math.abs(o.y + 6 - c.y)).toBeLessThan(2)
    expect(Math.abs(o.width - 16 - c.width)).toBeLessThan(2)
  }).toPass({ timeout: 10_000 })
  const more = card.locator('details').first()
  await more.locator('summary').first().click()
  // Now the outline is on the part itself, under the fold's own line. A redraw replaces it, so a
  // read that meets one tries again.
  await expect(async () => {
    const [d, b] = [(await more.boundingBox())!, await outline()]
    expect(b.y + 6).toBeGreaterThan(d.y)
    expect(b.y + b.height - 6).toBeLessThanOrEqual(d.y + d.height + 1)
  }).toPass({ timeout: 10_000 })
  await page.context().close()
})

for (const width of [1280, 390])
  test(`a row's Show in page keeps clear of its words: ${width}`, async () => {
    const long = 'Is this the right order? '.repeat(8)
    const page = await open({ width, comments: COMMENTS.map((c) => ({ ...c, text: long })) })
    await page.click('#talk')
    await showTab(page, 'threads')
    await page.waitForFunction(SETTLED)
    // The two lines a row shows end above the button.
    const gaps = await page.evaluate<number[]>(
      `[...document.querySelectorAll('#right .thread:has(.show-in)')].map((t) => t.querySelector('.show-in').getBoundingClientRect().top - t.querySelector('.text').getBoundingClientRect().bottom)`,
    )
    expect(gaps.length).toBeGreaterThan(0)
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(0)
    const clash = await page.evaluate<number[]>(
      `[...document.querySelectorAll('#right .thread')].filter((t) => t.querySelector('.show-in')).map((t) => t.querySelector('.show-in').getBoundingClientRect().left - t.querySelector('.thread-open').getBoundingClientRect().right)`,
    )
    for (const g of clash) expect(g).toBeGreaterThanOrEqual(0)
    await page.context().close()
  })
