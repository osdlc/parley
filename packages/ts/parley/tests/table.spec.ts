/**
 * A page with tables shows state words and delta words beside their colours, numbers aligned right,
 * coverage bars and a tally, in light and dark, with no policy violation; clicking a cell selects
 * the cell, clicking a row's name selects the row. A page without a table carries none of its
 * styles. With PARLEY_SHOTS=<folder> it also saves shots; PARLEY_SHOTS_TAG names them (default
 * `after`; `before` renders the same facts as markdown tables in prose, the closest the old blocks
 * came).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import type { Block } from '../src/blocks/types.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  click(sel: string): Promise<void>
  screenshot(opts: { path: string; fullPage?: boolean }): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

const read = (f: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, '../examples/process', f), 'utf8'))
const CHECKS = read('pr-checks.json')
const DEPS = read('dependency-review.json')
const PLAIN = {
  id: 'plain',
  title: 'No table',
  created: '2026-10-21',
  blocks: [{ type: 'prose', id: 'a', text: 'Just paragraphs.' }],
}
/** What the old blocks could show: each table as a markdown table in prose. */
const before = (d: Record<string, any>, id: string) => ({
  ...d,
  id,
  questions: [],
  blocks: d.blocks.map((b: Block) =>
    b.type === 'table'
      ? {
          id: b.id,
          type: 'prose',
          text: renderMarkdown({ id: 'x', title: '', created: '2026-10-21', blocks: [b] })
            .split('\n## ')[1]!
            .split('\n')
            .slice(1)
            .join('\n')
            .trim(),
        }
      : b,
  ),
})

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-table-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'pr-checks.json'), JSON.stringify(CHECKS))
  writeFileSync(join(dir, 'dependency-review.json'), JSON.stringify(DEPS))
  writeFileSync(join(dir, 'plain.json'), JSON.stringify(PLAIN))
  writeFileSync(join(dir, 'before-checks.json'), JSON.stringify(before(CHECKS, 'before-checks')))
  writeFileSync(join(dir, 'before-deps.json'), JSON.stringify(before(DEPS, 'before-deps')))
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
  await page.setViewportSize({ width: 1100, height: 1500 })
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
  return page
}

const texts = (page: Page, sel: string) =>
  page.evaluate<string[]>(
    `Array.from(document.querySelectorAll(${JSON.stringify(sel)}), (e) => e.textContent.trim())`,
  )

for (const theme of ['light', 'dark'] as const) {
  test(`tables render in ${theme}`, async () => {
    test.setTimeout(30_000)
    const page = await open('pr-checks', theme)
    // The tally and every state cell print their words.
    expect(await texts(page, '[data-block="tests"] .dt-tally .chip')).toEqual([
      '✓ 2 pass',
      '✕ 1 fail',
      '– 1 skip',
    ])
    expect(
      await texts(
        page,
        '[data-block="tests"] tbody td .chip.tone-ok, [data-block="tests"] tbody td .chip.tone-bad, [data-block="tests"] tbody td .chip.tone-skip',
      ).then((t) => t.length),
    ).toBeGreaterThan(3)
    // A delta says which way it went for a screen reader, and a note is read with its cell.
    expect(await texts(page, '[data-node="t-e2e.change"] .sr-only')).toEqual([
      'worse',
      'Two retries of the same spec.',
    ])
    expect(
      await page.evaluate<boolean>(
        `(() => { const td = document.querySelector('[data-node="t-e2e.change"]'); return !!document.getElementById(td.getAttribute('aria-describedby')) })()`,
      ),
    ).toBe(true)
    // Numbers align right; text left.
    const align = await page.evaluate<string[]>(
      `['t-unit.time', 't-unit.result'].map((id) => getComputedStyle(document.querySelector('[data-node="' + id + '"]')).textAlign)`,
    )
    expect(align).toEqual(['right', 'left'])
    // Coverage bars are drawn at the cell's share.
    const bar = await page.evaluate<number>(
      `(() => { const b = document.querySelector('[data-node="c-lib.lines"] .dt-bar'); return b.firstElementChild.getBoundingClientRect().width / b.getBoundingClientRect().width })()`,
    )
    expect(bar).toBeGreaterThan(0.85)
    expect(bar).toBeLessThan(0.95)
    // Sort: coverage descending, CI jobs bad first.
    expect(await texts(page, '[data-block="coverage"] tbody th')).toEqual([
      'src/lib',
      'src/blocks',
      'src/commands',
    ])
    expect(await texts(page, '[data-block="ci"] tbody th')).toEqual([
      'test',
      'lint',
      'deploy-preview',
    ])
    // Clicking a cell selects the cell; clicking a row's name selects the row.
    await page.click('[data-node="t-e2e.time"]')
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('[data-node="t-e2e.time"]').classList.contains('on')`,
      ),
    ).toBe(true)
    await page.click('tr[data-node="t-unit"] th')
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('tr[data-node="t-unit"]').classList.contains('on')`,
      ),
    ).toBe(true)
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    await page.close()

    const deps = await open('dependency-review', theme)
    // Groups head their rows; fields show label and value pairs.
    expect(await texts(deps, '[data-block="risks"] .dt-group')).toEqual(['Build', 'Tests'])
    expect(await texts(deps, '[data-block="vitest-fields"] dt')).toEqual([
      'Registry',
      'Published',
      'Dependencies',
      'Unpacked size',
      'Engines',
    ])
    expect(await texts(deps, '[data-node="d-esbuild.size"]')).toEqual(['9.4 MB'])
    expect(await deps.evaluate<string[]>('window.__violations')).toEqual([])
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      for (const [doc, name] of [
        ['checks', 'pr-checks'],
        ['deps', 'dependency-review'],
      ] as const) {
        const shot = await open(TAG === 'before' ? `before-${doc}` : name, theme)
        await shot.screenshot({
          path: join(SHOTS, `table-${doc}--${theme}--${TAG}.png`),
          fullPage: true,
        })
        await shot.close()
      }
    }
    await deps.close()
  })
}

test('a page without a table carries none of its styles', async () => {
  test.setTimeout(20_000)
  const sheet = `Array.from(document.styleSheets).some((s) => Array.from(s.cssRules).some((r) => /dt-bar/.test(r.cssText)))`
  const page = await open('plain', 'light')
  expect(await page.evaluate<boolean>(sheet)).toBe(false)
  await page.close()
  const full = await open('pr-checks', 'light')
  expect(await full.evaluate<boolean>(sheet)).toBe(true)
  await full.close()
})
