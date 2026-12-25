/**
 * The question meter in a real browser: each segment's name and tooltip carry its number and
 * state, the current question has a ring that is not clipped, the keyboard opens a question, and
 * 40 questions scroll inside the status island at 1440 px and at 400 px.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { showStatus } from './panes.ts'
import { DESIGN, designAnswers, manyQuestions } from './meter-fixture.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  focus(selector: string): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`
const MANY = `${DESIGN}-many`

let browser: Browser | undefined
let base: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-meter-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(join(EXAMPLES, 'sql', `${DESIGN}.json`), join(dir, `${DESIGN}.json`))
  writeFileSync(join(dir, `${DESIGN}.answers.json`), JSON.stringify(designAnswers()))
  const many = manyQuestions(JSON.parse(readFileSync(join(dir, `${DESIGN}.json`), 'utf8')), 40)
  writeFileSync(join(dir, `${MANY}.json`), JSON.stringify(many.doc))
  writeFileSync(join(dir, `${MANY}.answers.json`), JSON.stringify(many.answers))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

const open = async (id: string, width: number) => {
  const page = cspSafe(await browser!.newPage())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width, height: 800 })
  await page.goto(`http://127.0.0.1:${port}/d/${id}`)
  await page.waitForFunction(READY, undefined, WAIT)
  await page.evaluate(`document.querySelector('#intro-close')?.click()`)
  // The meter is in the status island's fold-out.
  await showStatus(page)
  return { page, errors }
}
const seg = (id: string) => `document.querySelector('.qseg[data-nav-question="${id}"]')`

test('each segment names its number and state, and its tooltip says the same', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(DESIGN, 1440)
  const label = (id: string) => page.evaluate<string>(`${seg(id)}.getAttribute('aria-label')`)
  expect(await label('q-enum-vs-table')).toMatch(/^Question 1: answered\. Enum type/)
  expect(await label('q-batch')).toMatch(/^Question 2: asked back\. Backfill batch size/)
  expect(await label('q-rank-fn')).toMatch(/^Question 3: needs your answer\. Ties at the cut-off/)
  expect(await page.evaluate<string>(`${seg('q-batch')}.title`)).toBe(
    'Question 2: asked back\nBackfill batch size and pacing. Pick what the write load tolerates.',
  )
  // The state is in the fill as well as the colour: outlined open, half asked, full answered.
  const fill = (id: string) =>
    page.evaluate<string>(`getComputedStyle(${seg(id)}, '::before').backgroundImage`)
  expect(await fill('q-batch')).toContain('linear-gradient')
  expect(await fill('q-rank-fn')).toBe('none')
  expect(await label('q-refund-source')).toMatch(
    /^Question 4: needs your answer, changed since you last looked\. /,
  )
  expect(await page.evaluate<string>(`document.querySelector('#qbar-tally').title`)).toContain(
    'Red outline: needs your answer',
  )
  expect(errors).toEqual([])
  await page.close()
})

test('a question the agent closed reads as answered (closed by the agent)', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(MANY, 1440)
  expect(await page.evaluate<string>(`${seg('q-2')}.getAttribute('aria-label')`)).toMatch(
    /^Question 2: answered \(closed by the agent\)\. /,
  )
  expect(await page.evaluate<string>(`${seg('q-2')}.title`)).toMatch(
    /^Question 2: answered \(closed by the agent\)\n/,
  )
  expect(
    await page.evaluate<string>(`document.querySelector('#qbar-legend').textContent`),
  ).toContain('answered (closed by the agent)')
  expect(errors).toEqual([])
  await page.close()
})

test('at 400 px the ? button opens the legend from the keyboard', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(DESIGN, 400)
  const desc = await page.evaluate<string>(
    `document.getElementById(document.querySelector('#qbar').getAttribute('aria-describedby')).textContent`,
  )
  expect(desc).toContain('needs your answer')
  const legendShown = `document.querySelector('#qbar-legend').getClientRects().length > 0`
  expect(await page.evaluate<boolean>(legendShown)).toBe(false)
  const r = await page.evaluate<{ w: number; h: number; right: number }>(
    `(() => { const r = document.querySelector('#qbar-help').getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right }; })()`,
  )
  expect(r.w).toBeGreaterThanOrEqual(24)
  expect(r.h).toBeGreaterThanOrEqual(24)
  expect(r.right).toBeLessThanOrEqual(400)
  await page.focus('#qbar-help')
  await page.keyboard.press('Enter')
  expect(await page.evaluate<boolean>(legendShown)).toBe(true)
  expect(await page.evaluate<string>(`document.querySelector('#qbar-help').ariaExpanded`)).toBe(
    'true',
  )
  // The legend stays on the screen.
  expect(
    await page.evaluate<number>(
      `document.querySelector('#qbar-legend').getBoundingClientRect().right`,
    ),
  ).toBeLessThanOrEqual(400)
  await page.keyboard.press('Escape')
  expect(await page.evaluate<boolean>(legendShown)).toBe(false)
  expect(await page.evaluate<string>(`document.activeElement.id`)).toBe('qbar-help')
  expect(errors).toEqual([])
  await page.close()
})

test('segments are 24 px targets with a visible bar, and the current one has a whole ring', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(DESIGN, 1440)
  const box = await page.evaluate<{ w: number; h: number; bar: number }>(
    `(() => { const r = ${seg('q-rank-fn')}.getBoundingClientRect(); return { w: r.width, h: r.height, bar: parseFloat(getComputedStyle(${seg('q-rank-fn')}, '::before').height) }; })()`,
  )
  expect(box.w).toBeGreaterThanOrEqual(24)
  expect(box.h).toBeGreaterThanOrEqual(24)
  expect(box.bar).toBeGreaterThanOrEqual(10)
  await page.evaluate(`${seg('q-rank-fn')}.click()`)
  expect(await page.evaluate<boolean>(`${seg('q-rank-fn')}.classList.contains('current')`)).toBe(
    true,
  )
  const ring = await page.evaluate<string>(
    `getComputedStyle(${seg('q-rank-fn')}, '::before').boxShadow`,
  )
  expect(ring).not.toBe('none')
  // The segment went to its question and closed the island behind it.
  await showStatus(page)
  // The ring reaches 4 px past a 10 px bar: the 26 px link holds it, so the track does not clip it.
  const track = await page.evaluate<number>(`document.querySelector('.qbar-track').clientHeight`)
  expect(track).toBeGreaterThanOrEqual(box.bar + 8)
  expect(errors).toEqual([])
  await page.close()
})

test('a focused segment opens its question with Enter', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(DESIGN, 1440)
  await page.focus('.qseg[data-nav-question="q-refund-source"]')
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    `${seg('q-refund-source')}.classList.contains('current')`,
    undefined,
    WAIT,
  )
  expect(
    await page.evaluate<boolean>(
      `!!document.activeElement.closest('.question[data-question="q-refund-source"]')`,
    ),
  ).toBe(true)
  expect(errors).toEqual([])
  await page.close()
})

test('40 questions at 1440 px scroll inside the island’s meter, each segment at least 14 px', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(MANY, 1440)
  const m = await page.evaluate<{
    scroll: number
    client: number
    min: number
    right: number
    island: number
    cls: string
  }>(
    `(() => { const t = document.querySelector('.qbar-track'); const s = [...t.querySelectorAll('.qseg')].map((x) => x.getBoundingClientRect().width); return { scroll: t.scrollWidth, client: t.clientWidth, min: Math.min(...s), right: document.querySelector('.qbar').getBoundingClientRect().right, island: document.querySelector('#island').getBoundingClientRect().right, cls: t.className }; })()`,
  )
  expect(m.scroll).toBeGreaterThan(m.client)
  expect(m.cls).toContain('more-r')
  expect(m.min).toBeGreaterThanOrEqual(14)
  expect(m.right).toBeLessThanOrEqual(m.island)
  expect(errors).toEqual([])
  await page.close()
})

test('40 questions at 400 px scroll inside the meter, fade at the edge, and keep the current one in view', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(MANY, 400)
  const layout = () =>
    page.evaluate<{
      page: number
      top: number
      right: number
      min: number
      h: number
      cls: string
    }>(
      `(() => { const t = document.querySelector('.qbar-track'); const s = [...t.querySelectorAll('.qseg')].map((x) => x.getBoundingClientRect()); return { page: document.documentElement.scrollWidth, top: document.querySelector('#island').getBoundingClientRect().right, right: document.querySelector('.qbar').getBoundingClientRect().right, min: Math.min(...s.map((r) => r.width)), h: Math.min(...s.map((r) => r.height)), cls: t.className }; })()`,
    )
  const before = await layout()
  expect(before.page).toBeLessThanOrEqual(400)
  expect(before.top).toBeLessThanOrEqual(400)
  expect(before.right).toBeLessThanOrEqual(400)
  expect(before.min).toBeGreaterThanOrEqual(14)
  expect(before.h).toBeGreaterThanOrEqual(24)
  expect(before.cls).toContain('more-r')
  expect(before.cls).not.toContain('more-l')
  // The last question: the track scrolls to it and fades on the left only.
  await page.evaluate(`${seg('q-40')}.click()`)
  await page.evaluate(
    `document.querySelector('[data-toggle="right"][aria-expanded="true"]')?.click()`,
  )
  // The island closed behind the segment; open again, its track is on the current one.
  await showStatus(page)
  const inView = await page.evaluate<boolean>(
    `(() => { const t = document.querySelector('.qbar-track').getBoundingClientRect(); const r = ${seg('q-40')}.getBoundingClientRect(); return r.left >= t.left && r.right <= t.right; })()`,
  )
  expect(inView).toBe(true)
  const after = await layout()
  expect(after.cls).toContain('more-l')
  expect(after.cls).not.toContain('more-r')
  expect(errors).toEqual([])
  await page.close()
})

test('the contents counts are named in words: unanswered questions and threads', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(DESIGN, 1440)
  await page.waitForFunction(
    `!!document.querySelector('#nav .nav-c:not([hidden])')`,
    undefined,
    WAIT,
  )
  const names = await page.evaluate<string[]>(
    `[...document.querySelectorAll('#nav .nav-q:not([hidden]), #nav .nav-c:not([hidden])')].map((e) => e.getAttribute('role') + ' ' + e.getAttribute('aria-label') + ' ' + e.title)`,
  )
  expect(names.length).toBeGreaterThan(0)
  expect(names).toContain('img 2 unanswered questions 2 unanswered questions')
  expect(names).toContain('img 1 thread 1 thread')
  for (const n of names) expect(n).toMatch(/^img (\d+) (unanswered questions?|threads?) \1 /)
  // On the selected row the count keeps 4.5:1 in both themes.
  for (const scheme of ['light', 'dark'])
    expect(
      await page.evaluate<number>(`(() => {
        document.documentElement.dataset.theme = '${scheme}';
        const e = document.querySelector('#nav .nav-item .nav-q:not([hidden])'); const row = e.closest('.nav-item'); row.classList.add('on');
        // The fills are see-through: paint them over each other and read the colour that shows.
        const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const lum = (...fills) => { for (const f of fills) { c.fillStyle = f; c.fillRect(0, 0, 1, 1); } const l = [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
        const s = getComputedStyle(e), under = [getComputedStyle(document.querySelector('.nav-pane')).backgroundColor, getComputedStyle(row).backgroundColor, s.backgroundColor];
        const [hi, lo] = [lum(s.color), lum(...under)].sort((a, b) => b - a);
        row.classList.remove('on'); delete document.documentElement.dataset.theme;
        return (hi + 0.05) / (lo + 0.05);
      })()`),
    ).toBeGreaterThanOrEqual(4.5)
  // Red, like an open segment of the meter, with a ringed ? before the number.
  const q = await page.evaluate<{ color: string; ring: string; mark: string }>(
    `(() => { const e = document.querySelector('#nav .nav-q:not([hidden])'); const s = getComputedStyle(e, '::before'); return { color: getComputedStyle(e).color, ring: s.borderTopStyle, mark: s.content }; })()`,
  )
  expect(q.ring).toBe('solid')
  expect(q.mark).toBe('"?"')
  expect(q.color).toBe(
    await page.evaluate<string>(
      `(() => { const p = document.createElement('span'); p.style.color = 'var(--danger-text)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; })()`,
    ),
  )
  expect(errors).toEqual([])
  await page.close()
})
