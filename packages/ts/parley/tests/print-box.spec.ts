/**
 * Print styles and the movable comment box in a real browser. In print media the
 * page drops its bars, panes and overlays, keeps light tokens under a dark theme, and prints the
 * threads and answered questions after the reading; printing opens every fold and data
 * disclosure. The box on selected words opens off the words, moves by drag and by arrow keys on
 * its handle, and so does the hover card over sent words. A move is local: the page keeps
 * it in memory, so the card opens where the box or card sat, but nothing is saved or sent, and a
 * reload forgets it.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { selectWords } from './select-words.ts'
import { inBars } from './panes.ts'

const DOC = 'orders-design-review'
const AT = '2026-10-20T10:00:00.000Z'
const WAIT = { timeout: 45_000 }
const WORDS = '#left .seg[data-steps="w-cancel"]'
const SEEDED: Answers = {
  ...emptyAnswers(DOC),
  comments: [
    { id: 'c1', node: 'op-backfill', text: 'Can the sleep follow lag?', at: AT, sent: AT },
  ],
  choices: { 'q-batch': { selected: ['10k'], at: AT, sent: AT } },
}

let browser: Browser
let base: string
let dir: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-print-box-'))
  dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(dir, `${DOC}.json`),
  )
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

async function open(answers: Answers = emptyAnswers(DOC), width = 1440, bars = true) {
  writeFileSync(join(dir, `${DOC}.answers.json`), JSON.stringify(answers))
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  // In Bars the conversation is open on load, so sending a comment does not move the reading.
  const page = cspSafe(await context.newPage())
  if (bars) await inBars(page)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await ready(page)
  return { page, errors, context }
}
const ready = (page: Page) =>
  page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`, undefined, WAIT)
const shown = (page: Page, sel: string) =>
  page.evaluate<boolean>(
    `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`,
  )
type Rect = { left: number; top: number; right: number; bottom: number }
const rectOf = (page: Page, sel: string) =>
  page.evaluate<Rect>(
    `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })()`,
  )
const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Select the step's words and open the comment box on them with c. */
async function openBox(page: Page) {
  await selectWords(page, WORDS)
  await page.waitForFunction(`!document.querySelector('#anno').hidden`, undefined, WAIT)
  const words = await page.evaluate<Rect>(
    `(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })()`,
  )
  await page.keyboard.press('c')
  await page.waitForFunction(`!document.querySelector('#anno-form').hidden`, undefined, WAIT)
  return words
}
const savedAnswers = () =>
  JSON.parse(readFileSync(join(dir, `${DOC}.answers.json`), 'utf8')) as Answers
const savedText = () => readFileSync(join(dir, `${DOC}.answers.json`), 'utf8')

/** Scroll the step's words into view and hover them until the card shows; the words' rect. */
async function hoverWords(page: Page) {
  await page.evaluate(
    `(() => { const l = document.querySelector('#left'); l.scrollTop += document.querySelector(${JSON.stringify(WORDS)}).getBoundingClientRect().top - l.getBoundingClientRect().top - l.clientHeight / 3; })()`,
  )
  const at = await rectOf(page, WORDS)
  await page.mouse.move(at.left + 20, (at.top + at.bottom) / 2)
  await page.waitForFunction(`!document.querySelector('.qpop').hidden`, undefined, WAIT)
  return at
}
/** Move the mouse off the words and the card until the card hides. */
async function leaveWords(page: Page) {
  await page.mouse.move(4, 450)
  await page.mouse.move(6, 452)
  await page.waitForFunction(`document.querySelector('.qpop').hidden`, undefined, WAIT)
}
/** Write a comment on the step's words through the box, sent, and wait until it is stored. */
async function sendComment(page: Page, text: string) {
  await openBox(page)
  await page.fill('#anno-text', text)
  await page.click('#anno-form button[value="send"]')
  await page.waitForFunction(`document.querySelector('#anno').hidden`, undefined, WAIT)
  await expect.poll(() => savedAnswers().comments.length, WAIT).toBe(1)
}
/** Every request the page makes that is not a GET: a save or a send would be one. */
function watchWrites(page: Page) {
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(`${r.method()} ${r.url()}`)
  })
  return writes
}

test.describe('print', () => {
  for (const style of ['Bars', 'Islands'])
    test(`bars, panes and overlays drop out; the conversation follows the reading: ${style}`, async () => {
      const { page, errors, context } = await open(SEEDED, 1440, style === 'Bars')
      await page.click('#thumb')
      await page.emulateMedia({ media: 'print' })
      for (const sel of [
        '#thumb',
        '#island',
        '#corner',
        '#line',
        '.pins',
        '#nav-pane',
        '.gutter',
        '.tabs',
        '#filters',
        '#settings-btn',
      ])
        expect(await shown(page, sel), sel).toBe(false)
      // The sent thread and the answered question print; questions with no answer do not.
      expect(await shown(page, '#right li[data-comment="c1"]')).toBe(true)
      expect(await shown(page, '#q-q-batch')).toBe(true)
      expect(await shown(page, '#q-q-rank-fn')).toBe(false)
      // Only the chosen option prints, and no reply box or send button.
      expect(
        await page.evaluate<number>(
          `[...document.querySelectorAll('#q-q-batch .opt')].filter((o) => o.getClientRects().length).length`,
        ),
      ).toBe(1)
      expect(await shown(page, '#right .reply-form')).toBe(false)
      const left = await rectOf(page, '#left'),
        conv = await rectOf(page, '#conv')
      expect(conv.top).toBeGreaterThanOrEqual(left.bottom - 1)
      // The reading is not clipped to the window.
      expect(
        await page.evaluate<number>(
          `document.querySelector('#left').scrollHeight - document.querySelector('#left').clientHeight`,
        ),
      ).toBeLessThanOrEqual(1)
      await page.emulateMedia({ media: 'screen' })
      expect(await shown(page, '#thumb')).toBe(true)
      expect(errors).toEqual([])
      await context.close()
    })

  test('a long text answer prints whole, and a draft does not print', async () => {
    const long = Array.from(
      { length: 12 },
      (_, i) => `Line ${i + 1} of the answer, long enough to wrap.`,
    ).join(' ')
    const { page, context } = await open({
      ...emptyAnswers(DOC),
      comments: [{ id: 'd1', node: 'op-backfill', text: 'Not sent yet.', at: AT }],
      choices: { 'q-drop-timing': { selected: [], note: long, at: AT, sent: AT } },
    })
    await page.emulateMedia({ media: 'print' })
    expect(await shown(page, '#q-q-drop-timing')).toBe(true)
    const clipped = await page.evaluate<number>(
      `(() => { const t = document.querySelector('#q-q-drop-timing textarea'); return t.scrollHeight - t.clientHeight; })()`,
    )
    expect(clipped).toBeLessThanOrEqual(1)
    expect(await shown(page, '#right li[data-comment="d1"]')).toBe(false)
    expect(await shown(page, '#node-op-backfill')).toBe(false)
    await context.close()
  })

  test('with nothing to show, the conversation does not print', async () => {
    const { page, context } = await open()
    await page.emulateMedia({ media: 'print' })
    expect(await shown(page, '#conv')).toBe(false)
    await context.close()
  })

  test('print uses the light tokens under a dark theme', async () => {
    const { page, context } = await open()
    await page.evaluate(`document.querySelector('[data-theme-choice="dark"]').click()`)
    const bg = `getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`
    expect(await page.evaluate<string>(bg)).toBe('#1c1c1e')
    await page.emulateMedia({ media: 'print' })
    expect(await page.evaluate<string>(bg)).toBe('#f5f5f7')
    expect(await page.evaluate<string>(`getComputedStyle(document.body).color`)).toBe(
      'rgb(29, 29, 31)',
    )
    await page.emulateMedia({ media: 'screen', colorScheme: 'dark' })
    await page.evaluate(`document.querySelector('[data-theme-choice="system"]').click()`)
    expect(await page.evaluate<string>(bg)).toBe('#1c1c1e')
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' })
    expect(await page.evaluate<string>(bg)).toBe('#f5f5f7')
    await context.close()
  })

  test('printing opens every fold and data disclosure, but not source excerpts', async () => {
    const { page, context } = await open()
    // A data disclosure: any plain details in the reading.
    await page.evaluate(
      `document.querySelector('#left [data-block="intro"]').insertAdjacentHTML('beforeend', '<details id="data-t"><summary>Data table</summary><p>rows</p></details>')`,
    )
    await page.evaluate(`window.dispatchEvent(new Event('beforeprint'))`)
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('#left details:not([open]):not(.excerpt, .mermaid-src)').length`,
      ),
    ).toBe(0)
    expect(await page.evaluate<boolean>(`document.querySelector('#data-t').open`)).toBe(true)
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('#left details.excerpt[open]').length`,
      ),
    ).toBe(0)
    await page.evaluate(`window.dispatchEvent(new Event('afterprint'))`)
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#left details[open]').length`),
    ).toBe(0)
    await context.close()
  })
})

test.describe('comment box on selected words', () => {
  test('opens off the words, with a named handle', async () => {
    const { page, errors, context } = await open()
    const words = await openBox(page)
    expect(overlaps(await rectOf(page, '#anno'), words)).toBe(false)
    expect(
      await page.evaluate<string>(
        `document.querySelector('#anno-move').getAttribute('aria-label')`,
      ),
    ).toBe('Move the comment box')
    expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('anno-text')
    expect(errors).toEqual([])
    await context.close()
  })

  test('words near the foot of the window: the box opens above them', async () => {
    const { page, context } = await open(undefined, 1440)
    await selectWords(page, WORDS)
    await page.evaluate(
      `(() => { const l = document.querySelector('#left'); const r = document.querySelector(${JSON.stringify(WORDS)}).getBoundingClientRect(); l.scrollTop -= innerHeight - 90 - r.bottom; })()`,
    )
    await page.waitForFunction(`!document.querySelector('#anno').hidden`, undefined, WAIT)
    await page.keyboard.press('c')
    const words = await rectOf(page, WORDS)
    const box = await rectOf(page, '#anno')
    expect(overlaps(box, words)).toBe(false)
    expect(box.bottom).toBeLessThanOrEqual(words.top)
    await context.close()
  })

  test('the handle moves the box by drag and by arrow keys', async () => {
    const { page, context } = await open()
    await openBox(page)
    const start = await rectOf(page, '#anno')
    const grip = await rectOf(page, '#anno-move')
    await page.mouse.move(grip.left + 4, grip.top + 4)
    await page.mouse.down()
    await page.mouse.move(grip.left + 4 - 200, grip.top + 4 + 60, { steps: 5 })
    await page.mouse.up()
    const dragged = await rectOf(page, '#anno')
    expect(Math.round(dragged.left - start.left)).toBe(-200)
    expect(Math.round(dragged.top - start.top)).toBe(60)
    await page.focus('#anno-move')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Shift+ArrowRight')
    const keyed = await rectOf(page, '#anno')
    expect(Math.round(keyed.top - dragged.top)).toBe(10)
    expect(Math.round(keyed.left - dragged.left)).toBe(40)
    // The box stays inside the window.
    for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+ArrowUp')
    expect((await rectOf(page, '#anno')).top).toBe(8)
    await context.close()
  })

  test('a cancelled pointer ends the drag', async () => {
    const { page, context } = await open()
    await openBox(page)
    const grip = await rectOf(page, '#anno-move')
    await page.mouse.move(grip.left + 4, grip.top + 4)
    await page.mouse.down()
    await page.evaluate(
      `document.querySelector('#anno-move').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 }))`,
    )
    const before = await rectOf(page, '#anno')
    await page.mouse.move(grip.left - 150, grip.top + 80, { steps: 5 })
    expect(await rectOf(page, '#anno')).toEqual(before)
    await page.mouse.up()
    await context.close()
  })

  // Both run from the space before a line. The first ends in the indent of the next line, which
  // the saved quote trims; the second spans both lines.
  for (const [name, end] of [
    ['space around one line', `r.setEndBefore(cancel.previousElementSibling)`],
    ['two lines', `r.setEndAfter(cancel)`],
  ] as const)
    test(`a selection with ${name}: in the same page, the card opens where the box sat`, async () => {
      const { page, errors, context } = await open()
      await page.evaluate(`(() => {
      const load = document.querySelector('#left .seg[data-steps="w-load"]');
      const l = document.querySelector('#left');
      l.scrollTop += load.getBoundingClientRect().top - l.getBoundingClientRect().top - l.clientHeight / 3;
      const cancel = document.querySelector('#left .seg[data-steps="w-cancel"]');
      const r = document.createRange(); r.setStart(load.nextSibling, 1); ${end};
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    })()`)
      await page.waitForFunction(`!document.querySelector('#anno').hidden`, undefined, WAIT)
      await page.keyboard.press('c')
      await page.focus('#anno-move')
      for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight')
      await page.fill('#anno-text', 'Two lines.')
      const sat = await rectOf(page, '#anno')
      await page.click('#anno-form button[value="send"]')
      await expect.poll(() => savedAnswers().comments.length, WAIT).toBe(1)
      // Where the box sat, from the words as the page paints them.
      const words = await page.evaluate<Rect>(
        `(() => { const b = [...CSS.highlights.get('parley-anno')][0].getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; })()`,
      )
      const box = { dx: sat.left - words.left, dy: sat.top - words.top }
      expect(savedAnswers().comments[0]).not.toHaveProperty('box')
      await page.evaluate(
        `(() => { const l = document.querySelector('#left'); l.scrollTop += document.querySelector(${JSON.stringify(WORDS)}).getBoundingClientRect().top - l.getBoundingClientRect().top - l.clientHeight / 3; })()`,
      )
      const painted = await page.evaluate<Rect & { hx: number; hy: number }>(`(() => {
      const r = [...CSS.highlights.get('parley-anno')][0]; const b = r.getBoundingClientRect(); const h = r.getClientRects()[r.getClientRects().length - 1];
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, hx: h.left + 4, hy: (h.top + h.bottom) / 2 };
    })()`)
      await page.mouse.move(painted.hx, painted.hy)
      await page.waitForFunction(`!document.querySelector('.qpop').hidden`, undefined, WAIT)
      const card = await rectOf(page, '.qpop')
      expect(Math.abs(card.left - painted.left - box.dx)).toBeLessThanOrEqual(1.5)
      expect(Math.abs(card.top - painted.top - box.dy)).toBeLessThanOrEqual(1.5)
      expect(errors).toEqual([])
      await context.close()
    })

  test('a moved box saves no offset; the card sits there in this page only', async () => {
    const { page, errors, context } = await open()
    const words = await openBox(page)
    await page.focus('#anno-move')
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
    const box = await rectOf(page, '#anno')
    const offset = { dx: box.left - words.left, dy: box.top - words.top }
    await page.fill('#anno-text', 'Why return early here?')
    await page.click('#anno-form button[value="send"]')
    await page.waitForFunction(`document.querySelector('#anno').hidden`, undefined, WAIT)
    await expect.poll(() => savedAnswers().comments.length, WAIT).toBe(1)
    expect(savedAnswers().comments[0]).not.toHaveProperty('box')

    const at = await hoverWords(page)
    const card = await rectOf(page, '.qpop')
    // The words' line box and the painted range differ by under a pixel.
    expect(Math.abs(card.left - at.left - offset.dx)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(card.top - at.top - offset.dy)).toBeLessThanOrEqual(1.5)

    // A reload forgets the place: the card opens off the words again.
    await page.reload()
    await ready(page)
    const again = await hoverWords(page)
    expect(overlaps(await rectOf(page, '.qpop'), again)).toBe(false)
    expect(errors).toEqual([])
    await context.close()
  })

  test('the hover card moves by its handle; nothing is saved or sent', async () => {
    const { page, errors, context } = await open()
    await sendComment(page, 'Is this the right order?')
    const before = savedText()
    const writes = watchWrites(page)

    const at = await hoverWords(page)
    expect(
      await page.evaluate<string>(
        `document.querySelector('.qpop .qpop-move').getAttribute('aria-label')`,
      ),
    ).toBe('Move the card')
    const start = await rectOf(page, '.qpop')
    expect(overlaps(start, at)).toBe(false)
    const grip = await rectOf(page, '.qpop .qpop-move')
    await page.mouse.move(grip.left + 4, grip.top + 4)
    await page.mouse.down()
    await page.mouse.move(grip.left + 4 + 150, grip.top + 4 - 40, { steps: 5 })
    await page.mouse.up()
    const dragged = await rectOf(page, '.qpop')
    expect(Math.round(dragged.left - start.left)).toBe(150)
    expect(Math.round(dragged.top - start.top)).toBe(-40)
    // The arrow keys move it too.
    await page.focus('.qpop .qpop-move')
    await page.keyboard.press('ArrowDown')
    const keyed = await rectOf(page, '.qpop')
    expect(Math.round(keyed.top - dragged.top)).toBe(10)

    // Left and hovered again, the card opens where it was moved.
    await leaveWords(page)
    await hoverWords(page)
    const back = await rectOf(page, '.qpop')
    expect(Math.abs(back.left - keyed.left)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(back.top - keyed.top)).toBeLessThanOrEqual(1.5)

    // The move changed only the page: no request wrote anything and the file is as it was.
    expect(writes).toEqual([])
    expect(savedText()).toBe(before)
    expect(savedAnswers().comments[0]).not.toHaveProperty('box')
    expect(errors).toEqual([])
    await context.close()
  })

  test('a box left where it opened leaves the card in its default place', async () => {
    const { page, context } = await open()
    await openBox(page)
    await page.fill('#anno-text', 'Fine as is.')
    await page.click('#anno-form button[value="send"]')
    await expect.poll(() => savedAnswers().comments.length, WAIT).toBe(1)
    const at = await rectOf(page, WORDS)
    await page.mouse.move(at.left + 20, (at.top + at.bottom) / 2)
    await page.waitForFunction(`!document.querySelector('.qpop').hidden`, undefined, WAIT)
    const card = await rectOf(page, '.qpop')
    expect(overlaps(card, at)).toBe(false)
    await context.close()
  })
})
