/**
 * A page with trees lists every node under its parent, in light and dark with no policy violation;
 * a folder folds with its arrow and with the keyboard, with no script; clicking a node selects it.
 * A page without a tree carries none of the tree styles. With PARLEY_SHOTS=<folder> it also saves
 * shots; PARLEY_SHOTS_TAG names them (default `after`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { Block } from '../src/blocks/types.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { cspSafe } from './csp-wait.ts'
import { SETTLED, showConversation } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  click(sel: string): Promise<void>
  focus(sel: string): Promise<void>
  fill(sel: string, text: string): Promise<void>
  press(sel: string, key: string): Promise<void>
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
  readFileSync(join(import.meta.dirname, '../examples/code/files-changed.json'), 'utf8'),
)
const PLAIN = {
  id: 'plain',
  title: 'No tree',
  created: '2026-10-21',
  blocks: [{ type: 'prose', id: 'a', text: 'Just paragraphs.' }],
}

/** What the old blocks could show: each tree as its markdown list inside prose. */
const BEFORE = {
  ...FULL,
  id: 'before-tree',
  blocks: FULL.blocks.map((b: Block) =>
    b.type === 'tree'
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
  base = mkdtempSync(join(tmpdir(), 'parley-tree-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'files-changed.json'), JSON.stringify(FULL))
  writeFileSync(join(dir, 'before-tree.json'), JSON.stringify(BEFORE))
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
  // The whole width is the reading's: a first visit opens the conversation beside it.
  await showConversation(page, false)
  await page.waitForFunction(SETTLED)
  return page
}

const texts = (page: Page, sel: string) =>
  page.evaluate<string[]>(
    `Array.from(document.querySelectorAll(${JSON.stringify(sel)})).map((e) => e.textContent.trim())`,
  )

for (const theme of ['light', 'dark'] as const) {
  test(`trees render in ${theme}`, async () => {
    test.setTimeout(30_000)
    const page = await open('files-changed', theme)
    // Nodes list under their parents, in the order written.
    expect(
      await page.evaluate<string[]>(
        `Array.from(document.querySelectorAll('[data-block="files"] [data-node]')).map((e) => e.dataset.node)`,
      ),
    ).toEqual(['f-src', 'f-blocks', 'f-tree', 'f-table', 'f-old', 'f-tests', 'f-spec', 'f-unit'])
    // A state shows its glyph and word; the colour comes from the theme.
    expect(await texts(page, '#left [data-node="f-tree"] .chip.tone-ok')).toEqual(['✓ added'])
    const bg = await page.evaluate<string>(
      `getComputedStyle(document.querySelector('#left [data-node="f-old"] .chip.tone-bad')).backgroundColor`,
    )
    expect(bg).not.toBe('rgba(0, 0, 0, 0)')
    // Columns line up: a cell starts at the same x in a deep row and a root row.
    const xs = await page.evaluate<number[]>(
      `['f-unit', 'f-tests'].map((id) => document.querySelector('#left [data-node="' + id + '"] .tr-c').getBoundingClientRect().x)`,
    )
    expect(xs[0]).toBe(xs[1])
    // The second tree starts with its children closed below the first level, and draws bars.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#left [data-node="b-blocks"]').closest('li').querySelector(':scope > details').open`,
      ),
    ).toBe(false)
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('[data-block="bundle"] .dt-bar').length`,
      ),
    ).toBeGreaterThan(0)
    // Clicking a node selects it.
    await page.click('#left [data-node="f-table"]')
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#left [data-node="f-table"]').classList.contains('on')`,
      ),
    ).toBe(true)
    expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      // Show a folded folder, selected, with its detail open.
      await page.click('#left [data-node="b-blocks"]')
      const shot = TAG === 'before' ? await open('before-tree', theme) : page
      await shot.screenshot({
        path: join(SHOTS, `tree-files--${theme}--${TAG}.png`),
        fullPage: true,
      })
    }
    await page.close()
  })
}

const fold = (id: string) =>
  `document.querySelector('#left [data-node="${id}"]').closest('li').querySelector(':scope > details')`

test('a folder folds with its arrow and the keyboard, with no script', async () => {
  test.setTimeout(30_000)
  const page = await open('files-changed', 'light')
  const state = (id: string) => page.evaluate<boolean>(`${fold(id)}.open`)
  const arrow = (id: string) => `#left li:has(> [data-node="${id}"]) > details > summary`
  expect(await state('f-blocks')).toBe(true)
  await page.focus(arrow('f-blocks'))
  await page.press(arrow('f-blocks'), 'Enter')
  expect(await state('f-blocks')).toBe(false)
  expect(
    await page.evaluate<boolean>(
      `document.querySelector('#left [data-node="f-tree"]').checkVisibility()`,
    ),
  ).toBe(false)
  await page.press(arrow('f-blocks'), 'Space')
  expect(await state('f-blocks')).toBe(true)
  await page.close()
})

test('selecting and commenting on a folder never folds it; its detail shows while it is folded', async () => {
  test.setTimeout(30_000)
  const page = await open('files-changed', 'light')
  const row = '#left [data-node="b-blocks"]'
  // b-blocks starts folded (open: 1) and has a detail.
  expect(await page.evaluate<boolean>(`${fold('b-blocks')}.open`)).toBe(false)
  await page.click(row)
  expect(await page.evaluate<boolean>(`${fold('b-blocks')}.open`)).toBe(false)
  expect(
    await page.evaluate<boolean>(`document.querySelector('${row}').classList.contains('on')`),
  ).toBe(true)
  const more = await page.evaluate<boolean>(
    `(() => { const d = document.querySelector('${row}').closest('li').querySelector('.more'); return d.open && d.checkVisibility() })()`,
  )
  expect(more).toBe(true)
  // Selected again, a click still leaves it as it was; the keyboard opens a comment on it.
  await page.click(row)
  expect(await page.evaluate<boolean>(`${fold('b-blocks')}.open`)).toBe(false)
  await page.press(row, 'c')
  expect(await page.evaluate<string>(`document.querySelector('#composer-on').textContent`)).toBe(
    'blocks',
  )
  await page.fill('#composer textarea', 'Why is this half the bundle?')
  await page.click('#composer button.primary')
  await page.waitForFunction(
    `Array.from(document.querySelectorAll('.thread')).some((t) => t.textContent.includes('half the bundle'))`,
  )
  expect(await page.evaluate<string[]>('window.__violations')).toEqual([])
  await page.close()
})

test('a long cell wraps inside its column and overlaps nothing', async () => {
  test.setTimeout(30_000)
  const page = await open('files-changed', 'light')
  const boxes = await page.evaluate<number[][]>(
    `Array.from(document.querySelectorAll('#left [data-node="f-old"] .tr-c')).map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.right, c.scrollWidth, c.clientWidth] })`,
  )
  expect(boxes.length).toBe(3)
  for (const [i, box] of boxes.entries()) {
    expect(box[2]).toBeLessThanOrEqual(box[3]! + 1)
    if (i) expect(boxes[i - 1]![1]).toBeLessThanOrEqual(box[0]!)
  }
  await page.close()
})

test('a node inside a closed folder opens it when selected from elsewhere', async () => {
  test.setTimeout(30_000)
  const page = await open('files-changed', 'light')
  expect(await page.evaluate<boolean>(`${fold('b-blocks')}.open`)).toBe(false)
  await page.goto(`http://127.0.0.1:${port}/d/files-changed#b-table`)
  await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  await page.evaluate(`document.querySelector('[data-block="bundle"]').scrollIntoView()`)
  await page.evaluate(`document.querySelector('#nav [data-node="b-table"]')?.click()`)
  await page.waitForFunction(`${fold('b-blocks')}.open`)
  await page.close()
})

test('a page without a tree carries none of its styles', async () => {
  test.setTimeout(20_000)
  const sheet = `Array.from(document.styleSheets).some((s) => Array.from(s.cssRules).some((r) => /\\.tr-row/.test(r.cssText)))`
  const page = await open('plain', 'light')
  expect(await page.evaluate<boolean>(sheet)).toBe(false)
  await page.close()
  const full = await open('files-changed', 'light')
  expect(await full.evaluate<boolean>(sheet)).toBe(true)
  await full.close()
})
