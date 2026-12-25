/**
 * Line numbers link to their real source in the browser: a `code` listing's numbers open the line
 * at `repo.commit`, a `diff`'s open the line in its pull request. Each block is one tab stop and
 * the arrow keys move along its numbers. Selecting or copying the code leaves the numbers out.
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
  focus(selector: string): Promise<void>
  click(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  mouse: {
    move(x: number, y: number, opts?: { steps?: number }): Promise<void>
    down(): Promise<void>
    up(): Promise<void>
  }
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const example = (name: string) =>
  readFileSync(join(import.meta.dirname, `../examples/code/${name}.json`), 'utf8')
const GH = 'https://github.com/acme/shop'
const SHA = '9f3c2a1d4e5b6c7d8e9f0a1b2c3d4e5f67890abc'
/** sha256 of `src/orders/ship.ts`, GitHub's id for that file's diff. */
const SHIP = '6911a138cfd72a40404f1174b823c7a8b3f1eeb5b865698bf21168d9434fa595'
/** sha256 of `src/orders/notify.ts`, a file the diff adds. */
const NOTIFY = '644a6b48835c07c62fdb595052322324a01bd18a5c0b3886636e3fc598ab02f6'

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-lines-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'order-api.json'), example('order-api'))
  writeFileSync(join(dir, 'review-diff.json'), example('review-diff'))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

async function open(doc: string): Promise<Page> {
  const page = cspSafe(await browser!.newPage())
  // Copy writes here, so the test reads what it copied without a clipboard permission.
  await page.addInitScript(
    `Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } } })`,
  )
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  return page
}

const attr = (page: Page, sel: string, name: string) =>
  page.evaluate<string | null>(
    `document.querySelector(${JSON.stringify(sel)})?.getAttribute(${JSON.stringify(name)}) ?? null`,
  )
const focused = (page: Page) =>
  page.evaluate<string>(`document.activeElement.getAttribute('href') ?? ''`)

test('a listing numbers its lines from its source, each a link to the line', async () => {
  test.setTimeout(30_000)
  const page = await open('order-api')
  const links = await page.evaluate<{ text: string; href: string; tab: string }[]>(
    `Array.from(document.querySelectorAll('#code-sig a.ln'), (a) => ({ text: a.textContent, href: a.getAttribute('href'), tab: a.getAttribute('tabindex') }))`,
  )
  expect(links.map((l) => l.text)).toEqual(['13', '14', '15', '16'])
  expect(links[0]!.href).toBe(`${GH}/blob/${SHA}/src/orders.ts#L13`)
  expect(links.map((l) => l.tab)).toEqual(['0', '-1', '-1', '-1'])
  expect(await attr(page, '#code-sig a.ln', 'target')).toBe('_blank')
  // One tab stop; the arrows move along the numbers and the tab stop moves with them.
  await page.focus('#code-sig a.ln')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  expect(await focused(page)).toBe(`${GH}/blob/${SHA}/src/orders.ts#L15`)
  await page.keyboard.press('ArrowUp')
  expect(await focused(page)).toBe(`${GH}/blob/${SHA}/src/orders.ts#L14`)
  expect(
    await page.evaluate<number>(`document.querySelectorAll('#code-sig a.ln[tabindex="0"]').length`),
  ).toBe(1)
  await page.close()
})

test('selecting and copying the code leaves the line numbers out', async () => {
  test.setTimeout(30_000)
  const page = await open('order-api')
  const want =
    'export function createOrder(\n  cart: Cart,\n  opts?: { dryRun?: boolean },\n): Order'
  // A mouse drag from the first character of the code to the end of the last line.
  const box = await page.evaluate<{ x0: number; y0: number; x1: number; y1: number }>(`(() => {
    const pre = document.querySelector('#code-sig'); pre.scrollIntoView({ block: 'center' });
    const first = pre.querySelector('a.ln').nextSibling; const r0 = document.createRange(); r0.setStart(first, 0); r0.setEnd(first, 1);
    const a = r0.getBoundingClientRect(); const b = pre.getBoundingClientRect();
    return { x0: a.left + 1, y0: a.top + a.height / 2, x1: b.right - 4, y1: b.bottom - 14 };
  })()`)
  await page.mouse.move(box.x0, box.y0)
  await page.mouse.down()
  await page.mouse.move(box.x1, box.y1, { steps: 8 })
  await page.mouse.up()
  const picked = await page.evaluate<string>(`getSelection().toString()`)
  expect(picked).toContain('export function createOrder(')
  expect(picked).toContain('): Order')
  expect(picked).not.toMatch(/\b1[3-6]\b/)
  await page.click('#block-sig [data-copy]')
  expect(await page.evaluate<string>(`window.__copied`)).toBe(want)
  await page.close()
})

test("a diff's numbers open their line in the pull request, one tab stop per diff", async () => {
  test.setTimeout(30_000)
  const page = await open('review-diff')
  const rows = await page.evaluate<{ old: string | null; neu: string | null }>(`(() => {
    const row = Array.from(document.querySelectorAll('.dtable tr.del'))[0];
    const add = Array.from(document.querySelectorAll('.dtable tr.add'))[0];
    return { old: row.querySelector('td.dn a')?.getAttribute('href'), neu: add.querySelectorAll('td.dn')[1].querySelector('a')?.getAttribute('href') };
  })()`)
  expect(rows.old).toBe(`${GH}/pull/42/files#diff-${SHIP}L4`)
  expect(rows.neu).toBe(`${GH}/pull/42/files#diff-${SHIP}R2`)
  expect(
    await page.evaluate<number>(`document.querySelectorAll('.udiff a.ln[tabindex="0"]').length`),
  ).toBe(1)
  // Down from an old-side number stays in the old column.
  await page.focus('.udiff a.ln[tabindex="0"]')
  const start = await focused(page)
  await page.keyboard.press('ArrowDown')
  const next = await focused(page)
  expect(next).not.toBe(start)
  expect(next).toMatch(/L\d+$/)
  await page.close()
})

test('left and right move between the old and new columns, so every new-side number is reachable', async () => {
  test.setTimeout(30_000)
  const page = await open('review-diff')
  await page.focus('.udiff a.ln[tabindex="0"]')
  expect(await focused(page)).toBe(`${GH}/pull/42/files#diff-${SHIP}L1`)
  // Right goes to the new side of the same row; left to the nearest old-side number.
  await page.keyboard.press('ArrowRight')
  expect(await focused(page)).toBe(`${GH}/pull/42/files#diff-${SHIP}R1`)
  await page.keyboard.press('ArrowDown')
  expect(await focused(page)).toBe(`${GH}/pull/42/files#diff-${SHIP}R2`)
  await page.keyboard.press('ArrowLeft')
  expect(await focused(page)).toBe(`${GH}/pull/42/files#diff-${SHIP}L2`)
  await page.keyboard.press('ArrowLeft')
  expect(await focused(page)).toBe(`${GH}/pull/42/files#diff-${SHIP}L2`)
  // Down the new column reaches the added file, which has new-side numbers only.
  await page.keyboard.press('ArrowRight')
  let at = ''
  for (let i = 0; i < 80 && !at.includes(NOTIFY); i++) {
    await page.keyboard.press('ArrowDown')
    at = await focused(page)
  }
  expect(at).toBe(`${GH}/pull/42/files#diff-${NOTIFY}R1`)
  // The focused number names where it goes.
  expect(await page.evaluate<string>(`document.activeElement.getAttribute('aria-label')`)).toBe(
    'Line 1 on GitHub, new tab',
  )
  await page.close()
})
