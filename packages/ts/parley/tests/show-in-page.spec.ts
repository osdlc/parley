/**
 * Show in page, the one way from the conversation, a pin, the line or the contents to a place in
 * the reading; and the keys, which work wherever the focus is not in a field.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { BARS, dragOver, openThread, pinsDrawn, showTab, SETTLED, trackPins } from './panes.ts'

const DOC = 'orders-design-review'
const AT = '2026-10-20T10:00:00.000Z'
const WAIT = { timeout: 15_000 }
const quoted = (id: string, node: string, exact: string): Comment => ({
  id,
  node,
  selector: { type: 'TextQuoteSelector', exact },
  text: `About ${exact}`,
  at: AT,
  sent: AT,
})
const COMMENTS: Comment[] = [
  { id: 'c1', node: 'op-backfill', text: 'How long is a batch?', at: AT, sent: AT },
  quoted('gone', 'op-type', 'words nobody wrote'),
]

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-show-in-page-'))
  mkdirSync(join(base, 'docs'))
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(base, 'docs', `${DOC}.json`),
  )
  server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

async function open({ width = 1280, init = '', touch = false } = {}): Promise<Page> {
  writeFileSync(
    join(base, 'docs', `${DOC}.answers.json`),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: AT }, comments: COMMENTS }),
  )
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
  })
  const page = cspSafe(await context.newPage()) as Page
  if (init) await page.addInitScript(init)
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(
    `document.querySelector('#persist').textContent === 'saved to server' && document.querySelector('.pin.t')`,
  )
  return page
}
const item = (id: string) => `#left [data-node="${id}"]`
const flashed = (page: Page, id: string) =>
  page.waitForFunction(
    `document.querySelector('${item(id)}').classList.contains('goto-flash')`,
    undefined,
    WAIT,
  )
/** The place is on screen, clear of the islands and of a conversation under it. */
const inSight = (page: Page, id: string) =>
  page.waitForFunction(
    `(() => { const r = document.querySelector('${item(id)}').getBoundingClientRect(), c = document.querySelector('#conv').getBoundingClientRect(); return r.top >= 46 && r.top < (c.width > 300 && c.left < 100 ? c.top : innerHeight) - 20 })()`,
    undefined,
    WAIT,
  )
const focus = (page: Page) =>
  page.evaluate<string>(
    `(() => { const a = document.activeElement; return a.id || a.closest('article, form, li')?.id || a.tagName })()`,
  )
const has = (page: Page, cls: string) =>
  page.evaluate<boolean>(`document.body.classList.contains('${cls}')`)
const back = (page: Page) => page.evaluate(`document.querySelector('#left').scrollTop = 0`)

for (const [style, init] of [
  ['Islands', ''],
  ['Bars', BARS],
] as const)
  test(`every way to a place centres it and flashes it: ${style}`, async () => {
    const page = await open({ init })
    await showTab(page, 'threads')
    const ways: [string, () => Promise<unknown>][] = [
      ['a row', () => page.click('[data-comment="c1"] > .show-in')],
      [
        'an open thread',
        async () => {
          await openThread(page, 'c1')
          await back(page)
          await page.click('#thread-show')
        },
      ],
      [
        'the selected item',
        async () => {
          await page.keyboard.press('Escape')
          await page.evaluate(`document.querySelector('${item('op-backfill')}').click()`)
          await back(page)
          await page.click('#show-here')
        },
      ],
      [
        'a contents row',
        async () => {
          await page.evaluate(
            `document.body.classList.contains('nav-open') || document.querySelector('#thumb').click()`,
          )
          await page.click('#nav [data-node="op-backfill"]')
        },
      ],
    ]
    for (const [name, go] of ways) {
      await back(page)
      await page.evaluate(
        `document.querySelectorAll('.goto-flash').forEach((e) => e.classList.remove('goto-flash'))`,
      )
      await go()
      await test.step(name, async () => {
        await flashed(page, 'op-backfill')
        await inSight(page, 'op-backfill')
      })
    }
    // A row's control does not open its thread.
    await page.keyboard.press('Escape')
    await showTab(page, 'threads')
    await page.click('[data-comment="c1"] > .show-in')
    expect(await page.evaluate(`document.querySelector('#right').dataset.thread || ''`)).toBe('')
    await page.context().close()
  })

test('the new-thread form shows the place it is on: an item, or the words', async () => {
  const page = await open()
  const show = page.locator('#composer-show')
  await page.evaluate(`document.querySelector('${item('op-backfill')}').click()`)
  await page.click('#comment-here')
  await page.keyboard.type('Half a thought')
  await expect(show).toHaveText('Show in page')
  await back(page)
  await show.click()
  await flashed(page, 'op-backfill')
  await inSight(page, 'op-backfill')
  await expect(page.locator('#composer textarea')).toHaveValue('Half a thought')
  // On words, it goes to the words. The drag waits for the reading to stop moving.
  await page.keyboard.press('Escape')
  await expect(page.locator('#composer')).toBeHidden()
  await page.waitForFunction(SETTLED)
  await dragOver(page, item('op-type'))
  await page.click('#anno-start')
  await expect(page.locator('#composer-quote')).toBeVisible()
  await page.evaluate(`document.querySelector('#left').scrollTop = 1e6`)
  await show.click()
  await page.waitForFunction(
    `(() => { const r = document.querySelector('${item('op-type')}').getBoundingClientRect(); return r.top > 46 && r.bottom < innerHeight })()`,
    undefined,
    WAIT,
  )
  await page.context().close()
})

test('a question names its place; one about nothing says it is about the whole document', async () => {
  const page = await open()
  await showTab(page, 'questions')
  const about = await page.evaluate<{ q: string; at: string }>(
    `(() => { const q = JSON.parse(document.querySelector('#parley-data').textContent).questions.find((x) => x.about); return { q: q.id, at: q.about } })()`,
  )
  const button = page.locator(`#q-${about.q} .show-in`)
  await expect(button).toHaveAccessibleName(/^Show in page: ./)
  await button.click()
  await flashed(page, about.at)
  await inSight(page, about.at)
  await expect(page.locator('#panel-questions')).toBeVisible()
  const loose = page.locator('.question:not(:has(.show-in))')
  for (const q of await loose.all()) await expect(q).toContainText('About the whole document')
  await page.context().close()
})

test('a question’s pin selects what the question is about, as a thread’s pin does', async () => {
  const page = await open()
  const about = await page.evaluate<string>(
    `(() => { const q = JSON.parse(document.querySelector('#parley-data').textContent).questions.find((x) => x.about); const i = [...document.querySelectorAll('.pin.q')].find((p) => p.dataset.t.startsWith(q.prompt.replace(/\`/g, '').slice(0, 20))); i.click(); return q.about })()`,
  )
  await expect(page.locator(`${item(about)}.on`).first()).toBeAttached()
  await expect(page.locator('#panel-questions')).toBeVisible()
  await flashed(page, about)
  await page.context().close()
})

test('words that are gone are struck out, name no jump, and the thread goes to its item', async () => {
  const page = await open()
  await showTab(page, 'threads')
  const quote = page.locator('[data-comment="gone"] .quote')
  await expect(quote).toHaveClass(/orphan/)
  await expect(quote).toHaveAttribute('title', 'These words are not there any more')
  await page.click('[data-comment="gone"] > .show-in')
  await flashed(page, 'op-type')
  await page.context().close()
})

for (const [style, init] of [
  ['Islands', ''],
  ['Bars', BARS],
] as const)
  test(`on a phone the conversation drops to the lower half, and its head brings it back: ${style}`, async () => {
    const page = await open({ width: 390, touch: true, init })
    await page.tap('#talk')
    await openThread(page, 'c1')
    await page.fill('.thread-on .reply-form textarea', 'Half a thought')
    const top = () =>
      page.evaluate<number>(`document.querySelector('#conv').getBoundingClientRect().top`)
    // Where it rests, not where it is as it slides open.
    await page.waitForFunction(SETTLED, undefined, WAIT)
    const full = await top()
    await page.tap('#thread-show')
    await expect.poll(top, WAIT).toBeGreaterThan(844 * 0.5)
    await flashed(page, 'op-backfill')
    await inSight(page, 'op-backfill')
    expect(await page.inputValue('.thread-on .reply-form textarea')).toBe('Half a thought')
    // On the head itself, between the last tab and the close button, whose places depend on the font.
    // A mouse press, since the browser moves a tap that lands near a tab onto the tab.
    const [x, y] = await page.evaluate<[number, number]>(
      `(() => { const r = (id) => document.querySelector(id).getBoundingClientRect(), a = r('#tab-doc'), b = r('[data-conv-close]'); return [(a.right + b.left) / 2, a.top + a.height / 2] })()`,
    )
    await page.mouse.click(x, y)
    await expect.poll(top, WAIT).toBe(full)
    // So does a finger on the strip over the tabs, which leaves the thread open.
    await expect(page.locator('.conv-grab')).toBeHidden()
    await page.tap('#thread-show')
    await expect.poll(top, WAIT).toBeGreaterThan(844 * 0.5)
    const strip = (await page.locator('.conv-grab').boundingBox())!
    expect(strip.height).toBeGreaterThanOrEqual(24)
    await page.tap('.conv-grab')
    await expect.poll(top, WAIT).toBe(full)
    await expect(page.locator('.thread-on')).toHaveAttribute('data-comment', 'c1')
    expect(await focus(page)).toBe('tab-threads')
    // Closed while lowered, it opens at its full height.
    await page.tap('#thread-show')
    await expect.poll(top, WAIT).toBeGreaterThan(844 * 0.5)
    await page.tap('[data-conv-close]')
    await page.tap('#talk')
    await expect.poll(top, WAIT).toBe(full)
    await page.context().close()
  })

test('on a phone a contents row shows the place, with nothing over it', async () => {
  const page = await open({ width: 390, touch: true })
  await page.tap('#thumb')
  await page.tap('#nav [data-node="op-backfill"]')
  await inSight(page, 'op-backfill')
  expect(await has(page, 'nav-open')).toBe(false)
  expect(await has(page, 'right-open')).toBe(false)
  await page.context().close()
})

test('an opened question and thread are there to be read: the keys work at once', async () => {
  const page = await open()
  await trackPins(page)
  await page.keyboard.press('n')
  const first = await focus(page)
  expect(first).toMatch(/^q-/)
  // On a radio too, which takes no letters.
  await page.locator('.question input[type=radio]').first().focus()
  await page.keyboard.press('?')
  await expect(page.locator('#keys')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('.question input[type=radio]').first().focus()
  await page.keyboard.press(']')
  expect(await has(page, 'right-open')).toBe(false)
  await page.keyboard.press(']')
  // Esc leaves the question for its tab, and the next one leaves the pinned conversation, which stays.
  await page.keyboard.press('n')
  await page.locator('.question textarea').first().focus()
  await page.keyboard.press('Escape')
  expect(await focus(page)).toBe('tab-questions')
  expect(await has(page, 'right-open')).toBe(true)
  await page.keyboard.press('Escape')
  expect(await has(page, 'right-open')).toBe(true)
  expect(await focus(page)).toBe('talk')
  // A pin opens a thread at Back; c opens a form in its field. The pins are drawn again once the
  // conversation has opened, and a click as they are replaced can miss.
  await pinsDrawn(page)
  await page.click('.pin.t')
  expect(await focus(page)).toBe('thread-back')
  await page.keyboard.press('c')
  expect(await focus(page)).toBe('composer')
  await page.context().close()
})

test('single keys wait while Settings is open', async () => {
  const page = await open()
  await page.click('#corner-btn')
  await page.click('#settings-btn')
  await page.focus('#intro-on')
  for (const key of [']', 'n', 'j', 'u']) await page.keyboard.press(key)
  expect(await has(page, 'right-open')).toBe(false)
  await expect(page.locator('#settings')).toBeVisible()
  await page.context().close()
})
