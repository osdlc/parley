/**
 * The server page in a real browser, under its CSP: it shows each number, writes them again from
 * `/server.json` every few seconds with no violation, counts a page that opens, says when the
 * server is gone, and takes the theme picked in Settings. It fits a phone, light and dark, with
 * nothing axe calls serious. The index links to it.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'

const DOC = 'orders-design-review'
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const VIOLATIONS = `window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI))`

let browser: Browser
let server: Server
let dir: string
let port: number

test.beforeAll(async () => {
  browser = await chromium.launch()
  dir = mkdtempSync(join(tmpdir(), 'parley-server-page-'))
  copyFileSync(join(import.meta.dirname, `../examples/sql/${DOC}.json`), join(dir, `${DOC}.json`))
  server = startServer({ dir, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await server.close()
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
})

/** A new page on `/server` of `at`, recording errors and CSP violations. */
async function open(at = port): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(VIOLATIONS)
  await page.goto(`http://127.0.0.1:${at}/server`)
  return { page, errors }
}
const value = (page: Page, key: string) => page.locator(`[data-k="${key}"]`)

test('it shows each number in its group, and writes them again with no violation', async () => {
  test.setTimeout(30_000)
  const { page, errors } = await open()
  await expect(page).toHaveTitle('Server · parley')
  await expect(page.locator('.load h2')).toHaveText(['Process', 'Machine', 'Event loop', 'parley'])
  for (const key of ['process.rss', 'process.heapUsed', 'machine.total', 'machine.free'])
    await expect(value(page, key)).toHaveText(/^\d+(\.\d)? (B|KB|MB|GB|TB)$/)
  await expect(value(page, 'process.cpu')).toHaveText(/^\d+\.\d%$/)
  await expect(value(page, 'machine.load')).toHaveText(/^\d+\.\d\d · \d+\.\d\d · \d+\.\d\d$/)
  await expect(value(page, 'parley.documents')).toHaveText('1')
  await expect(value(page, 'process.runtime')).toHaveText(/^node \d+\./)
  // The uptime moves on as the page fetches the numbers again.
  const first = await value(page, 'process.uptime').textContent()
  await expect(page.locator('#load-note')).toHaveText(/^Updated /, { timeout: 10_000 })
  await expect(value(page, 'process.uptime')).not.toHaveText(first!, { timeout: 10_000 })
  await expect(value(page, 'loop.p50')).toHaveText(/^\d+\.\d\d ms$/)
  expect(await page.evaluate('window.__violations')).toEqual([])
  expect(errors).toEqual([])
  await page.close()
})

test('a review page that opens is counted, and no longer once it closes', async () => {
  test.setTimeout(30_000)
  const { page, errors } = await open()
  await expect(value(page, 'parley.pages')).toHaveText('0')
  const review = await browser.newPage()
  await review.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await expect(value(page, 'parley.pages')).toHaveText('1', { timeout: 10_000 })
  await review.close()
  await expect(value(page, 'parley.pages')).toHaveText('0', { timeout: 10_000 })
  expect(errors).toEqual([])
  await page.close()
})

test('the page says when the server is gone', async () => {
  test.setTimeout(30_000)
  const own = startServer({ dir, port: 0 })
  const { page } = await open(await own.ready)
  await own.close()
  await expect(page.locator('#load-note')).toHaveText("Can't reach the server. Trying again.", {
    timeout: 10_000,
  })
  await page.close()
})

test('the theme picked in Settings applies, and the index links to the page', async () => {
  const { page, errors } = await open()
  await page.click('#corner-btn')
  await page.click('#corner-more [data-theme-choice="dark"]')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.click('text=Server load')
  await expect(page).toHaveURL(`http://127.0.0.1:${port}/server`)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate('window.__violations')).toEqual([])
  expect(errors).toEqual([])
  await page.close()
})

for (const scheme of ['light', 'dark'] as const)
  test(`at 1280 and 390 px it fits, and axe finds no serious issue, ${scheme}`, async () => {
    const page = await browser.newPage({ colorScheme: scheme })
    await page.goto(`http://127.0.0.1:${port}/server`)
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await page.evaluate(`document.documentElement.scrollWidth`)).toBe(width)
      // eval, not a script tag: the policy allows the page's own scripts alone.
      const issues = await page.evaluate<string[]>(
        `(async () => { ${AXE}; return (await axe.run()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ': ' + v.nodes.map((n) => n.target).join(', ')) })()`,
      )
      expect(issues).toEqual([])
    }
    await page.close()
  })
