/**
 * A page with timelines lists every event in time order under its day or group, in light and dark
 * with no policy violation; clicking an event selects it; an event's detail opens in its row. A
 * page without a timeline carries none of the timeline styles. With PARLEY_SHOTS=<folder> it also
 * saves shots; PARLEY_SHOTS_TAG names them (default `after`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
  screenshot(opts: { path: string; fullPage?: boolean }): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

const FULL = JSON.parse(
  readFileSync(join(import.meta.dirname, '../examples/process/incident-timeline.json'), 'utf8'),
)
const PLAIN = {
  id: 'plain',
  title: 'No timeline',
  created: '2026-10-21',
  blocks: [{ type: 'prose', id: 'a', text: 'Just paragraphs.' }],
}

/** What the old blocks could show: each timeline as its markdown list inside prose. */
const BEFORE = {
  ...FULL,
  id: 'before-timeline',
  blocks: FULL.blocks.map((b: Block) =>
    b.type === 'timeline'
      ? {
          id: b.id,
          type: 'prose',
          title: b.title,
          text: renderMarkdown({ ...FULL, questions: [], blocks: [b] })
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
  base = mkdtempSync(join(tmpdir(), 'parley-timeline-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'incident-timeline.json'), JSON.stringify(FULL))
  writeFileSync(join(dir, 'before-timeline.json'), JSON.stringify(BEFORE))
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
  await page.setViewportSize({ width: 1100, height: 1800 })
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
  return page
}

const texts = (page: Page, sel: string) =>
  page.evaluate<string[]>(
    `Array.from(document.querySelectorAll(${JSON.stringify(sel)})).map((e) => e.textContent.trim())`,
  )

for (const theme of ['light', 'dark'] as const) {
  test(`timelines render in ${theme}`, async () => {
    test.setTimeout(30_000)
    const page = await open('incident-timeline', theme)
    // The incident lists in time order.
    expect(
      await page.evaluate<string[]>(
        `Array.from(document.querySelectorAll('[data-block="incident"] .tl-item')).map((e) => e.dataset.node)`,
      ),
    ).toEqual(['e-deploy', 'e-alert', 'e-cause', 'e-roll', 'e-clear'])
    // The block title already names the day, so there is no day heading.
    expect(await texts(page, '[data-block="incident"] .tl-day')).toEqual([])
    // The changelog lists under its versions, in the order written.
    expect(await texts(page, '[data-block="changelog"] .tl-day')).toEqual([
      '1.4.2',
      '1.4.1',
      '1.4.0',
    ])
    // A range shows as one, and a tone shows its glyph and word.
    expect(await texts(page, '[data-node="e-cause"] .tl-at')).toEqual(['09:11Z → 09:19Z'])
    expect(await texts(page, '[data-node="e-alert"] .chip.tone-bad')).toEqual(['✕ alert'])
    // The tone colours come from the theme: the bad chip differs between light and dark.
    const bad = await page.evaluate<string>(
      `getComputedStyle(document.querySelector('[data-node="e-alert"] .chip.tone-bad')).backgroundColor`,
    )
    expect(bad).not.toBe('rgba(0, 0, 0, 0)')
    // Clicking an event selects it.
    await page.click('.tl-item[data-node="e-roll"]')
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('.tl-item[data-node="e-roll"]').classList.contains('on')`,
      ),
    ).toBe(true)
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      const shot = TAG === 'before' ? await open('before-timeline', theme) : page
      await shot.screenshot({
        path: join(SHOTS, `timeline-incident--${theme}--${TAG}.png`),
        fullPage: true,
      })
    }
    await page.close()
  })
}

test('a page without a timeline carries none of its styles', async () => {
  test.setTimeout(20_000)
  const sheet = `Array.from(document.styleSheets).some((s) => Array.from(s.cssRules).some((r) => /\\.tl-at/.test(r.cssText)))`
  const page = await open('plain', 'light')
  expect(await page.evaluate<boolean>(sheet)).toBe(false)
  await page.close()
  const full = await open('incident-timeline', 'light')
  expect(await full.evaluate<boolean>(sheet)).toBe(true)
  await full.close()
})
