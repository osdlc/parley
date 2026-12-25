/**
 * Print styles in a real browser. In print media the page drops its bars, panes and overlays, keeps
 * light tokens under a dark theme, and prints the threads and answered questions after the reading;
 * printing opens every fold and data disclosure.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { inBars } from './panes.ts'

const DOC = 'orders-design-review'
const AT = '2026-10-20T10:00:00.000Z'
const WAIT = { timeout: 45_000 }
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
const rectOf = (page: Page, sel: string) =>
  page.evaluate<{ top: number; bottom: number }>(
    `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })()`,
  )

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
