/**
 * The server's `/events` stream: an event only when a file's content changed, at once after the
 * server's own write, and from the stat poll when the file watcher says nothing; a document left
 * not JSON is announced after a while. The stream and `GET /a` say whether a listener waits on a
 * document, and `GET /a` says why a save would be refused and which file to fix.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { connect } from 'node:net'
import { hostname, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { startServer, type ServeOptions, type Server } from '../src/commands/serve.ts'
import { folderKey, serversDir } from '../src/lib/answers-file.ts'
import { listeningDocs, startHeartbeat } from '../src/lib/listener.ts'

const DOC = { id: 'demo', title: 'Demo', created: '2026-10-11', blocks: [] }
const ANSWERS = { doc: 'demo', updated: 't', verdict: 'reviewing', comments: [], choices: {} }

let base: string
let dir: string
let server: Server | undefined
const streams: AbortController[] = []
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'parley-events-'))
  dir = base
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
})
afterEach(async () => {
  for (const s of streams.splice(0)) s.abort()
  await server?.close()
  server = undefined
  rmSync(base, { recursive: true, force: true })
})

async function serve(
  watch?: ServeOptions['watch'],
  program?: ServeOptions['program'],
): Promise<number> {
  server = startServer({ dir, port: 0, root: base, watch, program })
  return server.ready
}

/** The folders the events seen so far named. */
const folders = new Set<unknown>()
/** Subscribe to `/events`; the returned list fills as file events arrive (with `all`, listener events too). */
async function subscribe(
  port: number,
  all = false,
): Promise<{ kind: string; id?: string; on?: string[] }[]> {
  const ctrl = new AbortController()
  streams.push(ctrl)
  const res = await fetch(`http://127.0.0.1:${port}/events`, { signal: ctrl.signal })
  const events: { kind: string; id?: string; on?: string[] }[] = []
  const reader = res.body!.getReader()
  const text = new TextDecoder()
  void (async () => {
    let buf = ''
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return
        buf += text.decode(value, { stream: true })
        for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
          const chunk = buf.slice(0, i)
          if (!chunk.startsWith('data: ')) continue
          // seq is checked in event-log.test.ts, and the folder below; these tests are about which events come.
          const { seq: _seq, log: _log, folder, ...e } = JSON.parse(chunk.slice(6))
          folders.add(folder)
          if (all || e.kind !== 'listeners') events.push(e)
        }
      }
    } catch {
      // aborted at the end of the test
    }
  })()
  return events
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const until = async (ok: () => boolean, ms = 10000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (ok()) return
  throw new Error('timed out')
}

test('no event for a file written before the server started, nor for a rewrite with the same content', async () => {
  const port = await serve({ pollMs: 200 })
  const events = await subscribe(port)
  await sleep(2500)
  expect(events).toEqual([])
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  await sleep(1500)
  expect(events).toEqual([])
})

test('an event for a real change, and one for a removal', async () => {
  const port = await serve({ pollMs: 200 })
  const events = await subscribe(port)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...DOC, title: 'Changed' }))
  await until(() => events.length > 0)
  expect(events).toEqual([{ kind: 'doc', id: 'demo' }])
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(ANSWERS))
  await until(() => events.length > 1)
  rmSync(join(dir, 'demo.answers.json'))
  await until(() => events.length > 2)
  await sleep(800)
  expect(events.slice(1)).toEqual([
    { kind: 'answers', id: 'demo' },
    { kind: 'answers', id: 'demo' },
  ])
})

/** The version of the answers the server holds now, which a save must name. */
const version = async (port: number) =>
  String((await fetch(`http://127.0.0.1:${port}/a/demo`)).headers.get('etag'))

test('every connected client gets an answers event right after a PUT, with no watcher or poll', async () => {
  const port = await serve({ fsWatch: false, pollMs: 60_000 })
  const [a, b] = [await subscribe(port), await subscribe(port)]
  const r = await fetch(`http://127.0.0.1:${port}/a/demo`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'if-match': await version(port) },
    body: JSON.stringify(ANSWERS),
  })
  expect(r.status).toBe(200)
  await until(() => a.length > 0 && b.length > 0, 3000)
  expect(a).toEqual([{ kind: 'answers', id: 'demo' }])
  expect(b).toEqual([{ kind: 'answers', id: 'demo' }])
})

test('the stat poll delivers a change when the watcher stays silent', async () => {
  const port = await serve({ fsWatch: false, pollMs: 100 })
  const events = await subscribe(port)
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(ANSWERS))
  await until(() => events.length > 0, 5000)
  expect(events).toEqual([{ kind: 'answers', id: 'demo' }])
})

test("the watcher's and the poll's later report of the server's own write sends no second event", async () => {
  const port = await serve({ pollMs: 100 })
  const events = await subscribe(port)
  const r = await fetch(`http://127.0.0.1:${port}/a/demo`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'if-match': await version(port) },
    body: JSON.stringify(ANSWERS),
  })
  expect(r.status).toBe(200)
  await until(() => events.length > 0, 3000)
  await sleep(1500)
  expect(events).toEqual([{ kind: 'answers', id: 'demo' }])
})

test('a half-written document is not announced; the finished write is, once', async () => {
  const port = await serve({ pollMs: 100 })
  const events = await subscribe(port)
  writeFileSync(join(dir, 'demo.json'), '{"id":"demo","title":"F","blocks":[')
  await sleep(1000)
  expect(events).toEqual([])
  writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...DOC, title: 'F' }))
  await until(() => events.length > 0, 5000)
  await sleep(800)
  expect(events).toEqual([{ kind: 'doc', id: 'demo' }])
})

test('a document left not JSON is announced once it stays so, and again once it is fixed', async () => {
  const port = await serve({ pollMs: 100 })
  const events = await subscribe(port)
  writeFileSync(join(dir, 'demo.json'), '{"id":"demo","title":"F","blocks":[')
  await until(() => events.length > 0, 5000)
  expect(events).toEqual([{ kind: 'doc', id: 'demo' }])
  writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...DOC, title: 'F' }))
  await until(() => events.length > 1, 5000)
  expect(events).toEqual([
    { kind: 'doc', id: 'demo' },
    { kind: 'doc', id: 'demo' },
  ])
})

test('the stream and GET /a say whether a listener waits on the document', async () => {
  const port = await serve({ pollMs: 60_000 })
  const events = await subscribe(port, true)
  await until(() => events.length > 0, 3000)
  expect(events[0]).toEqual({ kind: 'listeners', on: [] })
  const listening = async () =>
    (await fetch(`http://127.0.0.1:${port}/a/demo`)).headers.get('parley-listening')
  expect(await listening()).toBe('0')
  const beat = startHeartbeat(dir, 'demo')
  await until(() => events.length > 1, 5000)
  expect(events[1]).toEqual({ kind: 'listeners', on: ['demo'] })
  expect(await listening()).toBe('1')
  // A late subscriber hears it at once.
  const late = await subscribe(port, true)
  await until(() => late.length > 0, 3000)
  expect(late[0]).toEqual({ kind: 'listeners', on: ['demo'] })
  beat.stop()
  await until(() => events.length > 2, 5000)
  expect(events[2]).toEqual({ kind: 'listeners', on: [] })
})

test('GET /a names the answers file and says why a save would be refused; the PUT 500 names it too', async () => {
  const port = await serve({ fsWatch: false, pollMs: 60_000 })
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify({ ...ANSWERS, comments: null }))
  const g = await fetch(`http://127.0.0.1:${port}/a/demo`)
  expect(g.status).toBe(200)
  expect(decodeURIComponent(g.headers.get('parley-file')!)).toBe('demo.answers.json')
  expect(decodeURIComponent(g.headers.get('parley-broken')!)).toBe(
    'the answers file is broken: "comments" must be a list of objects',
  )
  const r = await fetch(`http://127.0.0.1:${port}/a/demo`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'if-match': String(g.headers.get('etag')) },
    body: JSON.stringify(ANSWERS),
  })
  expect(r.status).toBe(500)
  expect(await r.text()).toBe('the answers file is broken: "comments" must be a list of objects')
  expect(decodeURIComponent(r.headers.get('parley-file')!)).toBe('demo.answers.json')
  writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(ANSWERS))
  expect((await fetch(`http://127.0.0.1:${port}/a/demo`)).headers.get('parley-broken')).toBeNull()
})

test('a page save while the document cannot be read gets 503 with Retry-After', async () => {
  const port = await serve({ fsWatch: false, pollMs: 60_000 })
  const v = await version(port)
  writeFileSync(join(dir, 'demo.json'), '{"id":"demo","blocks":[')
  const r = await fetch(`http://127.0.0.1:${port}/a/demo`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'if-match': v },
    body: JSON.stringify(ANSWERS),
  })
  expect(r.status).toBe(503)
  expect(r.headers.get('retry-after')).toBe('2')
  expect(await r.text()).toMatch(/^the document demo\.json cannot be read/)
})

test('a listener file: another host is trusted while fresh, a dead pid here is removed, and so is a gone listener of any folder', () => {
  const at = join(dirname(serversDir()), 'listeners')
  mkdirSync(at, { recursive: true })
  const dead = 2 ** 22 + 12345 // above any pid this machine hands out
  const name = (folder: string, id: string) => join(at, `${folderKey(folder)}.${id}.${dead}.json`)
  const other = mkdtempSync(join(tmpdir(), 'parley-other-'))
  writeFileSync(name(dir, 'far'), JSON.stringify({ host: 'another-host' }))
  writeFileSync(name(dir, 'here'), JSON.stringify({ host: hostname() }))
  writeFileSync(name(other, 'gone'), JSON.stringify({ host: hostname() }))
  const old = new Date(Date.now() - 60_000)
  utimesSync(name(other, 'gone'), old, old)
  expect([...listeningDocs(dir)]).toEqual(['far'])
  expect(existsSync(name(dir, 'here'))).toBe(false)
  expect(existsSync(name(other, 'gone'))).toBe(false)
  rmSync(name(dir, 'far'))
  rmSync(other, { recursive: true, force: true })
})

test('a document that cannot be read gets a page that reloads once it changes', async () => {
  const port = await serve({ pollMs: 100 })
  writeFileSync(join(dir, 'demo.json'), '{"id":"demo","blocks":[')
  const r = await fetch(`http://127.0.0.1:${port}/d/demo`)
  expect(r.status).toBe(500)
  expect(r.headers.get('content-type')).toContain('text/html')
  const html = await r.text()
  expect(html).toContain('new EventSource(events)')
  expect(html).toContain('const events = "/events";')
  expect(html).toContain('setInterval')
})

test('a document that does not exist is a 404', async () => {
  const port = await serve({ pollMs: 60_000 })
  const r = await fetch(`http://127.0.0.1:${port}/d/typo`)
  expect(r.status).toBe(404)
})

test('a broken document does not break the page of another; its error page names it', async () => {
  const port = await serve({ pollMs: 60_000 })
  writeFileSync(join(dir, 'other.json'), '{"id":"other","blocks":[')
  const ok = await fetch(`http://127.0.0.1:${port}/d/demo`)
  expect(ok.status).toBe(200)
  expect(await ok.text()).toContain('other (cannot be read)')
  const broken = await fetch(`http://127.0.0.1:${port}/d/other`)
  expect(broken.status).toBe(500)
  const html = await broken.text()
  expect(html).toContain('other cannot be shown yet')
  expect(html).toContain('const id = "other"')
})

test('a PUT whose body is split inside a multibyte character is stored intact', async () => {
  const port = await serve({ fsWatch: false, pollMs: 60_000 })
  const text = '答'.repeat(4)
  const body = Buffer.from(
    JSON.stringify({ ...ANSWERS, notes: { text, at: '2026-10-16T00:00:00.000Z' } }),
  )
  // Cut one byte into the first 答, so the two TCP writes each hold part of it.
  const cut = body.indexOf(Buffer.from('答')) + 1
  const head = `PUT /a/demo HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nIf-Match: ${await version(port)}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`
  const status = await new Promise<string>((resolve, reject) => {
    const sock = connect(port, '127.0.0.1', () => {
      sock.setNoDelay(true)
      sock.write(Buffer.concat([Buffer.from(head), body.subarray(0, cut)]))
      setTimeout(() => sock.write(body.subarray(cut)), 50)
    })
    let reply = ''
    sock.on('data', (c) => (reply += c.toString('latin1')))
    sock.on('end', () => resolve(reply.split('\r\n')[0] ?? ''))
    sock.on('error', reject)
  })
  expect(status).toBe('HTTP/1.1 200 OK')
  const stored = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
  expect(stored.notes.text).toBe(text)
})

test('close() ends every connection, so none can reopen /events on the stopped server', async () => {
  const port = await serve()
  // One connection served a request and is kept alive, one is mid-request when close() runs.
  const open = (head: string) => {
    const s = connect(port, '127.0.0.1')
    let got = ''
    s.on('data', (c) => (got += c))
    // A reset is one way close() ends a connection; unhandled, it fails the run under load.
    s.on('error', () => {})
    const ended = new Promise<void>((done) => s.on('close', () => done()))
    s.write(head)
    return { s, ended, got: () => got }
  }
  const idle = open('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  while (!idle.got().includes('\r\n\r\n')) await sleep(5)
  const busy = open('GET /events HTTP/1.1\r\nHost: 127.0.0.1\r\n')
  await sleep(20)
  await server!.close()
  server = undefined
  for (const c of [idle, busy]) {
    if (!c.s.destroyed) c.s.write('\r\nGET /events HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    await c.ended
  }
  expect(busy.got()).not.toContain('event-stream')
  expect(idle.got().match(/HTTP\/1\.1/g)?.length).toBe(1)
})

test('a page that connects as the listener stops is not left saying it is listening', async () => {
  const port = await serve({ pollMs: 60_000 })
  // Heartbeat on, connect, heartbeat off, all inside one poll: the connect-time answer must be the
  // poll's, so the poll still sees the change to make.
  const beat = startHeartbeat(dir, 'demo')
  const events = await subscribe(port, true)
  await until(() => events.length > 0, 3000)
  beat.stop()
  expect(listeningDocs(dir).has('demo')).toBe(false)
  await until(() => events.at(-1)?.kind === 'listeners' && events.at(-1)?.on?.length === 0, 5000)
})

test('the stream and GET /a say when a newer build is on disk than the server runs', async () => {
  const file = join(dir, 'program.mjs')
  writeFileSync(file, '// 0123456789ab')
  const program = { file, at: statSync(file).mtimeMs, build: '0123456789ab' }
  const port = await serve({ pollMs: 60_000 }, program)
  const old = async () => (await fetch(`http://127.0.0.1:${port}/a/demo`)).headers.get('parley-old')
  const events = await subscribe(port, true)
  await until(() => events.length > 0, 3000)
  expect(events[0]).toEqual({ kind: 'listeners', on: [] })
  expect(await old()).toBe('0')
  writeFileSync(file, '// ba9876543210, longer')
  await until(() => events.length > 1, 5000)
  expect(events[1]).toEqual({ kind: 'listeners', on: [], old: true })
  expect(await old()).toBe('1')
  const late = await subscribe(port, true)
  await until(() => late.length > 0, 3000)
  expect(late[0]).toEqual({ kind: 'listeners', on: [], old: true })
})

test('a folder keeps its id when the server is started again through a link to it', async () => {
  const id = async (at: string) => {
    server = startServer({ dir: at, port: 0, root: base })
    const r = await fetch(`http://127.0.0.1:${await server.ready}/a/demo`)
    await server.close()
    server = undefined
    return r.headers.get('parley-folder')
  }
  const link = join(mkdtempSync(join(tmpdir(), 'parley-link-')), 'docs')
  symlinkSync(dir, link)
  expect(await id(link)).toBe(await id(dir))
})

test('every answer and event names the folder, and a request from a page of another folder gets 412', async () => {
  const port = await serve({ pollMs: 100 })
  const url = `http://127.0.0.1:${port}`
  const got = await fetch(`${url}/a/demo`)
  const folder = got.headers.get('parley-folder')!
  expect(folder).toMatch(/^[0-9a-f]{12}$/)
  for (const path of ['/d/demo', '/log/demo', '/d/missing'])
    expect((await fetch(url + path)).headers.get('parley-folder')).toBe(folder)

  folders.clear()
  const events = await subscribe(port, true)
  const save = (from: string) =>
    fetch(`${url}/a/demo`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'if-match': got.headers.get('etag')!,
        'parley-folder': from,
      },
      body: JSON.stringify({ ...ANSWERS, summary: 'from the page' }),
    })
  const file = join(dir, 'demo.answers.json')
  const before = existsSync(file) && readFileSync(file, 'utf8')
  const refused = await save('another')
  expect([refused.status, refused.headers.get('parley-folder')]).toEqual([412, folder])
  expect(existsSync(file) && readFileSync(file, 'utf8')).toBe(before)
  expect((await save(folder)).status).toBe(200)
  await until(() => events.some((e) => e.kind === 'answers'), 5000)
  expect([...folders]).toEqual([folder])
})
