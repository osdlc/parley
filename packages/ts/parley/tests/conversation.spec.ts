/**
 * The whole document conversation in a real browser: one running thread in the Agent chat tab
 * with a message box under it. `m` or the palette opens it from anywhere; the first message starts
 * a comment on the whole document and later ones reply in it. The agent's reply arrives over the
 * event stream, dots the Agent chat tab while unseen, and is seen once in view. At 400 px the
 * box stays inside the conversation.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { openThread, pressIn, showTab } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  evaluate<T>(js: string): Promise<T>
  click(selector: string): Promise<void>
  fill(selector: string, text: string): Promise<void>
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> }
  setViewportSize(size: { width: number; height: number }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-18',
  blocks: [
    { type: 'prose', id: 'intro', title: 'Overview', text: 'One answers file per document.' },
  ],
}
const SENT = '2026-10-18T00:00:00.000Z'
const WAIT = { timeout: 45_000 }
const until = async (ok: () => boolean, ms = 45_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}

let browser: Browser | undefined
let base: string
let dir: string
let server: Server
let port: number
let pages: Page[] = []
const answersFile = () => join(dir, 'demo.answers.json')
const onDisk = () => JSON.parse(readFileSync(answersFile(), 'utf8')) as Answers
const seed = (comments: Answers['comments']) =>
  writeFileSync(answersFile(), JSON.stringify({ ...emptyAnswers('demo'), comments }))

async function open(width = 1440) {
  const page = cspSafe(await browser!.newPage())
  pages.push(page)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`http://127.0.0.1:${port}/d/demo`)
  await page.waitForFunction(
    `document.querySelector('#persist').textContent !== '…'`,
    undefined,
    WAIT,
  )
  return { page, errors }
}
/** Type into the message box and press Enter. */
async function send(page: Page, text: string) {
  await page.fill('#chat textarea', text)
  await page.keyboard.press('Enter')
}

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-conversation-'))
  dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.beforeEach(() => seed([]))
test.afterEach(async () => {
  for (const p of pages) await p.close().catch(() => {})
  pages = []
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})

test('m opens the message box; the first message starts a thread on the whole document and the next replies in it', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open()
  await page.evaluate(`document.querySelector('#tab-threads').click()`)
  await page.evaluate(`document.activeElement.blur()`)
  await page.keyboard.press('m')
  expect(
    await page.evaluate<boolean>(
      `!document.querySelector('#panel-doc').hidden && document.activeElement === document.querySelector('#chat textarea')`,
    ),
  ).toBe(true)
  // m typed in the box is a letter, not the key.
  await page.keyboard.type('mm')
  expect(await page.evaluate<string>(`document.querySelector('#chat textarea').value`)).toBe('mm')
  await send(page, 'Is this ready to merge?')
  await until(() => onDisk().comments.length === 1)
  expect(onDisk().comments[0]).toMatchObject({ node: 'demo', text: 'Is this ready to merge?' })
  expect(onDisk().comments[0]!.sent).toBeTruthy()
  // Shift+Enter breaks a line; Enter sends into the same thread.
  await page.fill('#chat textarea', 'And the tests?')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('All of them.')
  await page.keyboard.press('Enter')
  await until(() => (onDisk().comments[0]!.replies ?? []).length === 1)
  expect(onDisk().comments).toHaveLength(1)
  expect(onDisk().comments[0]!.replies![0]).toMatchObject({
    from: 'reviewer',
    text: 'And the tests?\nAll of them.',
  })
  expect(await page.evaluate<string>(`document.querySelector('#chat textarea').value`)).toBe('')
  // One running thread: no reply box of its own, and it waits on the agent.
  expect(
    await page.evaluate<unknown>(
      `[document.querySelectorAll('#docpane .thread').length, document.querySelectorAll('#docpane .thread.chat .reply-form').length, document.querySelector('#docpane .msg.pending .pending-text')?.textContent, document.querySelector('#n-doc').textContent]`,
    ),
  ).toEqual([1, 0, 'Waiting for a reply', '2'])
  expect(errors).toEqual([])
})

test("the agent's reply arrives live, dots the Agent chat tab while unseen, and is seen once in view", async () => {
  test.setTimeout(60_000)
  seed([{ id: 'c1', node: 'demo', text: 'Is this ready?', at: SENT, sent: SENT }])
  const { page, errors } = await open()
  await page.evaluate(`document.querySelector('#tab-threads').click()`)
  const ctx = { io: { stdout: () => {}, stderr: () => {} }, cwd: dir, env: {} }
  expect(
    await answersMain(
      ['demo', dir, '--reply', 'c1', '--text', 'Nearly.', '--id', 'r1'],
      ctx as never,
    ),
  ).toBe(0)
  await page.waitForFunction(
    `!!document.querySelector('#docpane .msg.unread[data-msg="r1"]')`,
    undefined,
    WAIT,
  )
  const dots = `['#tab-doc', '#tab-threads'].map((s) => document.querySelector(s).classList.contains('unread'))`
  await page.waitForFunction(`${dots}[0]`, undefined, WAIT)
  expect(await page.evaluate<boolean[]>(dots)).toEqual([true, false])
  expect(await page.evaluate<string>(`document.querySelector('#unread').textContent`)).toBe(
    '1 new reply',
  )
  // Shown for a second, it is seen: the dots go, and the next message saves the mark.
  await page.evaluate(`document.activeElement.blur()`)
  await page.keyboard.press('m')
  await page.waitForFunction(
    `!document.querySelector('#tab-doc').classList.contains('unread')`,
    undefined,
    WAIT,
  )
  expect(await page.evaluate<boolean>(`document.querySelector('#unread').hidden`)).toBe(true)
  // Its Seen toggle sits under the running thread, which has no reply box of its own.
  expect(
    await page.evaluate<number>(
      `document.querySelectorAll('#docpane .thread.chat > .foot .ack').length`,
    ),
  ).toBe(1)
  await send(page, 'What is left?')
  await until(() => !!onDisk().seenReplies?.r1)
  expect(onDisk().comments[0]!.replies!.map((m) => m.from)).toEqual(['agent', 'reviewer'])
  expect(errors).toEqual([])
})

test('at 400 px the message box sits inside the conversation, on the screen, and sends', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open(400)
  await page.click('#talk')
  await page.click('#tab-doc')
  const rects = `(() => { const c = document.querySelector('#chat').getBoundingClientRect(), t = document.querySelector('#conv').getBoundingClientRect(); return [c.top >= 0, c.bottom <= Math.min(t.bottom, innerHeight) + 0.5, c.left >= 0, c.right <= innerWidth, document.documentElement.scrollWidth <= innerWidth]; })()`
  expect(await page.evaluate<boolean[]>(rects)).toEqual([true, true, true, true, true])
  await page.click('#chat textarea')
  await send(page, 'Short on a phone.')
  await until(() => onDisk().comments.length === 1)
  await page.waitForFunction(
    `document.querySelector('#docpane .thread.chat')?.textContent.includes('Short on a phone.')`,
    undefined,
    WAIT,
  )
  expect(errors).toEqual([])
})

test('an older file with two whole document threads: the older keeps its reply box, messages go to the newest', async () => {
  test.setTimeout(60_000)
  const LATER = '2026-10-18T01:00:00.000Z'
  seed([
    { id: 'old', node: 'demo', text: 'First thread.', at: SENT, sent: SENT },
    { id: 'item', node: 'intro', text: 'On an item.', at: SENT, sent: SENT },
    { id: 'new', node: 'demo', text: 'Second thread.', at: LATER, sent: LATER },
  ])
  const { page, errors } = await open()
  await page.evaluate(`document.querySelector('#tab-doc').click()`)
  expect(
    await page.evaluate<unknown>(
      `[...document.querySelectorAll('#docpane .thread')].map((t) => [t.dataset.comment, t.classList.contains('chat'), !!t.querySelector('.reply-form')])`,
    ),
  ).toEqual([
    ['old', false, true],
    ['new', true, false],
  ])
  await page.evaluate(`document.activeElement.blur()`)
  await page.keyboard.press('m')
  await send(page, 'Into the newest.')
  await until(() => (onDisk().comments.find((c) => c.id === 'new')!.replies ?? []).length === 1)
  expect(onDisk().comments.map((c) => [c.id, (c.replies ?? []).length])).toEqual([
    ['old', 0],
    ['item', 0],
    ['new', 1],
  ])
  expect(errors).toEqual([])
})

test('m typed in a reply box is text, not the key', async () => {
  test.setTimeout(60_000)
  seed([{ id: 'c1', node: 'intro', text: 'On an item.', at: SENT, sent: SENT }])
  const { page, errors } = await open()
  await showTab(page, 'threads')
  await page.click('#left [data-node="intro"]')
  await openThread(page, 'c1')
  await page.click('[data-reply-comment="c1"] textarea')
  await page.keyboard.type('mm')
  expect(
    await page.evaluate<unknown>(
      `[document.querySelector('[data-reply-comment="c1"] textarea').value, document.querySelector('#panel-doc').hidden]`,
    ),
  ).toEqual(['mm', true])
  expect(errors).toEqual([])
})

test('m and c do nothing while a dialog is open', async () => {
  test.setTimeout(60_000)
  const { page, errors } = await open()
  await page.evaluate(`document.querySelector('#tab-threads').click()`)
  await page.click('#left [data-node="intro"]')
  await pressIn(page, '#settings-btn')
  // The focus is on a control in the dialog that is not a text field.
  await page.evaluate(
    `document.querySelector('#settings button, #settings [role="radio"]').focus()`,
  )
  await page.keyboard.press('m')
  await page.keyboard.press('c')
  expect(
    await page.evaluate<unknown>(
      `[document.querySelector('#settings').hidden, document.querySelector('#panel-doc').hidden, document.querySelector('#composer').hidden, !!document.activeElement.closest('#settings')]`,
    ),
  ).toEqual([false, true, true, true])
  expect(errors).toEqual([])
})

test('the Finish review summary shows in the conversation as your message with the verdict', async () => {
  test.setTimeout(60_000)
  seed([{ id: 'c1', node: 'demo', text: 'Is this ready?', at: SENT, sent: SENT }])
  const { page, errors } = await open()
  await pressIn(page, '#finish')
  await page.fill('#finish-summary', 'Ship it after the tests.')
  await page.click('#finish-approve')
  await until(() => onDisk().summary === 'Ship it after the tests.')
  await page.evaluate(`document.activeElement.blur()`)
  await page.keyboard.press('m')
  expect(
    await page.evaluate<unknown>(
      `(() => { const f = document.querySelector('#docpane .finish-note'); return f && [f.querySelector('.who').textContent, f.querySelector('.action').textContent, f.querySelector('.text').textContent.trim(), !f.querySelector('textarea, .ack')]; })()`,
    ),
  ).toEqual(['You', 'approved', 'Ship it after the tests.', true])
  expect(errors).toEqual([])
})
