/**
 * The Seen mark on comment threads in a real browser: the reviewer's toggle reaches the answers
 * file and the agent's digest; the agent's `--ack` shows on the open page; a new reply from the
 * other side voids a mark; and the page says what editing after the verdict does.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { inBars, openThread, pressIn, showQuestions } from './panes.ts'

interface Page {
  addInitScript(script: string): Promise<void>
  goto(url: string): Promise<unknown>
  evaluate<T>(js: string): Promise<T>
  click(selector: string): Promise<void>
  fill(selector: string, text: string): Promise<void>
  press(selector: string, key: string): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  route(
    url: string,
    handler: (route: { request(): { method(): string }; continue(): Promise<void> }) => unknown,
  ): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const SENT = '2026-10-18T00:00:00.000Z'
const REPLIED = '2026-10-18T00:05:00.000Z'
const DOC: ParleyDoc = {
  id: 'ack',
  title: 'Storage plan',
  created: '2026-10-18',
  blocks: [
    { type: 'prose', id: 'intro', title: 'Overview', text: 'One file per document.' },
    {
      type: 'question',
      id: 'asks',
      questions: [
        {
          id: 'store',
          kind: 'single',
          prompt: 'Where?',
          options: [
            { id: 'file', title: 'File' },
            { id: 'db', title: 'Database' },
          ],
        },
        {
          id: 'later',
          kind: 'single',
          prompt: 'When?',
          options: [
            { id: 'now', title: 'Now' },
            { id: 'soon', title: 'Soon' },
          ],
        },
      ],
    },
  ],
}
const fresh = (): Answers =>
  ({
    ...emptyAnswers('ack'),
    comments: [
      {
        id: 'c1',
        node: 'intro',
        text: 'Is one file enough?',
        at: SENT,
        sent: SENT,
        replies: [{ id: 'r1', from: 'agent', text: 'Yes.', at: REPLIED }],
      },
      { id: 'c2', node: 'intro', text: 'Use the word answers.', at: SENT, sent: SENT },
    ],
    choices: {
      later: {
        selected: [],
        ask: 'Is later a date?',
        at: SENT,
        sent: SENT,
        replies: [{ id: 'r2', from: 'agent', text: 'A release.', at: REPLIED }],
      },
    },
  }) as Answers

const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}

test.describe('Seen on a thread', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  let browser: Browser
  const file = () => join(dir, 'ack.answers.json')
  const onDisk = () => JSON.parse(readFileSync(file(), 'utf8')) as Answers
  /** `parley answers ack <dir> …args`, as the agent runs it; the running server takes the change. */
  const agent = async (...args: string[]) => {
    let out = ''
    const io = { stdout: (t: string) => void (out += t), stderr: () => {} }
    const code = await answersMain(['ack', dir, ...args], {
      io,
      cwd: dir,
      env: { PARLEY_HINTS: '0' },
    } as never)
    return { code, out }
  }
  const open = async () => {
    const page = await inBars(cspSafe(await browser.newPage()))
    await page.goto(`http://127.0.0.1:${port}/d/ack`)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    return page
  }
  const text = (page: Page, sel: string) =>
    page.evaluate<string>(
      `(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`,
    )

  test.beforeAll(async () => {
    test.setTimeout(30000)
    browser = (await chromium.launch()) as unknown as Browser
    base = mkdtempSync(join(tmpdir(), 'parley-ack-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'ack.json'), JSON.stringify(DOC))
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.beforeEach(() => writeFileSync(file(), JSON.stringify(fresh())))
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    if (base) rmSync(base, { recursive: true, force: true })
  })

  test('the reviewer marks a thread seen; it is saved, kept on reload, shown to the agent and undone', async () => {
    test.setTimeout(60000)
    const page = await open()
    // Only a thread the agent wrote in offers the mark.
    expect(
      await page.evaluate<number>(`document.querySelectorAll('[data-ack-comment]').length`),
    ).toBe(1)
    expect(
      await page.evaluate<string>(
        `document.querySelector('[data-ack-comment="c1"]').getAttribute('aria-pressed')`,
      ),
    ).toBe('false')
    await openThread(page, 'c1')
    expect(await text(page, '[data-ack-comment="c1"]')).toBe('Mark seen')
    await page.click('[data-ack-comment="c1"]')
    await until(() => !!onDisk().comments[0]!.reviewerAck)
    await page.waitForFunction(
      `document.querySelector('[data-ack-comment="c1"]').getAttribute('aria-pressed') === 'true'`,
    )
    expect(await text(page, '[data-ack-comment="c1"]')).toBe('Seen ✓')
    expect((await agent()).out).toContain('seen by the reviewer: c1')

    const again = await open()
    expect(
      await again.evaluate<string>(
        `document.querySelector('[data-ack-comment="c1"]').getAttribute('aria-pressed')`,
      ),
    ).toBe('true')
    await openThread(again, 'c1')
    await again.click('[data-ack-comment="c1"]')
    await until(() => !onDisk().comments[0]!.reviewerAck)
    expect((await agent()).out).not.toContain('seen by the reviewer')
  })

  test('the agent marks a thread seen and the open page shows it live; a reviewer reply voids it', async () => {
    test.setTimeout(60000)
    const page = await open()
    expect(await text(page, '[data-comment="c2"] .pending-text')).toBe('Waiting for a reply')
    expect(await text(page, '#review-progress')).toBe('1 waiting for a reply')
    expect(await agent('--ack', 'c2')).toMatchObject({ code: 0, out: 'seen c2\n' })
    await page.waitForFunction(
      `(document.querySelector('[data-comment="c2"] .pending-text') || {}).textContent === 'Seen by the agent'`,
      undefined,
      { timeout: 20000 },
    )
    expect(onDisk().comments[1]!.agentAck).toBeTruthy()
    // The header, the finish sheet and the agent's digest no longer list it as waiting.
    expect(await page.evaluate<boolean>(`document.querySelector('#review-progress').hidden`)).toBe(
      true,
    )
    await pressIn(page, '#finish')
    expect(await text(page, '#finish-open')).not.toContain('waiting for a reply')
    await page.click('#finish-cancel')
    expect((await agent()).out).toContain('waiting for a reply: 0')
    expect((await agent('--ack', 'c2')).out).toBe('already seen c2\n')

    await openThread(page, 'c2')
    await page.fill('[data-reply-comment="c2"] textarea', 'One more thing.')
    await page.press('[data-reply-comment="c2"] textarea', 'Enter')
    await page.waitForFunction(
      `(document.querySelector('[data-comment="c2"] .pending-text') || {}).textContent === 'Waiting for a reply'`,
    )
    await until(() => onDisk().comments[1]!.replies?.length === 1)
    expect((await agent()).out).toContain('waiting for a reply: 1')
    // The agent can mark it again, and take the mark back.
    expect((await agent('--ack', 'c2')).code).toBe(0)
    expect((await agent('--unack', 'c2')).out).toBe('unmarked c2\n')
    expect((await agent('--unack', 'c2')).out).toBe('no mark on c2\n')
    expect(onDisk().comments[1]!.agentAck).toBeUndefined()
  })

  test('a new agent reply voids the reviewer mark on the open page', async () => {
    test.setTimeout(60000)
    const page = await open()
    await openThread(page, 'c1')
    await page.click('[data-ack-comment="c1"]')
    await until(() => !!onDisk().comments[0]!.reviewerAck)
    expect((await agent('--reply', 'c1', '--text', 'Also, one reviewer at a time.')).code).toBe(0)
    await page.waitForFunction(
      `document.querySelectorAll('[data-comment="c1"] .msg.agent').length === 2 && document.querySelector('[data-ack-comment="c1"]').getAttribute('aria-pressed') === 'false'`,
      undefined,
      { timeout: 20000 },
    )
    expect((await agent()).out).not.toContain('seen by the reviewer')
  })

  test('a question thread the agent wrote in takes the reviewer mark too', async () => {
    test.setTimeout(60000)
    const page = await open()
    await showQuestions(page)
    await page.click('[data-ack-ask="later"]')
    await until(() => !!onDisk().choices['later']?.reviewerAck)
    expect((await agent()).out).toContain('seen by the reviewer: later')
    await page.waitForFunction(
      `document.querySelector('[data-ack-ask="later"]').getAttribute('aria-pressed') === 'true'`,
    )
    // The agent can mark that thread too.
    expect((await agent('--ack', 'later')).out).toBe('seen later\n')
  })

  test('the header counts threads not seen, steps to them, and a reply or a mark clears the count', async () => {
    test.setTimeout(60000)
    const page = await open()
    // c1 and the question thread: the agent wrote last, no mark, no answer.
    await page.waitForFunction(
      `document.querySelector('#unseen').textContent === '2 not marked seen'`,
    )
    await openThread(page, 'c1')
    await page.click('[data-ack-comment="c1"]')
    await page.waitForFunction(
      `document.querySelector('#unseen').textContent === '1 not marked seen'`,
    )
    await showQuestions(page)
    await page.fill('[data-reply-ask="later"] textarea', 'Thanks, I mean a date.')
    await page.press('[data-reply-ask="later"] textarea', 'Enter')
    await page.waitForFunction(`document.querySelector('#unseen').hidden`)
    // An agent reply to c1 voids the mark and the count returns.
    expect((await agent('--reply', 'c1', '--text', 'More.')).code).toBe(0)
    await page.waitForFunction(
      `document.querySelector('#unseen').textContent === '1 not marked seen'`,
      undefined,
      {
        timeout: 20000,
      },
    )
    await pressIn(page, '#unseen')
    await page.waitForFunction(
      `document.querySelector('[data-comment="c1"]').classList.contains('flash')`,
    )
  })

  test('the reviewer replying clears their own mark', async () => {
    test.setTimeout(60000)
    const page = await open()
    await openThread(page, 'c1')
    await page.click('[data-ack-comment="c1"]')
    await until(() => !!onDisk().comments[0]!.reviewerAck)
    await page.fill('[data-reply-comment="c1"] textarea', 'Still, one thing.')
    await page.press('[data-reply-comment="c1"] textarea', 'Enter')
    await until(() => onDisk().comments[0]!.replies?.length === 2)
    expect(onDisk().comments[0]!.reviewerAck).toBeUndefined()
    expect(await text(page, '[data-ack-comment="c1"]')).toBe('Mark seen')
  })

  test('a page save that conflicts with the agent mark keeps both', async () => {
    test.setTimeout(60000)
    const page = await open()
    // Hold the page's save so the agent's mark lands first and the save is based on an old version.
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    await page.route('**/a/ack', async (route) => {
      if (route.request().method() === 'PUT') await held
      await route.continue()
    })
    await openThread(page, 'c1')
    await page.click('[data-ack-comment="c1"]')
    expect((await agent('--ack', 'c2')).code).toBe(0)
    await until(() => !!onDisk().comments[1]!.agentAck)
    release()
    await until(() => !!onDisk().comments[0]!.reviewerAck)
    expect(onDisk().comments[1]!.agentAck).toBeTruthy()
    await page.waitForFunction(
      `(document.querySelector('[data-comment="c2"] .pending-text') || {}).textContent === 'Seen by the agent'`,
      undefined,
      { timeout: 20000 },
    )
  })

  test('after the verdict the page says what further edits do', async () => {
    test.setTimeout(60000)
    const page = await open()
    const hidden = () => page.evaluate<boolean>(`document.querySelector('#verdict-note').hidden`)
    expect(await hidden()).toBe(true)
    await pressIn(page, '#finish')
    await page.click('#finish-changes')
    await page.waitForFunction(`!document.querySelector('#verdict-chip').hidden`)
    expect(await hidden()).toBe(false)
    expect(await text(page, '#verdict-note')).toBe(
      'Review finished. Edits are kept for the next round.',
    )
    // An edit after the verdict is kept in the file; the verdict stands until the agent starts the round.
    await page.evaluate(`document.querySelector('input[value="db"]').click()`)
    await until(() => onDisk().choices['store']?.selected[0] === 'db')
    expect(onDisk().verdict).toBe('changes-requested')
    expect((await agent('--new-round')).out).toBe('new round ack\n')
    await page.waitForFunction(`document.querySelector('#verdict-note').hidden`, undefined, {
      timeout: 20000,
    })
    expect(onDisk().choices['store']!.selected).toEqual(['db'])
  })
})
