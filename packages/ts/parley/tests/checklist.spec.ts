/**
 * A page with a checklist shows group bars with a text alternative, the state word on every item
 * and a total, in light and dark, with no policy violation; clicking an item selects it. A page
 * without a checklist carries none of its styles. With PARLEY_SHOTS=<folder> it also saves shots;
 * PARLEY_SHOTS_TAG names them (default `after`; `before` renders the same content as a plain
 * prose list).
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
  readFileSync(join(import.meta.dirname, '../examples/process/release-progress.json'), 'utf8'),
)
const PLAIN = {
  id: 'plain',
  title: 'No checklist',
  created: '2026-10-21',
  blocks: [{ type: 'prose', id: 'a', text: 'Just paragraphs.' }],
}
/** What the old blocks could show: the same content as bullets in prose. */
const BEFORE = {
  ...FULL,
  id: 'before',
  blocks: FULL.blocks.map((b: Record<string, any>) => {
    if (b.type !== 'checklist') return b
    const line = (i: Record<string, any>) =>
      `- [${i.state === 'done' ? 'x' : ' '}] ${i.title} (${i.state ?? 'todo'})`
    const text = (b.groups ?? [{ title: '', items: b.items }])
      .map((g: Record<string, any>) =>
        [g.title && `${g.title}:`, ...g.items.map(line)].filter(Boolean).join('\n'),
      )
      .join('\n\n')
    return { id: b.id, type: 'prose', text }
  }),
}

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-checklist-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'release-progress.json'), JSON.stringify(FULL))
  writeFileSync(join(dir, 'plain.json'), JSON.stringify(PLAIN))
  writeFileSync(join(dir, 'before.json'), JSON.stringify(BEFORE))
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

for (const theme of ['light', 'dark'] as const) {
  test(`checklist renders in ${theme}`, async () => {
    test.setTimeout(30_000)
    const page = await open('release-progress', theme)
    // Each group has a bar with a text alternative; the total is last.
    const labels = await page.evaluate<string[]>(
      `Array.from(document.querySelectorAll('.q-progress'), (e) => e.getAttribute('aria-label'))`,
    )
    expect(labels).toEqual([
      'Alpha: 50% done (1 done, 1 doing, 1 todo)',
      'New blocks: 33% done (1 done, 1 blocked, 1 todo)',
      'Total: 44% done (2 done, 1 doing, 1 blocked, 2 todo)',
    ])
    // The first bar is drawn: its done segment has width, and its colour differs from the track.
    const seg = await page.evaluate<{ w: number; c: string; t: string }>(
      `(() => { const b = document.querySelector('.q-progress'); const d = b.querySelector('.done'); return { w: d.getBoundingClientRect().width / b.getBoundingClientRect().width, c: getComputedStyle(d).backgroundColor, t: getComputedStyle(b).backgroundColor } })()`,
    )
    expect(seg.w).toBeGreaterThan(0.3)
    expect(seg.c).not.toBe(seg.t)
    // Every item row prints its state word, so state is not colour alone.
    const chips = await page.evaluate<string[]>(
      `Array.from(document.querySelectorAll('.ck-item .chip[class*="st-"]'), (e) => e.textContent.replace(/^\\S+\\s/, ''))`,
    )
    expect(chips).toEqual([
      'done',
      'doing',
      'todo',
      'skip',
      'done',
      'blocked',
      'todo',
      'done',
      'done',
      'doing',
    ])
    // Clicking an item selects it.
    await page.click('.ck-item[data-node="a-shell"]')
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('.ck-item[data-node="a-shell"]').classList.contains('on')`,
      ),
    ).toBe(true)
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      const shot = await open(TAG === 'before' ? 'before' : 'release-progress', theme)
      await shot.screenshot({
        path: join(SHOTS, `checklist--${theme}--${TAG}.png`),
        fullPage: true,
      })
      await shot.close()
    }
    await page.close()
  })
}

test('a page without a checklist carries none of its styles', async () => {
  test.setTimeout(20_000)
  const sheet = `Array.from(document.styleSheets).some((s) => Array.from(s.cssRules).some((r) => /q-progress/.test(r.cssText)))`
  const page = await open('plain', 'light')
  expect(await page.evaluate<boolean>(sheet)).toBe(false)
  await page.close()
  const full = await open('release-progress', 'light')
  expect(await full.evaluate<boolean>(sheet)).toBe(true)
  await full.close()
})
