/**
 * The server and the CLI take bad input without crashing: malformed PUT bodies, broken documents
 * on the index, bad flags and ids, and a watcher that errors. Also the LAN token and the page CSP.
 */
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { captureContext } from '@osdlc/cli-tool'

import { main as answersMain } from '../src/commands/answers.ts'
import {
  fileCsp,
  isLoopback,
  main as serveMain,
  pageCsp,
  servedLink,
  startServer,
  type Server,
} from '../src/commands/serve.ts'
import { renderDoc } from '../src/lib/compose.ts'
import { filePage } from '../src/lib/file-view.ts'
import { INDEX_SCRIPT } from '../src/lib/index-page.ts'
import { safeWatch, watchFolder } from '../src/lib/watch.ts'

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [{ type: 'prose', id: 'p1', text: 'hi' }],
  questions: [
    {
      id: 'q1',
      prompt: 'Pick',
      kind: 'single',
      options: [
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B' },
      ],
    },
  ],
}
const ANSWERS = { doc: 'demo', updated: 't', verdict: 'reviewing', comments: [], choices: {} }

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-input-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}
const call = (
  port: number,
  method: string,
  path: string,
  body?: string,
  headers: Record<string, string> = {},
) =>
  new Promise<Reply>((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let b = ''
      res.on('data', (c) => (b += c))
      res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: b }))
    })
    req.on('error', fail)
    req.end(body)
  })

/** A save as the page sends it: based on the version the server holds now. */
const save = async (port: number, path: string, body: string) => {
  const version = (await call(port, 'GET', path)).headers.etag as string
  return call(port, 'PUT', path, body, { 'if-match': version })
}

describe('the server', () => {
  let server: Server
  let port = 0
  beforeAll(async () => {
    server = startServer({ dir, port: 0, root: dir })
    port = await server.ready
  })
  afterAll(() => server.close())
  const put = (body: unknown) => save(port, '/a/demo', JSON.stringify(body))

  test('a PUT body that is not an answers file is 400 and changes nothing', async () => {
    expect((await put(ANSWERS)).status).toBe(200)
    const before = readFileSync(join(dir, 'demo.answers.json'), 'utf8')
    for (const bad of [
      null,
      [],
      'text',
      { doc: 'demo' },
      { ...ANSWERS, comments: {} },
      { ...ANSWERS, verdict: 'done' },
      { ...ANSWERS, choices: { q1: { at: 'x' } } },
      { ...ANSWERS, choices: { q1: { selected: [1], at: 'x' } } },
      { ...ANSWERS, choices: [] },
      { ...ANSWERS, comments: [{ id: 'c1', node: 'p1', text: 1, at: 't' }] },
      { ...ANSWERS, comments: [{ id: 'c1', node: 'p1', text: 'x', at: 't', replies: [{}] }] },
      { ...ANSWERS, summary: 5 },
      { ...ANSWERS, updated: 5 },
    ]) {
      const r = await put(bad)
      expect(r.status).toBe(400)
      expect(r.body).toMatch(/^not an answers file/)
    }
    expect(readFileSync(join(dir, 'demo.answers.json'), 'utf8')).toBe(before)
    expect((await call(port, 'GET', '/')).status).toBe(200)
  })
  test('a PUT with optional fields set to null is accepted', async () => {
    const r = await put({
      ...ANSWERS,
      summary: null,
      choices: { q1: { selected: ['a'], at: 't', note: null } },
    })
    expect(r.status).toBe(200)
  })

  test('the index lists an unreadable document instead of failing, and skips JSON with no blocks', async () => {
    writeFileSync(join(dir, 'half.json'), '{"id":"half","blocks":[')
    writeFileSync(join(dir, 'bare.json'), '{"id":"bare","title":"B","created":"2026-10-11"}')
    try {
      const r = await call(port, 'GET', '/')
      expect(r.status).toBe(200)
      expect(r.body).toContain('half (cannot be read)')
      // No `blocks` array: not a parley document, so not listed at all.
      expect(r.body).not.toContain('bare')
      expect(r.body).toContain('Demo')
    } finally {
      rmSync(join(dir, 'half.json'))
      rmSync(join(dir, 'bare.json'))
    }
  })
  test('the index survives an answers file status or choice named after an Object.prototype key', async () => {
    writeFileSync(
      join(dir, 'demo.answers.json'),
      JSON.stringify({ ...ANSWERS, status: 'constructor', choices: {} }),
    )
    writeFileSync(join(dir, 'odd.json'), JSON.stringify({ ...DOC, id: 'odd', title: 'Odd' }))
    writeFileSync(
      join(dir, 'odd.answers.json'),
      JSON.stringify({ ...ANSWERS, doc: 'odd', status: '"><b id=pwn>' }),
    )
    writeFileSync(
      join(dir, 'proto.json'),
      JSON.stringify({
        ...DOC,
        id: 'proto',
        questions: [{ ...DOC.questions[0], id: 'constructor' }],
      }),
    )
    try {
      const r = await call(port, 'GET', '/')
      expect(r.status).toBe(200)
      expect(r.body).toContain('Demo')
      expect(r.body).not.toContain('cannot be read')
      // An unknown status is never printed; each document waits on the reviewer.
      expect(r.body).not.toContain('constructor')
      expect(r.body).not.toContain('pwn')
      expect(r.body.match(/st-you">Waiting for you/g)?.length).toBe(3)
    } finally {
      rmSync(join(dir, 'odd.json'))
      rmSync(join(dir, 'odd.answers.json'))
      rmSync(join(dir, 'proto.json'))
      writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(ANSWERS))
    }
  })

  test('a page carries a CSP that allows only the shell scripts by hash', async () => {
    const r = await call(port, 'GET', '/d/demo')
    expect(r.status).toBe(200)
    const csp = String(r.headers['content-security-policy'])
    expect(csp).toBe(pageCsp())
    expect(csp).toMatch(/^script-src 'sha256-[^']+' /)
    expect(csp).not.toContain('unsafe-inline')
    expect(csp).toContain("object-src 'none'")
  })
  test('the index and a file page run only their own script', async () => {
    const hashOf = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`
    const index = await call(port, 'GET', '/')
    const own = [...index.body.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
    expect(own).toEqual([INDEX_SCRIPT])
    expect(index.headers['content-security-policy']).toBe(
      `script-src ${hashOf(INDEX_SCRIPT)}; object-src 'none'; base-uri 'none'`,
    )
    const csp = fileCsp()
    expect(csp).toMatch(/^script-src 'sha256-[^']+' 'sha256-[^']+'; object-src 'none'/)
    for (const rel of ['a.md', 'a.ts']) {
      const html = filePage(rel, '# T\n[[x]]')
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
      expect(scripts.length).toBe(1)
      expect(csp).toContain(hashOf(scripts[0]!))
      expect(html).not.toContain('javascript:')
    }
  })
  test('the error page for an unrenderable document runs its script by nonce', async () => {
    writeFileSync(join(dir, 'broken.json'), '{"id":"broken","blocks":[')
    try {
      const r = await call(port, 'GET', '/d/broken')
      expect(r.status).toBe(500)
      const nonce = /<script nonce="([^"]+)">/.exec(r.body)?.[1]
      expect(nonce).toBeDefined()
      expect(r.headers['content-security-policy']).toContain(`'nonce-${nonce}'`)
    } finally {
      rmSync(join(dir, 'broken.json'))
    }
  })
})

describe('the page CSP', () => {
  const hashOf = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`
  const scripts = (html: string) =>
    [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
      .filter(([, attrs = '']) => !/type=["']?application\/json/i.test(attrs))
      .map(([, , body = '']) => body)
  test('every script in every example page is allowed by the policy', () => {
    const root = join(import.meta.dirname, '../examples')
    const docs = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('.json'),
    )
    expect(docs.length).toBeGreaterThan(0)
    const policy = pageCsp()
    for (const f of docs) {
      const doc = JSON.parse(readFileSync(join(root, f), 'utf8'))
      const html = renderDoc(doc, [], { storybook: 'http://localhost:6006' })
      for (const s of scripts(html)) expect(policy).toContain(hashOf(s))
    }
  })
  test('a script a document smuggles in has no matching hash', () => {
    expect(pageCsp()).not.toContain(hashOf('alert(1)'))
  })
})

describe('the LAN token', () => {
  let server: Server
  let port = 0
  beforeAll(async () => {
    server = startServer({ dir, port: 0, root: dir, token: 'tok-123' })
    port = await server.ready
  })
  afterAll(() => server.close())

  test('loopback needs no token; any other host gets one', () => {
    for (const h of ['127.0.0.1', '127.1.2.3', 'localhost', '::1', '[::1]'])
      expect(isLoopback(h)).toBe(true)
    for (const h of ['0.0.0.0', '::', '192.168.1.5', 'example.local'])
      expect(isLoopback(h)).toBe(false)
    const s = startServer({ dir, port: 0, root: dir, host: '127.0.0.1' })
    expect(s.token).toBeUndefined()
    void s.close()
  })
  test('a request without the token is 401', async () => {
    for (const path of ['/', '/d/demo', '/a/demo', '/events', '/f/x', '/x/a.png', '/server'])
      expect((await call(port, 'GET', path)).status).toBe(401)
    expect((await call(port, 'GET', '/?t=wrong')).status).toBe(401)
    expect((await call(port, 'PUT', '/a/demo', JSON.stringify(ANSWERS))).status).toBe(401)
  })
  test("the link's token sets a cookie and redirects without it; the cookie then serves", async () => {
    const first = await call(port, 'GET', '/d/demo?t=tok-123&x=1')
    expect(first.status).toBe(302)
    expect(first.headers.location).toBe('/d/demo?x=1')
    const cookie = String(first.headers['set-cookie']).split(';')[0]!
    expect(cookie).toBe(`parley-${port}=tok-123`)
    expect(String(first.headers['set-cookie'])).toContain('HttpOnly')
    expect(String(first.headers['set-cookie'])).toContain('SameSite=Lax')
    expect((await call(port, 'GET', '/d/demo', undefined, { cookie })).status).toBe(200)
    expect((await call(port, 'GET', '/', undefined, { cookie: `a=b; ${cookie}` })).status).toBe(200)
    expect(
      (await call(port, 'GET', '/', undefined, { cookie: `parley-${port}=nope` })).status,
    ).toBe(401)
  })
  test('the redirect never leaves the server', async () => {
    for (const path of [
      '/.//evil.com/?t=tok-123',
      '//evil.com/?t=tok-123',
      '/./\\evil.com?t=tok-123',
    ]) {
      const r = await call(port, 'GET', path)
      expect(r.status).toBe(302)
      expect(String(r.headers.location)).toMatch(/^\/(?![/\\])/)
    }
  })
  test('a PUT may carry the token in the query', async () => {
    const cookie = `parley-${port}=tok-123`
    const version = (await call(port, 'GET', '/a/demo', undefined, { cookie })).headers.etag
    const r = await call(port, 'PUT', '/a/demo?t=tok-123', JSON.stringify(ANSWERS), {
      'if-match': String(version),
    })
    expect(r.status).toBe(200)
  })
  test('the printed link carries the token and brackets an IPv6 host', () => {
    expect(servedLink('0.0.0.0', 4321, 'abc')).toBe('http://<this machine>:4321/?t=abc')
    expect(servedLink('::', 4321, 'abc')).toBe('http://<this machine>:4321/?t=abc')
    expect(servedLink('::1', 4321)).toBe('http://[::1]:4321/')
    expect(servedLink('fe80::1', 80, 'x')).toBe('http://[fe80::1]:80/?t=x')
    expect(servedLink('127.0.0.1', 4321)).toBe('http://127.0.0.1:4321/')
  })
})

describe('flags and ids', () => {
  test('serve rejects an empty --port', async () => {
    const ctx = captureContext({ cwd: dir })
    expect(await serveMain([dir, '--port', ''], ctx)).toBe(2)
    expect(ctx.io.err).toContain('--port must be a port number')
  })
  test('serve rejects a --storybook that is not an http(s) URL', async () => {
    for (const bad of ['localhost:6006', 'ftp://x.test', 'nope', '']) {
      const ctx = captureContext({ cwd: dir })
      expect(await serveMain([dir, '--storybook', bad, '--port', '0'], ctx)).toBe(2)
      expect(ctx.io.err).toContain('--storybook must be an http(s) URL')
    }
  })
  test('answers rejects a --timeout that is not 1 to 2147483 seconds', async () => {
    for (const t of ['abc', '-5', '0', '', '3000000', 'Infinity']) {
      const ctx = captureContext({ cwd: dir })
      expect(await answersMain(['demo', dir, '--wait', '--timeout', t], ctx)).toBe(2)
      expect(ctx.io.err).toContain('--timeout must be')
    }
  })
  test('answers rejects an id outside the id rule, and fails on a missing document', async () => {
    const nested = join(dir, 'n1', 'n2')
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(nested, 'demo.json'), JSON.stringify(DOC))
    const ctx = captureContext({ cwd: dir })
    expect(await answersMain(['../../escaped', nested, '--new-round'], ctx)).toBe(2)
    expect(existsSync(join(dir, 'escaped.answers.json'))).toBe(false)
    const missing = captureContext({ cwd: dir })
    expect(await answersMain(['nodoc', dir, '--wait'], missing)).toBe(1)
    expect(missing.io.err).toContain('no document nodoc')
  })
})

describe('watcher errors', () => {
  /** A stand-in for fs.watch that the test can make emit `error`. */
  const fakeWatch = () => {
    const made: EventEmitter[] = []
    const fn = () => {
      const w = Object.assign(new EventEmitter(), { close: () => {} })
      made.push(w)
      return w as unknown as FSWatcher
    }
    return { fn, made }
  }
  test('an error event closes the watcher instead of throwing', () => {
    const { fn, made } = fakeWatch()
    let errored = false
    safeWatch(
      dir,
      () => {},
      () => (errored = true),
      fn,
    )
    expect(() => made[0]!.emit('error', new Error('gone'))).not.toThrow()
    expect(errored).toBe(true)
  })
  test('a folder watch re-arms after an error and the poll keeps reporting', async () => {
    const sub = join(dir, 'w')
    mkdirSync(sub)
    const { fn, made } = fakeWatch()
    const seen: string[] = []
    const w = watchFolder(
      sub,
      (f) => f.endsWith('.json'),
      (f) => seen.push(f),
      { pollMs: 30, watch: fn },
    )
    try {
      expect(() => made[0]!.emit('error', new Error('gone'))).not.toThrow()
      writeFileSync(join(sub, 'a.json'), '{}')
      for (const end = Date.now() + 3000; !seen.length && Date.now() < end;) await sleep(20)
      expect(seen).toContain('a.json')
      expect(made.length).toBe(2)
    } finally {
      w.close()
    }
  })
})
