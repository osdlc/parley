/**
 * The change log in a real browser: a page behind by one change fetches that change and nothing
 * else, a restarted server is picked up without a reload, a log the server no longer has is a full
 * resync, and a second `parley serve` for a folder reuses the first. Runs under `@playwright/test`;
 * a missing Chromium fails the run.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { folderKey, logsDir } from '../src/lib/answers-file.ts'
import { cspSafe } from './csp-wait.ts'
import { NODE_TS } from './node-ts.ts'
import { showQuestions } from './panes.ts'

interface Seen {
  method: string
  url: string
  body?: Record<string, any>
}
interface Page {
  goto(url: string): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  inputValue(selector: string): Promise<string>
  evaluate(expr: string): Promise<unknown>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  on(
    event: 'response',
    cb: (r: {
      request(): { method(): string }
      url(): string
      json(): Promise<Record<string, any>>
    }) => void,
  ): void
}
interface Routes {
  route(
    url: string,
    h: (r: {
      request(): { method(): string; headers(): Record<string, string> }
      continue(): Promise<void>
      fetch(): Promise<unknown>
      abort(): Promise<void>
    }) => Promise<void>,
  ): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')
let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-22',
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    { type: 'question', id: 'asks', questions: [{ id: 'why', kind: 'text', prompt: 'Why?' }] },
  ],
}
const NOTE = '[data-question-note="why"]'
const SAVED = `document.querySelector('#persist').textContent === 'saved to server'`
const sent = '2026-10-22T00:00:00.000Z'
const agentSays = (text: string) =>
  `[...document.querySelectorAll('.msg.agent .text')].some((e) => e.textContent === '${text}')`

/** Fake a hidden or shown tab: headless Chromium reports every page visible. */
const setVisible = (page: Page, on: boolean) =>
  page.evaluate(`(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${on ? 'visible' : 'hidden'}' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${!on} });
    document.dispatchEvent(new Event('visibilitychange'));
  })()`)

const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100))
    try {
      if (ok()) return
    } catch {}
  throw new Error('timed out')
}

/** Run the CLI and wait for it to exit. */
function cli(cwd: string, ...args: string[]): Promise<{ code: number | null; out: string }> {
  return new Promise((done) => {
    // Without NO_COLOR: beside Playwright's FORCE_COLOR it makes node warn on stderr, and the
    // warning could arrive before the JSON line a test reads first.
    const { NO_COLOR: _, ...env } = process.env
    const c = spawn(process.execPath, [...NODE_TS, ENTRY, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    c.stdout.on('data', (d) => (out += d))
    c.stderr.on('data', (d) => (out += d))
    c.on('exit', (code) => done({ code, out }))
  })
}

/** What the page asks the server for from now on, with the body of each log response. */
function watch(page: Page): Seen[] {
  const seen: Seen[] = []
  page.on('response', (r) => {
    const s: Seen = {
      method: r.request().method(),
      url: new URL(r.url()).pathname + new URL(r.url()).search,
    }
    seen.push(s)
    if (s.url.startsWith('/log/'))
      void r.json().then(
        (b) => (s.body = b),
        () => {},
      )
  })
  return seen
}

test.describe('the change log in the page', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  const answersFile = join('demo.answers.json')
  const onDisk = () => JSON.parse(readFileSync(join(dir, answersFile), 'utf8')) as Answers

  test.beforeEach(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-eventlog-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    writeFileSync(
      join(dir, answersFile),
      JSON.stringify({
        ...emptyAnswers('demo'),
        comments: [{ id: 'c1', node: 'intro', text: 'Is this right?', at: sent, sent }],
      }),
    )
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterEach(async () => {
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })
  test.afterAll(async () => {
    await browser?.close()
  })

  test('two pages and a CLI reply: the page that was behind fetches one op, not the answers or the document', async () => {
    test.setTimeout(60000)
    const one = cspSafe(await browser!.newPage())
    const two = cspSafe(await browser!.newPage())
    for (const p of [one, two]) {
      await p.goto(`http://127.0.0.1:${port}/d/demo`)
      await showQuestions(p)
      await p.waitForFunction(SAVED)
    }
    const seen = watch(two)

    const r = await cli(base, 'answers', 'demo', dir, '--reply', 'c1', '--text', 'From the CLI')
    expect(r.code).toBe(0)
    await two.waitForFunction(agentSays('From the CLI'), undefined, { timeout: 15000 })

    // Page one types an answer; page two comes to show it.
    await one.fill(NOTE, 'typed on one')
    await until(() => onDisk().choices.why?.note === 'typed on one')
    await two.waitForFunction(
      `document.querySelector('${NOTE}').value === 'typed on one'`,
      undefined,
      {
        timeout: 15000,
      },
    )
    await sleep(500)

    // The stream opening once more may fetch an empty delta; the two changes arrive one op each.
    const logs = seen.filter((s) => s.url.startsWith('/log/demo?after='))
    expect(logs.every((l) => l.body?.reset === undefined)).toBe(true)
    expect(logs.map((l) => l.body?.ops.length).filter(Boolean)).toEqual([1, 1])
    expect(seen.filter((s) => s.url === '/a/demo' || s.url.startsWith('/d/demo'))).toEqual([])
  })

  test("a restarted server is picked up without a reload, from the page's cursor", async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(SAVED)
    await page.evaluate('window.__same = 1')
    const seen = watch(page)
    const logId = (await fetch(`http://127.0.0.1:${port}/a/demo`)).headers.get('parley-log')

    await server.close()
    const a = onDisk()
    a.comments[0]!.replies = [{ id: 'm7', from: 'agent', text: 'While you were away.', at: sent }]
    writeFileSync(join(dir, answersFile), JSON.stringify(a))
    server = startServer({ dir, port, root: base })
    await server.ready

    await page.waitForFunction(agentSays('While you were away.'), undefined, { timeout: 15000 })
    expect(await page.evaluate('window.__same')).toBe(1)
    const logs = seen.filter((s) => s.url.startsWith('/log/demo?after='))
    // The edit made while the server was down is the one op the page fetched, under the same log.
    const withOps = logs.filter((l) => l.body?.ops?.length)
    expect(withOps.map((l) => l.body!.ops.length)).toEqual([1])
    expect(withOps[0]!.body!.log).toBe(logId)
    // The same build serves the same page: only the answers moved.
    expect(seen.filter((s) => s.url === '/a/demo' || s.url.startsWith('/d/demo'))).toEqual([])
  })

  test('a server that lost its log sends a reset, and the page starts again from the answers', async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(SAVED)
    await page.evaluate('window.__same = 1')
    const seen = watch(page)
    const was = (await fetch(`http://127.0.0.1:${port}/a/demo`)).headers.get('parley-log')

    await server.close()
    // Only this folder's log: the state directory is shared by every spec running in parallel.
    rmSync(join(logsDir(), folderKey(dir)), { recursive: true, force: true })
    const a = onDisk()
    a.comments[0]!.replies = [
      { id: 'm8', from: 'agent', text: 'After the log was lost.', at: sent },
    ]
    writeFileSync(join(dir, answersFile), JSON.stringify(a))
    server = startServer({ dir, port, root: base })
    await server.ready

    await page.waitForFunction(agentSays('After the log was lost.'), undefined, { timeout: 15000 })
    expect(await page.evaluate('window.__same')).toBe(1)
    await until(() => seen.some((s) => s.body?.reset === true))
    // A new log id, not a cursor ahead of the old one.
    expect(seen.find((s) => s.body?.reset)!.body!.log).not.toBe(was)
  })

  test('a hidden page that missed three changes fetches them as one delta, not the answers or the document', async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(SAVED)
    await sleep(500)
    await setVisible(page, false)
    for (const t of ['one', 'two', 'three'])
      expect((await cli(base, 'answers', 'demo', dir, '--reply', 'c1', '--text', t)).code).toBe(0)
    const seen = watch(page)
    await setVisible(page, true)
    await page.waitForFunction(agentSays('three'), undefined, { timeout: 15000 })
    for (const t of ['one', 'two']) await page.waitForFunction(agentSays(t))
    await sleep(300)
    const logs = seen.filter((s) => s.url.startsWith('/log/demo?after='))
    // The stream opening may add an empty delta; the three changes arrive in one.
    // (Showing the tab starts the stream and a catch-up together, so the delta can be fetched twice.)
    expect(logs.every((l) => !l.body?.reset)).toBe(true)
    expect(new Set(logs.flatMap((l) => l.body!.ops.map((o: { seq: number }) => o.seq))).size).toBe(
      3,
    )
    expect(Math.max(...logs.map((l) => l.body!.ops.length))).toBe(3)
    expect(seen.filter((s) => s.url === '/a/demo' || s.url.startsWith('/d/demo'))).toEqual([])
  })

  test('a page behind the kept ops gets a reset and the full answers, with no reload', async () => {
    test.setTimeout(60000)
    await server.close()
    server = startServer({ dir, port, root: base, logKeep: 2 })
    await server.ready
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(SAVED)
    await sleep(500)
    await page.evaluate('window.__same = 1')
    await setVisible(page, false)
    // Six changes against room for two to four: the page's cursor is older than the log.
    for (let i = 1; i <= 6; i++)
      expect(
        (await cli(base, 'answers', 'demo', dir, '--reply', 'c1', '--text', `r${i}`)).code,
      ).toBe(0)
    const seen = watch(page)
    await setVisible(page, true)
    await page.waitForFunction(agentSays('r6'), undefined, { timeout: 15000 })
    await page.waitForFunction(agentSays('r1'))
    expect(await page.evaluate('window.__same')).toBe(1)
    await until(() => seen.some((s) => s.body?.reset === true && s.body.state))
  })

  test('a save sent again after a lost reply is stored once', async () => {
    test.setTimeout(60000)
    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(SAVED)
    await sleep(500)
    // The first PUT reaches the server, but its reply is lost.
    let lost = 0
    const puts: (string | undefined)[] = []
    await (page as unknown as Routes).route('**/a/demo', async (route) => {
      if (route.request().method() !== 'PUT') return route.continue()
      puts.push(route.request().headers()['parley-cid'])
      if (lost++ === 0) {
        await route.fetch()
        return route.abort()
      }
      return route.continue()
    })
    await page.fill(NOTE, 'typed once')
    await page.waitForFunction(SAVED, undefined, { timeout: 30000 })
    await until(() => puts.length >= 2)
    expect(puts[0]).toBeTruthy()
    expect(puts[1]).toBe(puts[0])
    expect(onDisk().choices.why?.note).toBe('typed once')
    const { ops } = (await (await fetch(`http://127.0.0.1:${port}/log/demo?after=0`)).json()) as {
      ops: { lane: string; op: { m?: { choices?: Record<string, unknown> } } }[]
    }
    expect(ops.filter((o) => o.lane === 'ans' && o.op.m?.choices?.why)).toHaveLength(1)
  })

  test('the CLI sends the same cid on every try, so a resent change is stored once', async () => {
    const first = await cli(
      base,
      'answers',
      'demo',
      dir,
      '--reply',
      'c1',
      '--text',
      'only once',
      '--id',
      'fixed-id',
    )
    const again = await cli(
      base,
      'answers',
      'demo',
      dir,
      '--reply',
      'c1',
      '--text',
      'only once',
      '--id',
      'fixed-id',
    )
    expect([first.code, again.code]).toEqual([0, 0])
    expect(onDisk().comments[0]!.replies).toHaveLength(1)
  })
})

test('a second serve for a folder reuses the first, and status lists one server', async () => {
  test.setTimeout(60000)
  const base = mkdtempSync(join(tmpdir(), 'parley-reuse-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  const first = spawn(
    process.execPath,
    [...NODE_TS, ENTRY, 'serve', dir, '--port', '0', '--json'],
    {
      cwd: base,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  try {
    let out = ''
    first.stdout.on('data', (d) => (out += d))
    await until(() => out.includes('\n'))
    const url = JSON.parse(out.split('\n')[0]!).url as string

    const second = await cli(base, 'serve', dir, '--json')
    expect(second.code).toBe(0)
    const j = JSON.parse(second.out.split('\n')[0]!)
    expect([j.reused, j.url]).toEqual([true, url])

    const status = JSON.parse((await cli(base, 'status', dir, '--json')).out.split('\n')[0]!)
    expect(status.servers).toHaveLength(1)
    // The reused server is the one that serves the page.
    expect((await fetch(new URL('/d/demo', url))).status).toBe(200)
  } finally {
    first.kill()
    rmSync(base, { recursive: true, force: true })
  }
})
