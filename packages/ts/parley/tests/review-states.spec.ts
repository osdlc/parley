/**
 * What the page says it did, and what it keeps. Deleting a thread or a draft: a labelled button, a
 * notice with Undo, and an answers file that loses the thread only once the Undo has gone, so what
 * the agent wrote comes back with it. Then a send and a verdict when no agent listens, a drag over
 * words, the seen marks this browser keeps, the first visit's strip, and the state of each pin.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Answers, type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { dragOver, openThread, pressIn, replyIn, showStatus, showTab } from './panes.ts'

const DOC = 'orders-design-review'
const AT = '2026-10-20T10:00:00.000Z'
const LATER = '2026-10-20T10:04:00.000Z'
const COMMENTS: Comment[] = [
  {
    id: 'c1',
    node: 'customers',
    text: 'Is this measured?',
    at: AT,
    sent: AT,
    agentAck: LATER,
    replies: [{ id: 'r1', from: 'agent', text: 'On the replica.', at: LATER }],
  },
  { id: 'c2', node: 'orders', text: 'How long is the lock?', at: AT, sent: AT },
  { id: 'draft', node: 'op-type', text: 'A note', at: AT },
]

type Saved = Answers & { settings?: { intro?: string } }

let browser: Browser
let base: string
let server: Server
let port = 0
const file = () => join(base, 'docs', `${DOC}.answers.json`)
const saved = () => JSON.parse(readFileSync(file(), 'utf8')) as Saved
const ids = () => saved().comments.map((c) => c.id)
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-review-states-'))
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
test.describe.configure({ mode: 'serial', timeout: 45_000 })

async function open({
  width = 1280,
  touch = false,
  comments = COMMENTS,
  more = {} as Partial<Saved>,
} = {}): Promise<Page> {
  writeFileSync(
    file(),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: AT }, comments, ...more }),
  )
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
  })
  const page = cspSafe(await context.newPage()) as Page
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await loaded(page)
  return page
}
const loaded = (page: Page) =>
  page.waitForFunction(
    `document.querySelector('#persist').textContent === 'saved to server' && document.body.dataset.agent === 'off'`,
  )
/** Answers a question, whatever tab is in front. */
const pick = (page: Page) =>
  page.evaluate(
    `document.querySelector('.question[data-question="q-batch"] input[type="radio"]').click()`,
  )
const text = (page: Page, sel: string) => page.locator(sel).evaluate((e) => e.textContent)

test('a deleted thread comes back whole: its place, the agent’s reply and its seen mark', async () => {
  const page = await open()
  await openThread(page, 'c1')
  await expect(page.locator('[data-delete="c1"]')).toHaveText('Delete thread')
  await page.click('[data-delete="c1"]')
  await expect(page.locator('#right [data-comment="c1"]')).toHaveCount(0)
  await expect(page.locator('#notice')).toContainText('Thread deleted')
  // Another change is saved meanwhile. The file still holds the thread.
  await pick(page)
  await expect.poll(() => saved().choices['q-batch']?.selected?.length).toBe(1)
  expect(ids()).toEqual(['c1', 'c2', 'draft'])
  await page.click('#notice button')
  await expect(page.locator('#notice')).toBeHidden()
  await expect(page.locator('#right [data-comment="c1"]')).toHaveCount(1)
  await replyIn(page, 'c2')
  await page.keyboard.type('Any news?')
  await page.keyboard.press('Enter')
  await expect.poll(() => saved().comments[1]?.replies?.length).toBe(1)
  expect(saved().comments[0]).toMatchObject({ ...COMMENTS[0] })
  await page.context().close()
})

test('with no Undo it leaves the file after five seconds; a page that closes takes it at once', async () => {
  const page = await open()
  await openThread(page, 'c2')
  await page.click('[data-delete="c2"]')
  await page.mouse.move(5, 400)
  await page.waitForTimeout(2500)
  expect(ids()).toContain('c2')
  await expect.poll(ids, { timeout: 8000 }).toEqual(['c1', 'draft'])
  await expect(page.locator('#notice')).toBeHidden()
  // A draft has the same button, beside Send.
  await openThread(page, 'draft')
  await expect(page.locator('[data-delete="draft"]')).toHaveText('Delete draft')
  await page.click('[data-delete="draft"]')
  await page.goto('about:blank')
  await expect.poll(ids).toEqual(['c1'])
  await page.context().close()
})

test('from the keyboard the focus goes to Undo and back to the conversation; it waits while it has the focus', async () => {
  const page = await open()
  await openThread(page, 'c2')
  await page.focus('[data-delete="c2"]')
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice button')).toBeFocused()
  await page.waitForTimeout(6000)
  await expect(page.locator('#notice button')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#right [data-comment="c2"]')).toHaveCount(1)
  expect(await page.evaluate<boolean>(`document.activeElement !== document.body`)).toBe(true)
  expect(ids()).toEqual(['c1', 'c2', 'draft'])
  await page.context().close()
})

test('touch: the button is in sight, not only under a pointer', async () => {
  const page = await open({ width: 390, touch: true })
  await page.tap('#talk')
  await showTab(page, 'threads')
  await openThread(page, 'c2')
  const del = page.locator('[data-delete="c2"]')
  await expect(del).toBeVisible()
  await expect(del).toHaveCSS('opacity', '1')
  await page.context().close()
})

test('with no agent listening a send, a verdict and a reopening say the agent gets it later', async () => {
  const page = await open()
  await replyIn(page, 'c2')
  await page.keyboard.type('Any news?')
  await page.keyboard.press('Enter')
  await expect(page.locator('#notice')).toHaveText('Saved. The agent gets it when it listens again')
  await pressIn(page, '#finish')
  await expect(page.locator('label[for="finish-summary"]')).toHaveText('Note with your verdict')
  // Why Approve cannot be pressed is said in words, not only in a tooltip.
  await expect(page.locator('#finish-why')).toHaveText('Answer every question to approve.')
  await page.click('#finish-changes')
  await expect(page.locator('#notice')).toHaveText(
    'Changes requested. The agent gets it when it listens again',
  )
  // Finished: the verdict is in the bar, and Finish review is not offered again.
  expect(await text(page, '#island-n')).toContain('Changes requested')
  await showTab(page, 'questions')
  await expect(page.locator('[data-finish]')).toHaveText('Change verdict')
  await showStatus(page)
  await expect(page.locator('#finish')).toBeHidden()
  await page.context().close()
})

test('a drag over words selects the words, not the item; a click selects the item', async () => {
  const page = await open()
  const p = '#left [data-node="op-backfill"]'
  await page.waitForFunction(`document.querySelector('${p}')`)
  await dragOver(page, p)
  expect(await page.evaluate<string>(`String(getSelection()).trim()`)).not.toBe('')
  expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(false)
  expect(await page.locator(p).evaluate((e) => e.classList.contains('on'))).toBe(false)
  await page.keyboard.press('Escape')
  await page.locator(p).click({ position: { x: 4, y: 4 } })
  expect(await page.locator(p).evaluate((e) => e.classList.contains('on'))).toBe(true)
  await page.context().close()
})

test('a reply seen here stays seen over a reload, and opening the page writes nothing', async () => {
  const page = await open()
  const fresh = () => page.evaluate<string>(`document.querySelector('#island-new').textContent`)
  expect(await fresh()).toBe('1 new')
  const before = readFileSync(file(), 'utf8')
  await openThread(page, 'c1')
  await expect.poll(fresh, { timeout: 10_000 }).toBe('')
  await page.reload()
  await loaded(page)
  expect(await fresh()).toBe('')
  expect(readFileSync(file(), 'utf8')).toBe(before)
  // The next action saves the mark.
  await pick(page)
  await expect.poll(() => Object.keys(saved().seenReplies ?? {})).toEqual(['r1'])
  await page.context().close()
})

test('under 1000 px the first visit’s card is a strip over the reading, shown once', async () => {
  const page = await open({ width: 800, comments: [], more: { settings: {} } })
  const strip = page.locator('.banners > #intro')
  await expect(strip).toBeVisible()
  await expect(strip).toContainText('Open the conversation, top right')
  await page.click('#intro-close')
  await expect(strip).toBeHidden()
  await expect.poll(() => !!saved().settings?.intro).toBe(true)
  await page.reload()
  await loaded(page)
  await expect(page.locator('#intro')).toBeHidden()
  await page.context().close()
})

test('a question’s pin and its mark show its state, and a new reply on either', async () => {
  const page = await open({
    more: {
      choices: {
        'q-batch': { selected: [], ask: true, note: 'Which table?', at: AT, sent: AT },
        'q-enum-vs-table': {
          selected: ['enum'],
          at: AT,
          sent: AT,
          replies: [{ id: 'q1', from: 'agent', text: 'Noted.', at: LATER }],
        },
      } as never,
    },
  })
  await page.waitForFunction(`document.querySelectorAll('.pins .pin.q').length === 5`)
  for (const sel of ['.pins .pin.q', '.line-mark.q']) {
    await expect(page.locator(`${sel}.asked`), sel).toHaveCount(1)
    await expect(page.locator(`${sel}.answered.new`), sel).toHaveCount(1)
  }
  await expect(page.locator('.line-mark.q.answered')).toHaveAttribute(
    'aria-label',
    /^Question, answered, new reply: /,
  )
  await expect(page.locator('.line-mark.q.asked')).toHaveAttribute(
    'aria-label',
    /^Question, asked back: /,
  )
  const colour = (sel: string) =>
    page.locator(sel).evaluate((e) => e.ownerDocument.defaultView!.getComputedStyle(e).color)
  expect(await colour('.pins .pin.q.asked')).not.toBe(await colour('.pins .pin.q.open >> nth=0'))
  await page.context().close()
})

/** The left border and the inner shadow of what `sel` finds: a stripe is either one. */
const stripes = (page: Page, sel: string) =>
  page.evaluate<string[]>(
    `[...document.querySelectorAll('${sel}')].filter((e) => { const s = getComputedStyle(e); return s.borderLeftWidth !== s.borderTopWidth || s.borderLeftColor !== s.borderTopColor || s.boxShadow.includes('inset') }).map((e) => e.className)`,
  )

test('no state is a stripe: a new reply is a dot and bold words, a wait a clock, a draft a pencil', async () => {
  const page = await open()
  await showTab(page, 'threads')
  const row = (id: string) => page.locator(`#right li[data-comment="${id}"]`)
  await expect(row('c1').locator('.row-new')).toHaveCSS('font-weight', '600')
  expect(
    await page.evaluate<string[]>(
      `['c1', 'c2'].map((id) => getComputedStyle(document.querySelector('#right li[data-comment="' + id + '"]'), '::before').borderRadius)`,
    ),
  ).toEqual(['50%', expect.not.stringContaining('50%')])
  await expect(row('c1').locator('.thread-open svg')).toHaveCount(0)
  await expect(row('c2').locator('.thread-open svg circle')).toHaveCount(1)
  await expect(row('draft').locator('.thread-open svg')).toHaveCount(1)
  await expect(row('draft')).toHaveCSS('outline-style', 'dashed')
  expect(await stripes(page, '#right .thread, .q-link')).toEqual([])
  // Neither the questions, whatever their priority, nor the Finish sheet's warning.
  expect(await stripes(page, '.question, .finish-warn')).toEqual([])
  await page.context().close()
})

test('one selected look: a 2 px ring on a card, a contents row and a migration step', async () => {
  const page = await open({ width: 1440 })
  const ring = (sel: string) =>
    page.evaluate<string[]>(
      `(() => { const s = getComputedStyle(document.querySelector('${sel}')); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.backgroundColor] })()`,
    )
  const looks: string[][] = []
  for (const id of ['customers', 'op-backfill']) {
    await page.locator(`#left [data-node="${id}"]`).click({ position: { x: 4, y: 4 } })
    looks.push(
      await ring(`#left [data-node="${id}"].on`),
      await ring(`#nav [data-node="${id}"].on`),
    )
  }
  expect(new Set(looks.map(String)).size, JSON.stringify(looks)).toBe(1)
  expect(looks[0]!.slice(0, 2)).toEqual(['solid', '2px'])
  await page.context().close()
})
