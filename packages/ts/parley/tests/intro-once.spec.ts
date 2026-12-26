/**
 * The how-to card, closed once, stays closed in this browser: a new document from the same server
 * does not show it again (#84). "Show the how-to card" in Settings brings it back for new
 * documents.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'

import { cspSafe } from './csp-wait.ts'
import { pressIn, showTab } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  on(event: 'pageerror', fn: (e: Error) => void): void
}
interface Context {
  newPage(): Promise<Page>
  close(): Promise<void>
}
interface Browser {
  newContext(opts: { viewport: { width: number; height: number } }): Promise<Context>
  close(): Promise<void>
}

const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const ONE = 'orders-design-review'
const TWO = 'checkout-perf-review'
const THREE = 'model-routing'
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`
const shown = `(() => { const e = document.querySelector('#intro'); return !!e && e.getClientRects().length > 0; })()`

let browser: Browser | undefined
let base: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-intro-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(join(EXAMPLES, 'sql', `${ONE}.json`), join(dir, `${ONE}.json`))
  copyFileSync(join(EXAMPLES, 'numbers', `${TWO}.json`), join(dir, `${TWO}.json`))
  copyFileSync(join(EXAMPLES, 'routing', `${THREE}.json`), join(dir, `${THREE}.json`))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

async function open(context: Context, doc: string, errors: string[]) {
  const page = cspSafe(await context.newPage())
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(READY, undefined, WAIT)
  await showTab(page, 'threads')
  return page
}

test('a card closed on one document stays closed on the next, until Settings turns it on', async () => {
  test.setTimeout(90_000)
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const errors: string[] = []
  const one = await open(context, ONE, errors)
  expect(await one.evaluate<boolean>(shown)).toBe(true)
  await one.click('#intro-close')
  expect(await one.evaluate<boolean>(shown)).toBe(false)
  expect(await one.evaluate<string>(`typeof localStorage.getItem('parley:intro-closed')`)).toBe(
    'string',
  )

  // Another document, never opened before: no card.
  const two = await open(context, TWO, errors)
  expect(await two.evaluate<boolean>(shown)).toBe(false)
  await pressIn(two, '#settings-btn')
  expect(await two.evaluate<boolean>(`document.querySelector('#intro-on').checked`)).toBe(false)

  // Turned on there, it shows, and this browser forgets the close.
  await two.click('#intro-on')
  await two.keyboard.press('Escape')
  await showTab(two, 'threads')
  expect(await two.evaluate<boolean>(shown)).toBe(true)
  expect(await two.evaluate<string | null>(`localStorage.getItem('parley:intro-closed')`)).toBe(
    null,
  )
  // A document opened after that shows the card again.
  const three = await open(context, THREE, errors)
  expect(await three.evaluate<boolean>(shown)).toBe(true)
  expect(errors).toEqual([])
  await context.close()
})
