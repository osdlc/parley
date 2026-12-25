/**
 * The page's reconnect path in a real browser: the server stops, the reviewer edits an answer, and
 * the server restarts on the same port. The edit must reach the answers file beside what the agent
 * wrote meanwhile, a document rewritten meanwhile must update the page with the answer shown as
 * stale, and a save the server refuses while the stream stays open must be retried. Runs under
 * `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { questionHash } from '../src/lib/lifecycle.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { BAR_SAYS, showQuestions } from './panes.ts'

interface Page {
  setViewportSize(size: { width: number; height: number }): Promise<void>
  goto(url: string): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  inputValue(selector: string): Promise<string>
  textContent(selector: string): Promise<string | null>
  reload(): Promise<unknown>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate(fn: string): Promise<unknown>
  on(
    event: 'response',
    cb: (r: { request(): { method(): string }; url(): string; status(): number }) => void,
  ): void
  clock: {
    install(opts: { time: number }): Promise<void>
    pauseAt(time: number): Promise<void>
    runFor(ms: number): Promise<void>
  }
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const WHY = { id: 'why', kind: 'text', prompt: 'Why?' } as const
const doc = (id: string, prompt: string = WHY.prompt, revision = 1): ParleyDoc => ({
  id,
  title: 'Demo',
  created: '2026-10-11',
  revision,
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    { type: 'question', id: 'asks', questions: [{ ...WHY, prompt }] },
  ],
})
const PERSIST = (text: string) => `document.querySelector('#persist').textContent === '${text}'`
const NOTE = '[data-question-note="why"]'

const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100))
    try {
      if (ok()) return
    } catch {}
  throw new Error('timed out')
}

test.describe('a page reconnecting to a restarted server', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  const answersFile = (id = 'demo') => join(dir, `${id}.answers.json`)
  const onDisk = (id = 'demo') => JSON.parse(readFileSync(answersFile(id), 'utf8')) as Answers

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-reconnect-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    for (const id of ['demo', 'rewritten', 'refused', 'backoff', 'large'])
      writeFileSync(join(dir, `${id}.json`), JSON.stringify(doc(id)))
    const sent = '2026-10-11T00:00:00.000Z'
    writeFileSync(
      answersFile(),
      JSON.stringify({
        ...emptyAnswers('demo'),
        comments: [{ id: 'c1', node: 'intro', text: 'Is this right?', at: sent, sent }],
      }),
    )
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('an answer typed while the server is down reaches it on reconnect, beside the agent reply', async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    await page.waitForFunction(BAR_SAYS(''))

    await server.close()
    await page.fill(NOTE, 'typed while offline')
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved in this browser'`,
    )
    // The closed island says so in sight, and its button is described by the state in full.
    await page.waitForFunction(BAR_SAYS('this browser only'))
    expect(
      await page.evaluate(
        `document.querySelector('#island-bar').getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).textContent).join('|')`,
      ),
    ).toContain('saved in this browser')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForFunction(BAR_SAYS('local'))
    await page.setViewportSize({ width: 1280, height: 720 })

    // The agent replies while the page cannot hear it.
    const a = onDisk()
    a.comments[0]!.replies = [
      { id: 'm7', from: 'agent', text: 'Yes, it is.', at: '2026-10-11T00:01:00.000Z' },
    ]
    writeFileSync(answersFile(), JSON.stringify(a))

    server = startServer({ dir, port, root: base })
    await server.ready
    await until(() => onDisk().choices.why?.note === 'typed while offline')
    expect(onDisk().comments[0]!.replies?.map((m) => m.text)).toEqual(['Yes, it is.'])

    // The page kept the edit, went back to the server and picked up the reply.
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    await page.waitForFunction(BAR_SAYS(''))
    await page.waitForFunction(
      `[...document.querySelectorAll('.msg.agent .text')].some((e) => e.textContent === 'Yes, it is.')`,
      undefined,
      { timeout: 15000 },
    )
    expect(await page.inputValue(NOTE)).toBe('typed while offline')

    // Later edits go to the server, and survive a reload.
    await page.fill(NOTE, 'typed after reconnect')
    await until(() => onDisk().choices.why?.note === 'typed after reconnect')
    await page.reload()
    await page.waitForFunction(
      `document.querySelector('${NOTE}').value === 'typed after reconnect'`,
    )
  })

  test('a document rewritten during the outage updates the page after the push, the answer kept and shown stale', async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/rewritten`)
    await showQuestions(page)
    await page.waitForFunction(PERSIST('saved to server'))

    await server.close()
    await page.fill(NOTE, 'answered the old prompt')
    await page.waitForFunction(PERSIST('saved in this browser'))
    writeFileSync(join(dir, 'rewritten.json'), JSON.stringify(doc('rewritten', 'Why, given X?', 2)))

    server = startServer({ dir, port, root: base })
    await server.ready
    await until(() => onDisk('rewritten').choices.why?.note === 'answered the old prompt')
    // The stamp is the version the reviewer answered, not the rewritten question.
    expect(onDisk('rewritten').choices.why?.hash).toBe(questionHash(WHY))
    expect(onDisk('rewritten').choices.why?.revision).toBe(1)

    // The page updates to the new prompt, keeps the answer and marks it stale.
    await page.waitForFunction(
      `document.body.textContent.includes('Why, given X?') && document.querySelector('.q-pill.out-of-date')`,
      undefined,
      { timeout: 15000 },
    )
    expect(await page.inputValue(NOTE)).toBe('answered the old prompt')
  })

  test('a large answer in non-ASCII text saves (over the keepalive limit in bytes, not in characters)', async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/large`)
    await showQuestions(page)
    await page.waitForFunction(PERSIST('saved to server'))
    // 25,000 characters, about 75 KB in UTF-8.
    const text = '答'.repeat(25_000)
    await page.fill(NOTE, text)
    await until(() => onDisk('large').choices.why?.note === text)
    expect(await page.textContent('#persist')).toBe('saved to server')
  })

  test('a save the server refuses while the stream stays open is retried', async () => {
    test.setTimeout(60000)
    const sent = '2026-10-11T00:00:00.000Z'
    const answersBody = (replies: Answers['comments'][number]['replies'] = []) =>
      JSON.stringify({
        ...emptyAnswers('refused'),
        comments: [{ id: 'c1', node: 'intro', text: 'Is this right?', at: sent, sent, replies }],
      })
    writeFileSync(answersFile('refused'), answersBody())
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/refused`)
    await showQuestions(page)
    await page.waitForFunction(PERSIST('saved to server'))

    // A half-written answers file makes the PUT fail with 500; the event stream is unaffected.
    writeFileSync(answersFile('refused'), '{')
    await page.fill(NOTE, 'typed while refused')
    await page.waitForFunction(
      `document.querySelector('#persist').textContent.startsWith('Saved in this browser only. The answers file') && document.querySelector('#persist').textContent.includes('is broken: it is not JSON')`,
    )

    // The agent's write repairs the answers file; no further typing and no dropped stream follow.
    writeFileSync(
      answersFile('refused'),
      answersBody([{ id: 'm8', from: 'agent', text: 'Fixed.', at: '2026-10-11T00:01:00.000Z' }]),
    )
    await until(() => onDisk('refused').choices.why?.note === 'typed while refused')
    expect(onDisk('refused').comments[0]!.replies?.map((m) => m.text)).toEqual(['Fixed.'])
    await page.waitForFunction(PERSIST('saved to server'))
    await page.waitForFunction(
      `[...document.querySelectorAll('.msg.agent .text')].some((e) => e.textContent === 'Fixed.')`,
      undefined,
      { timeout: 15000 },
    )
  })

  test('the retry delay doubles per failed retry up to 30s, and resets once a save gets through', async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    // Page timers run only when the test advances the clock.
    const T0 = Date.parse('2026-10-11T00:00:00Z')
    await page.clock.install({ time: T0 })
    const puts: number[] = []
    page.on('response', (r) => {
      if (r.request().method() === 'PUT' && r.url().endsWith('/a/backoff')) puts.push(r.status())
    })
    await page.goto(`http://127.0.0.1:${port}/d/backoff`)
    await showQuestions(page)
    await page.clock.pauseAt(T0 + 1000)
    const persist = () => page.evaluate(`document.querySelector('#persist').textContent`)
    for (let i = 0; i < 50 && (await persist()) !== 'saved to server'; i++) await sleep(100)
    // The pushes the page has started and finished handling (a finished one has its retry armed).
    const counts = async () =>
      (await page.evaluate(
        `[Number(document.querySelector('#persist').dataset.started || 0), Number(document.querySelector('#persist').dataset.pushes || 0)]`,
      )) as [number, number]
    const handled = async (n: number) => {
      for (const end = Date.now() + 10000; Date.now() < end; await sleep(50))
        if ((await counts())[1] >= n) return
      throw new Error(`the page did not handle PUT ${n}`)
    }
    const settled = async (n: number) => {
      await until(() => puts.length === n, 10000)
      await handled(n)
    }
    // Opening the page writes nothing, so a first edit creates the answers file.
    await page.fill(NOTE, 'first')
    await page.clock.runFor(200)
    await settled(1)
    expect(puts.at(-1)).toBe(200)
    /** No PUT just before `ms`, then exactly one just after it. */
    const nextRetryAfter = async (ms: number) => {
      const n = puts.length
      await page.clock.runFor(ms - 100)
      await sleep(200)
      expect(puts.length).toBe(n)
      await page.clock.runFor(200)
      await settled(n + 1)
    }

    // The answers the page last read, put back below so its next save is not stale.
    const good = readFileSync(answersFile('backoff'), 'utf8')
    writeFileSync(answersFile('backoff'), '{')
    await page.fill(NOTE, 'refused')
    await page.clock.runFor(200)
    await settled(puts.length + 1)
    expect(puts.at(-1)).toBe(500)
    // A second failed save neither postpones the pending retry nor grows the delay.
    await page.clock.runFor(500)
    await page.fill(NOTE, 'refused twice')
    await page.clock.runFor(200)
    await settled(puts.length + 1)
    await nextRetryAfter(1300)
    for (const ms of [4000, 8000, 16000, 30000, 30000]) await nextRetryAfter(ms)
    expect(puts.at(-1)).toBe(500)

    // The answers file is repaired: the next retry gets through and the delay goes back to 2s.
    writeFileSync(answersFile('backoff'), good)
    await nextRetryAfter(30000)
    expect(puts.at(-1)).toBe(200)
    expect(await persist()).toBe('saved to server')
    writeFileSync(answersFile('backoff'), '{')
    await page.fill(NOTE, 'refused again')
    await page.clock.runFor(200)
    await settled(puts.length + 1)
    expect(puts.at(-1)).toBe(500)
    await nextRetryAfter(2000)
  })
})
