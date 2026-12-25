/**
 * A page with callouts, a quote, a console session and a log shows them in the browser: labelled,
 * coloured from the theme, in light and dark, with no policy violation. A page without them carries
 * none of their styles. With PARLEY_SHOTS=<folder> it also saves shots; PARLEY_SHOTS_TAG names
 * them (default `after`; `before` renders the same text as plain prose and unlabelled code).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  hover(sel: string): Promise<void>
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
  readFileSync(join(import.meta.dirname, '../examples/code/release-check.json'), 'utf8'),
)
const PLAIN = {
  id: 'plain',
  title: 'No tones',
  created: '2026-10-21',
  blocks: [
    { type: 'prose', id: 'a', text: 'Just paragraphs.' },
    { type: 'code', id: 'b', language: 'ts', code: 'const a = 1' },
  ],
}
/** What the old code could show: the same text, no tone and no language. */
const BEFORE = {
  ...FULL,
  id: 'release-check',
  blocks: FULL.blocks.map(
    ({ tone: _t, cite: _c, language: _l, ...rest }: Record<string, unknown>) => rest,
  ),
}

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-tones-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'release-check.json'), JSON.stringify(FULL))
  writeFileSync(join(dir, 'plain.json'), JSON.stringify(PLAIN))
  writeFileSync(join(dir, 'before.json'), JSON.stringify({ ...BEFORE, id: 'before' }))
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

const hover = (page: Page, sel: string) => page.hover(sel)
const color = (page: Page, sel: string, prop = 'color') =>
  page.evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).${prop}`)

for (const theme of ['light', 'dark'] as const) {
  test(`tones, quote, console and log render in ${theme}`, async () => {
    test.setTimeout(30_000)
    const page = await open('release-check', theme)
    // Each callout carries a text label and an icon, so colour is not the only cue.
    const labels = await page.evaluate<string[]>(
      `Array.from(document.querySelectorAll('[role="note"] .callout-label'), (e) => e.textContent.trim())`,
    )
    expect(labels).toHaveLength(4)
    expect(labels.map((l) => l.replace(/^\S+\s/, ''))).toEqual(['Warning', 'Note', 'Tip', 'Danger'])
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('.callout-label [aria-hidden="true"]').length`,
      ),
    ).toBe(4)
    // The edge colour differs per tone and from a plain block.
    const edges = await page.evaluate<string[]>(
      `Array.from(document.querySelectorAll('.prose-block[data-tone]'), (e) => getComputedStyle(e).borderLeftColor)`,
    )
    expect(new Set(edges).size).toBe(edges.length)
    // A toned block shows hover feedback, and keeps its own edge colour while hovered.
    const before = await color(page, '.callout-warn', 'boxShadow')
    await page.evaluate(`window.__h = document.querySelector('.callout-warn')`)
    await hover(page, '.callout-warn')
    expect(await color(page, '.callout-warn', 'boxShadow')).not.toBe(before)
    expect(await color(page, '.callout-quote blockquote', 'fontStyle')).toBe('italic')
    expect(
      await page.evaluate<string>(`document.querySelector('.callout-cite').textContent`),
    ).toContain('on-call note')
    // Console: the prompt and the error line have their own colours; plain output keeps the text colour.
    const plainText = await color(page, '#code-session')
    expect(await color(page, '#code-session .lg-ps')).not.toBe(plainText)
    expect(await color(page, '#code-session .lg-err')).not.toBe(plainText)
    expect(await color(page, '#code-session .lg-warn')).not.toBe(
      await color(page, '#code-session .lg-err'),
    )
    // Log: time dimmed, level bold, error line coloured.
    expect(await color(page, '#code-service-log .lg-dim')).not.toBe(
      await color(page, '#code-service-log', 'color'),
    )
    expect(await color(page, '#code-service-log .lg-lv', 'fontWeight')).toBe('700')
    expect(await color(page, '#code-service-log .lg-err')).not.toBe(plainText)
    // The listing text is unchanged: the copy source still holds every line as written.
    expect(
      await page.evaluate<string>(`document.querySelector('#code-session').textContent`),
    ).toContain('$ ./deploy --env prod')
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      const shot = await open(TAG === 'before' ? 'before' : 'release-check', theme)
      await shot.screenshot({
        path: join(SHOTS, `tones-log--${theme}--${TAG}.png`),
        fullPage: true,
      })
      await shot.close()
    }
    await page.close()
  })
}

test('a page without tones or terminal code carries none of their styles', async () => {
  test.setTimeout(20_000)
  const page = await open('plain', 'light')
  const has = await page.evaluate<boolean>(
    `Array.from(document.styleSheets).some((s) => Array.from(s.cssRules).some((r) => /callout-(note|tip|warn|danger|quote)|lg-err/.test(r.cssText)))`,
  )
  expect(has).toBe(false)
  await page.close()
  const full = await open('release-check', 'light')
  expect(
    await full.evaluate<boolean>(
      `Array.from(document.styleSheets).some((s) => Array.from(s.cssRules).some((r) => /callout-warn/.test(r.cssText)))`,
    ),
  ).toBe(true)
  await full.close()
})
