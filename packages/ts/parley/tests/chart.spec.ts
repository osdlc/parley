/**
 * A page with charts draws every plotted value as a mark with its own item id, in light and dark
 * with no policy violation; the series colours differ by theme; clicking a bar selects it, and the
 * Data table under the chart is reached by the keyboard and selects the same item. On a phone a tap
 * on a bar selects it and shows its value. A page without a chart carries none of the chart styles. With PARLEY_SHOTS=<folder> it also saves shots;
 * PARLEY_SHOTS_TAG names them (default `after`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { Block } from '../src/blocks/types.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  click(sel: string): Promise<void>
  focus(sel: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  touchscreen: { tap(x: number, y: number): Promise<void> }
  screenshot(opts: { path: string; fullPage?: boolean }): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  newContext(opts: {
    viewport: { width: number; height: number }
    hasTouch: boolean
    isMobile: boolean
  }): Promise<{ newPage(): Promise<Page>; close(): Promise<void> }>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

const BENCH = JSON.parse(
  readFileSync(join(import.meta.dirname, '../examples/numbers/benchmark-comparison.json'), 'utf8'),
)
const PLAIN = {
  id: 'plain',
  title: 'No chart',
  created: '2026-10-21',
  blocks: [{ type: 'prose', id: 'a', text: 'Just paragraphs.' }],
}

/** What the old blocks could show: each chart as a markdown table of its values in prose. */
const BEFORE = {
  ...BENCH,
  id: 'before-benchmark',
  blocks: BENCH.blocks.map((b: Block) =>
    b.type === 'chart'
      ? {
          id: b.id,
          type: 'prose',
          title: b.title,
          text: renderMarkdown({ ...BENCH, questions: [], blocks: [BENCH.blocks[1], b] })
            .split(`\n## ${b.title}\n`)[1]!
            .trim(),
        }
      : b,
  ),
}

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-chart-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'benchmark-comparison.json'), JSON.stringify(BENCH))
  writeFileSync(join(dir, 'before-benchmark.json'), JSON.stringify(BEFORE))
  writeFileSync(join(dir, 'plain.json'), JSON.stringify(PLAIN))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

async function open(doc: string, theme: 'light' | 'dark'): Promise<Page> {
  const page = cspSafe(await browser!.newPage())
  await page.addInitScript(
    `window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective))`,
  )
  await page.setViewportSize({ width: 1100, height: 2600 })
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
  return page
}

const count = (page: Page, sel: string) =>
  page.evaluate<number>(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
const on = (page: Page, sel: string) =>
  page.evaluate<boolean>(`document.querySelector(${JSON.stringify(sel)}).classList.contains('on')`)

for (const theme of ['light', 'dark'] as const) {
  test(`charts render in ${theme}`, async () => {
    test.setTimeout(30_000)
    const page = await open('benchmark-comparison', theme)
    // One mark per value: 5 scenarios by 2 series, 8 nights by 2 series, 2 runs by 3 series.
    expect(await count(page, '[data-block="compare"] svg rect.m[data-node]')).toBe(10)
    expect(await count(page, '[data-block="nightly"] svg [class~="m"][data-node]')).toBe(16)
    expect(await count(page, '[data-block="share"] svg rect.m[data-node]')).toBe(6)
    expect(await count(page, '[data-block="compare"] svg [data-node="budget"]')).toBe(1)
    // Each chart has a text alternative and a legend when it has several series.
    expect(
      await page.evaluate<string>(
        `document.querySelector('[data-block="nightly"] .ch > svg').getAttribute('aria-label')`,
      ),
    ).toContain('Line chart of Nightly p95 latency. Checkout: 8 values, 146 ms to 231 ms')
    expect(await count(page, '[data-block="nightly"] .ch-key li')).toBe(2)
    // The series colours come from the theme: slot 1 differs between light and dark.
    expect(
      await page.evaluate<string>(
        `getComputedStyle(document.querySelector('[data-node="compare.cart.main"]')).fill`,
      ),
    ).toBe(theme === 'light' ? 'rgb(42, 120, 214)' : 'rgb(57, 135, 229)')
    // Clicking a bar selects that value; the Data table is closed until opened.
    await page.click('svg [data-node="compare.pay.pr"]')
    expect(await on(page, 'svg [data-node="compare.pay.pr"]')).toBe(true)
    await page.evaluate(`document.querySelector('[data-block="compare"] details').open = true`)
    await page.focus('[data-block="compare"] td[data-node="compare.quote.main"]')
    await page.keyboard.press('Enter')
    expect(await on(page, 'td[data-node="compare.quote.main"]')).toBe(true)
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      const shot = TAG === 'before' ? await open('before-benchmark', theme) : page
      await shot.screenshot({
        path: join(SHOTS, `chart-benchmark--${theme}--${TAG}.png`),
        fullPage: true,
      })
    }
    await page.close()
  })
}

test('a page without a chart carries none of its styles', async () => {
  test.setTimeout(20_000)
  const sheet = `Array.from(document.styleSheets).some((s) => Array.from(s.cssRules).some((r) => /--s1/.test(r.cssText)))`
  const page = await open('plain', 'light')
  expect(await page.evaluate<boolean>(sheet)).toBe(false)
  await page.close()
  const full = await open('benchmark-comparison', 'light')
  expect(await full.evaluate<boolean>(sheet)).toBe(true)
  await full.close()
})

for (const where of ['mid-screen', 'at the foot of the screen'] as const)
  test(`on a phone, a tap on a bar ${where} selects it and shows its value until the next touch`, async () => {
    test.setTimeout(30_000)
    const context = await browser!.newContext({
      viewport: { width: 390, height: 664 },
      hasTouch: true,
      isMobile: true,
    })
    const page = cspSafe(await context.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/benchmark-comparison`)
    await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
    const bar = 'svg [data-node="compare.pay.pr"]'
    await page.evaluate(`document.querySelector('${bar}').scrollIntoView({ block: 'center' })`)
    // At the foot, the bar's callout has no room under it, so the reading scrolls to show it.
    if (where !== 'mid-screen')
      await page.evaluate(
        `(() => { const r = document.querySelector('${bar}').getBoundingClientRect(); document.querySelector('#left').scrollTop += r.top + r.height / 2 - (innerHeight - 25) })()`,
      )
    await sleep(400)
    const scrolled = await page.evaluate<number>(`document.querySelector('#left').scrollTop`)
    const centre = async (sel: string) =>
      page.evaluate<number[]>(
        `(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`,
      )
    const [x, y] = await centre(bar)
    await page.touchscreen.tap(x!, y!)
    await page.waitForFunction(`!document.querySelector('#line-tip').hidden`)
    // It stays up while the reading scrolls, and moves with the bar.
    await sleep(750)
    if (where !== 'mid-screen')
      expect(
        await page.evaluate<number>(`document.querySelector('#left').scrollTop`),
      ).toBeGreaterThan(scrolled + 50)
    expect(await page.evaluate<boolean>(`document.querySelector('#line-tip').hidden`)).toBe(false)
    expect(await page.evaluate<string>(`document.querySelector('#line-tip').textContent`)).toBe(
      'Pay · PR: 152 ms',
    )
    // The tap still does what it did: it selects the bar.
    expect(await on(page, bar)).toBe(true)
    // The value sits above the bar.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#line-tip').getBoundingClientRect().bottom <= document.querySelector('${bar}').getBoundingClientRect().top`,
      ),
    ).toBe(true)
    // A touch anywhere else takes it away.
    const [hx, hy] = await centre('[data-block="compare"] .ch-key')
    await page.touchscreen.tap(hx!, hy!)
    await page.waitForFunction(`document.querySelector('#line-tip').hidden`)
    await context.close()
  })
