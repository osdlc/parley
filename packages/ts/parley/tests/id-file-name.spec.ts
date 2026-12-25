/**
 * A served document whose `id` differs from its file name (d.json holding id "orders-schema"):
 * `check` rejects it, but `parley serve` still shows it. The file name is the key the server uses
 * for its URL, answers file and events, so the page opens once at /d/d without reloading itself,
 * saves to d.answers.json and takes a rewrite in place. /d/orders-schema redirects to /d/d.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn } from './panes.ts'

let browser: Browser
let server: Server
let dir: string
let port: number

test.beforeAll(async () => {
  browser = await chromium.launch()
})
test.afterAll(async () => {
  await browser.close()
})
test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'parley-id-name-'))
  copyFileSync(new URL('../examples/sql/orders-schema.json', import.meta.url), join(dir, 'd.json'))
  server = startServer({ dir, port: 0 })
  port = await server.ready
})
test.afterEach(async () => {
  await server.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Opens `path` and counts the main frame's navigations over the next 2 s. */
async function openAndCount(page: Page, path: string): Promise<number> {
  let navigations = 0
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) navigations++
  })
  await page.goto(`http://127.0.0.1:${port}${path}`)
  await sleep(2000)
  return navigations
}

test('a document whose id is not its file name opens once and does not reload', async () => {
  const page = cspSafe(await browser.newPage())
  expect(await openAndCount(page, '/d/d')).toBe(1)
  expect(page.url()).toBe(`http://127.0.0.1:${port}/d/d`)
  await page.close()
})

test('its page saves to the answers file named after the file', async () => {
  test.setTimeout(30_000)
  const page = cspSafe(await browser.newPage())
  await page.goto(`http://127.0.0.1:${port}/d/d`)
  await page.waitForFunction(`document.querySelector('#persist').textContent === 'saved to server'`)
  await pressIn(page, '#finish')
  await page.fill('#finish-summary', 'Keyed by the file name.')
  await page.click('#finish-changes')
  await expect
    .poll(() => {
      try {
        return JSON.parse(readFileSync(join(dir, 'd.answers.json'), 'utf8')).summary
      } catch {
        return undefined
      }
    })
    .toBe('Keyed by the file name.')
  await page.close()
})

test('a rewrite of the file updates its open page in place', async () => {
  test.setTimeout(30_000)
  const page = cspSafe(await browser.newPage())
  await page.goto(`http://127.0.0.1:${port}/d/d`)
  await page.waitForFunction(`document.querySelector('#persist').textContent === 'saved to server'`)
  await page.evaluate(`window.marker = 'kept'`)
  const doc = JSON.parse(readFileSync(join(dir, 'd.json'), 'utf8'))
  writeFileSync(join(dir, 'd.json'), JSON.stringify({ ...doc, title: 'A rewritten title' }))
  await page.waitForFunction(`document.body.textContent.includes('A rewritten title')`)
  expect(await page.evaluate<string>(`window.marker`)).toBe('kept')
  await page.close()
})

test('the URL by id redirects to the file name, and the index links the file name', async () => {
  const page = cspSafe(await browser.newPage())
  expect(await openAndCount(page, '/d/orders-schema')).toBe(1)
  expect(page.url()).toBe(`http://127.0.0.1:${port}/d/d`)
  await page.goto(`http://127.0.0.1:${port}/`)
  expect(await page.$$eval('.card', (els) => els.map((e) => e.getAttribute('href')))).toEqual([
    '/d/d',
  ])
  await page.close()
})
