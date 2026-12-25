/**
 * The index in a real browser: each card says who the document waits on and how many
 * agent replies are new, block kinds are gone, the rail filters by that state, the theme picked in
 * Settings applies under the index's CSP, and a card changes after an agent reply or a reviewer's
 * reply on the page. The index updates on reload, not live.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { writeFixture } from './index-fixture.ts'
import { openThread } from './panes.ts'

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
  dir = mkdtempSync(join(tmpdir(), 'parley-index-'))
  writeFixture(dir)
  server = startServer({ dir, port: 0 })
  port = await server.ready
})
test.afterEach(async () => {
  await server.close()
  rmSync(dir, { recursive: true, force: true })
})

const index = async (page: Page, path = '/') => {
  await page.goto(`http://127.0.0.1:${port}${path}`)
}
/** Each card as [document id, status, new replies text]. */
const cards = (page: Page) =>
  page.$$eval('.card', (els) =>
    els.map((e) => [
      decodeURIComponent(e.getAttribute('href')!.slice(3)),
      e.querySelector('.chip')!.textContent,
      e.querySelector('.new')?.textContent ?? '',
    ]),
  )
const card = async (page: Page, id: string) => (await cards(page)).find(([d]) => d === id)

test('cards say who each document waits on, with new replies, most pressing first', async () => {
  const page = await browser.newPage()
  await index(page)
  expect(await cards(page)).toEqual([
    ['orders-design-review', 'Waiting for you', '2 new replies'],
    ['model-routing', 'Waiting for you', ''],
    ['orders-query-explained', 'Waiting for you', ''],
    ['orders-query', 'Waiting for the agent', ''],
    ['orders-change', 'Waiting for the agent', ''],
    ['orders-schema', 'Finished', ''],
  ])
  expect(await page.locator('.kind').count()).toBe(0)
  expect(await page.locator('.card[href="/d/orders-design-review"] .detail').textContent()).toBe(
    '1 of 5 answered · no agent listening',
  )
  expect(await page.locator('.card[href="/d/orders-change"] .detail').textContent()).toBe(
    '1 send with no reply',
  )
  await page.close()
})

test('the rail counts and filters by state', async () => {
  const page = await browser.newPage()
  await index(page)
  expect(await page.$$eval('.rail a', (as) => as.map((a) => a.textContent))).toEqual([
    'Waiting for you3',
    'Waiting for the agent2',
    'Finished1',
    'All documents6',
  ])
  expect(await page.locator('.rail a[aria-current]').textContent()).toBe('All documents6')
  await page.click('.rail a:has-text("Waiting for the agent")')
  await page.waitForURL(/\?show=agent$/)
  expect((await cards(page)).map(([id]) => id)).toEqual(['orders-query', 'orders-change'])
  expect(await page.locator('h1').textContent()).toBe('Waiting for the agent')
  expect(await page.locator('.rail a[aria-current]').textContent()).toBe('Waiting for the agent2')
  await index(page, '/?show=finished')
  expect((await cards(page)).map(([id]) => id)).toEqual(['orders-schema'])
  await page.close()
})

test('a filter with nothing in it says so', async () => {
  const page = await browser.newPage()
  rmSync(join(dir, 'orders-schema.answers.json'))
  await index(page, '/?show=finished')
  expect(await page.locator('.empty').textContent()).toBe('Nothing is finished.')
  await page.close()
})

test('the theme picked in Settings applies on the index', async () => {
  const page = await browser.newPage({ colorScheme: 'light' })
  const blocked: string[] = []
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) blocked.push(m.text())
  })
  await index(page)
  const theme = () =>
    page.evaluate<string | null>(`document.documentElement.getAttribute('data-theme')`)
  expect(await theme()).toBeNull()
  await page.evaluate(`localStorage.setItem('parley:theme', 'dark')`)
  await page.reload()
  expect(await theme()).toBe('dark')
  const bg = await page.evaluate<string>(`getComputedStyle(document.body).backgroundColor`)
  expect(bg).toBe('rgb(28, 28, 30)')
  expect(blocked).toEqual([])
  await page.close()
})

test('an agent reply turns a card to waiting for you, with a new reply', async () => {
  const page = await browser.newPage()
  await index(page)
  expect(await card(page, 'orders-change')).toEqual(['orders-change', 'Waiting for the agent', ''])
  const io = { stdout: () => {}, stderr: () => {} }
  const code = await answersMain(
    ['orders-change', dir, '--reply', 'c1', '--text', 'Old rows get pending.'],
    { io, cwd: dir, env: { PARLEY_HINTS: '0' } } as never,
  )
  expect(code).toBe(0)
  await page.reload()
  expect(await card(page, 'orders-change')).toEqual([
    'orders-change',
    'Waiting for you',
    '1 new reply',
  ])
  await page.close()
})

test("the reviewer's reply on the page clears the new replies and waits on the agent", async () => {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${port}/d/orders-design-review`)
  await expect(page.locator('#persist')).toHaveText('saved to server')
  await openThread(page, 'c1')
  await page.fill('[data-reply-comment="c1"] textarea', 'Thanks, and on the primary?')
  await page.press('[data-reply-comment="c1"] textarea', 'Enter')
  await expect(page.locator('[data-comment="c1"] .pending-text')).toHaveText('Waiting for a reply')
  await expect
    .poll(() => readFileSync(join(dir, 'orders-design-review.answers.json'), 'utf8'))
    .toContain('on the primary?')
  await index(page)
  expect(await card(page, 'orders-design-review')).toEqual([
    'orders-design-review',
    'Waiting for the agent',
    '',
  ])
  await page.close()
})

test('a card and its page count the same new replies', async () => {
  const page = await browser.newPage()
  await index(page)
  expect((await card(page, 'orders-design-review'))?.[2]).toBe('2 new replies')
  await page.click('.card[href="/d/orders-design-review"]')
  await expect(page.locator('#unread')).toHaveText('2 new replies')
  await page.close()
})

test('wide windows lay cards in columns; at 400 px every filter chip is in view', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await index(page)
  const lefts = await page.$$eval('.card', (els) => els.map((e) => e.getBoundingClientRect().left))
  expect(new Set(lefts).size).toBeGreaterThan(1)
  await page.setViewportSize({ width: 400, height: 900 })
  const rights = await page.$$eval('.rail a', (as) =>
    as.map((a) => a.getBoundingClientRect().right),
  )
  expect(rights).toHaveLength(4)
  for (const r of rights) expect(r).toBeLessThanOrEqual(400)
  expect(await page.evaluate<number>(`document.documentElement.scrollWidth`)).toBeLessThanOrEqual(
    400,
  )
  await page.close()
})
