/**
 * The index in a real browser: each card says who the document waits on and how many
 * agent replies are new, block kinds are gone, the rail filters by that state, the theme picked in
 * Settings applies under the index's CSP, and a card changes after an agent reply or a reviewer's
 * reply on the page. The index updates on reload, not live.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { writeFixture } from './index-fixture.ts'
import { openThread } from './panes.ts'

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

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

/** Every setting on the root, and what it does: the card's text size and padding, the bar's place. */
const look = (page: Page) =>
  page.evaluate<Record<string, string | undefined>>(`({ ...document.documentElement.dataset })`)
const css = (page: Page, sel: string, prop: string) =>
  page.evaluate<string>(`getComputedStyle(document.querySelector('${sel}'))['${prop}']`)

test('the index has the settings fold-out of a review page, and a change there applies to both', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const wrong: string[] = []
  page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
  page.on('pageerror', (e) => wrong.push(String(e)))
  await index(page)
  const doc = await context.newPage()
  await index(doc, '/d/orders-query')
  await doc.waitForFunction(`document.querySelector('#persist')?.textContent === 'saved to server'`)
  const groups = (p: Page) =>
    p.$$eval('#corner-more .corner-row', (rows) =>
      rows.map((r) => r.textContent!.replace(/\s+/g, ' ')),
    )
  // A review page adds one row of its own, the document's layout.
  expect([...(await groups(page)), 'LayoutLinearCanvas']).toEqual(await groups(doc))
  expect(await groups(page)).toHaveLength(5)

  const size = parseFloat(await css(page, '.card p', 'fontSize'))
  const pad = parseFloat(await css(page, '.card', 'paddingTop'))
  await page.click('#corner-btn')
  for (const c of [
    'style="bars',
    'buttons="both',
    'theme="dark',
    'text="large',
    'density="compact',
  ]) {
    const [pref, choice] = c.split('="')
    await page.click(`#corner-more [data-${pref}-choice="${choice}"]`)
  }
  const all = { style: 'bars', buttons: 'both', theme: 'dark', text: 'large', density: 'compact' }
  expect(await look(page)).toEqual(all)
  expect(parseFloat(await css(page, '.card p', 'fontSize'))).toBeCloseTo(size * 1.15, 1)
  expect(parseFloat(await css(page, '.card', 'paddingTop'))).toBeCloseTo(pad * 0.75, 1)
  expect(await css(page, '.top', 'position')).toBe('sticky')
  expect(await page.locator('#corner-btn .w').boundingBox()).toMatchObject({
    height: expect.any(Number),
  })
  // The open review page follows at once, and the index follows it.
  await expect.poll(() => look(doc)).toMatchObject(all)
  await doc.evaluate(`document.querySelector('#corner-more [data-text-choice="small"]').click()`)
  await expect.poll(async () => (await look(page)).text).toBe('small')
  expect(
    await page.locator('#corner-more [data-text-choice="small"]').getAttribute('aria-checked'),
  ).toBe('true')

  // Esc closes the fold-out and gives its button the focus.
  await page.locator('#corner-more [data-text-choice="small"]').focus()
  await page.keyboard.press('Escape')
  await expect(page.locator('#corner-more')).toBeHidden()
  expect(await page.evaluate(`document.activeElement.id`)).toBe('corner-btn')
  // On the root before the first paint after a reload.
  await page.reload({ waitUntil: 'commit' })
  await page.waitForLoadState('domcontentloaded')
  expect(await look(page)).toEqual({ ...all, text: 'small' })
  expect(wrong).toEqual([])
  await context.close()
})

for (const style of ['islands', 'bars'])
  for (const buttons of ['icons', 'both'])
    test(`at 390 px the index's fold-out fits and closes by touch: ${style}, ${buttons}`, async () => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      })
      await context.addInitScript(
        `localStorage.setItem('parley:style', '${style}'); localStorage.setItem('parley:buttons', '${buttons}')`,
      )
      const page = await context.newPage()
      await index(page)
      const title = (await page.locator('.top > span').last().boundingBox())!
      const corner = (await page.locator('.corner-bar').boundingBox())!
      expect(title.x + title.width).toBeLessThanOrEqual(corner.x)
      await page.tap('#corner-btn')
      const box = (await page.locator('#corner-more').boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
      for (const r of await page.$$eval('#corner-more .corner-row > *', (els) =>
        els.map((e) => e.getBoundingClientRect().right),
      ))
        expect(r).toBeLessThanOrEqual(box.x + box.width)
      expect(await page.evaluate(`document.documentElement.scrollWidth`)).toBe(390)
      // Half faded in, its words are too pale.
      await expect
        .poll(() =>
          page.evaluate(`document.getAnimations().every((a) => a.playState === 'finished')`),
        )
        .toBe(true)
      // eval, not a script tag: the policy allows the page's own script alone.
      const issues = await page.evaluate<string[]>(
        `(async () => { ${AXE}; return (await axe.run()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ': ' + v.nodes.map((n) => n.target).join(', ')) })()`,
      )
      expect(issues).toEqual([])
      await page.tap('#corner-more [data-fold-close]')
      await expect(page.locator('#corner-more')).toBeHidden()
      await context.close()
    })
