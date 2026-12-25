/**
 * The source excerpt in a real browser: a step whose `source` names lines of a repo file shows
 * them under the step, collapsed, with a toggle; the lines are the ones at the pinned commit, not
 * the working tree; and with no repo behind the page only the links show. With PARLEY_SHOTS=<folder>
 * it also writes screenshots, light and dark; PARLEY_SHOTS_TAG=before serves the same document
 * from a folder that is not a git checkout, which is what a page without excerpts looks like.
 * Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  click(selector: string): Promise<void>
  emulateMedia(opts: { colorScheme: 'light' | 'dark' }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

const FILE = [
  '/** Make an order from a cart. */',
  'export function createOrder(cart: Cart): Order {',
  '  const lines = cart.items.map(price)',
  '  // the total is in cents',
  '  return { lines, total: sum(lines) }',
  '}',
  '',
  'export const VERSION = 2',
].join('\n')
const ANCHOR = 'export function createOrder(cart: Cart): Order {'

function doc(commit: string): ParleyDoc {
  return {
    id: 'api',
    title: 'Order API',
    created: '2026-10-21',
    repo: { remote: 'https://github.com/o/r', commit },
    blocks: [
      {
        type: 'annotated-text',
        id: 'order',
        title: 'createOrder',
        language: 'ts',
        text: `${ANCHOR}\n  return order\n}`,
        steps: [
          {
            id: 'sig',
            title: 'The signature',
            anchor: { type: 'TextQuoteSelector', exact: ANCHOR },
            summary: 'Takes a cart, returns an order.',
            detail: 'The only public entry point.',
            source: {
              uri: 'src/order.ts',
              range: { start: { line: 0, character: 0 }, end: { line: 6, character: 0 } },
            },
          },
        ],
      },
    ],
  } as unknown as ParleyDoc
}

test.describe('source excerpt', () => {
  let base: string
  let plain: string
  let server: Server
  let plainServer: Server
  let browser: Browser

  test.beforeAll(async () => {
    browser = (await chromium.launch()) as unknown as Browser
    base = mkdtempSync(join(tmpdir(), 'parley-excerpt-'))
    const git = (...a: string[]) => execFileSync('git', ['-C', base, ...a], { encoding: 'utf8' })
    git('init', '-q')
    mkdirSync(join(base, 'src'))
    mkdirSync(join(base, 'docs'))
    writeFileSync(join(base, 'src/order.ts'), FILE)
    git('add', 'src')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x')
    const commit = git('rev-parse', 'HEAD').trim()
    // The working tree moves on; the page must still show the pinned lines.
    writeFileSync(join(base, 'src/order.ts'), 'edited after the commit\n')
    writeFileSync(join(base, 'docs/api.json'), JSON.stringify(doc(commit)))
    server = startServer({ dir: join(base, 'docs'), port: 0 })
    await server.ready
    // The same document in a folder that is not a git checkout: nothing to read.
    plain = mkdtempSync(join(tmpdir(), 'parley-excerpt-plain-'))
    writeFileSync(join(plain, 'api.json'), JSON.stringify(doc(commit)))
    plainServer = startServer({ dir: plain, port: 0, root: plain })
    await plainServer.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    await plainServer?.close()
    rmSync(base, { recursive: true, force: true })
    rmSync(plain, { recursive: true, force: true })
  })

  async function open(s: Server): Promise<Page> {
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(`http://127.0.0.1:${await s.ready}/d/api`)
    await page.waitForFunction(`document.querySelector('.badge')`)
    await page.click('.badge')
    await page.waitForFunction(`document.querySelector('.src-view')`)
    return page
  }

  test('the lines show collapsed, expand on click and are the pinned ones', async () => {
    const page = await open(server)
    const closed = await page.evaluate<{
      open: boolean
      summary: string
      visible: boolean
    }>(`(() => {
      const d = document.querySelector('.excerpt')
      return { open: d.open, summary: d.querySelector('summary').textContent, visible: d.querySelector('pre').checkVisibility({ contentVisibilityAuto: true }) }
    })()`)
    expect(closed).toEqual({ open: false, summary: 'Lines 1-6 (6 lines)', visible: false })
    await page.click('.excerpt > summary')
    const shown = await page.evaluate<{
      open: boolean
      text: string
      first: string
      kw: number
    }>(`(() => {
      const d = document.querySelector('.excerpt')
      const pre = d.querySelector('pre')
      return {
        open: d.open,
        text: [...pre.querySelectorAll('.ex-tx')].map((e) => e.textContent).join('\\n'),
        first: pre.querySelector('.ex-ln').textContent,
        kw: pre.querySelectorAll('.tk-kw').length,
      }
    })()`)
    expect(shown.open).toBe(true)
    expect(shown.text).toBe(FILE.split('\n').slice(0, 6).join('\n'))
    expect(shown.first).toBe('1')
    expect(shown.kw).toBeGreaterThan(0)
    // The links are still there beside it.
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('#left .src-view, #left .src-gh').length`,
      ),
    ).toBe(2)
    await page.click('.excerpt > summary')
    expect(await page.evaluate<boolean>(`document.querySelector('.excerpt').open`)).toBe(false)
  })

  test('with no git checkout behind the page there is no excerpt, only the links', async () => {
    const page = await open(plainServer)
    expect(await page.evaluate<number>(`document.querySelectorAll('.excerpt').length`)).toBe(0)
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('#left .src-view, #left .src-gh').length`,
      ),
    ).toBe(2)
  })

  test('screenshots', async () => {
    test.skip(!SHOTS)
    test.setTimeout(120_000)
    mkdirSync(SHOTS!, { recursive: true })
    for (const scheme of ['light', 'dark'] as const) {
      const page = await open(TAG === 'before' ? plainServer : server)
      await page.emulateMedia({ colorScheme: scheme })
      if (TAG !== 'before') await page.click('.excerpt > summary')
      await page.screenshot({ path: join(SHOTS!, `${TAG}-${scheme}.png`) })
    }
  })
})
