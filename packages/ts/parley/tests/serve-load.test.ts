/**
 * The server's load at `/server` and `/server.json`: the numbers and their shape, CPU and event
 * loop delay over the window since the last sample, the counts of documents, pages and saves, the
 * page's CSP, and that neither names a path, user or host. Both follow the token, the network
 * listener and the mount base as the other routes do.
 */
import { createHash } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir, hostname, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'

import { createHandler, startServer, type Server } from '../src/commands/serve.ts'
import { BUILD_ID, version } from '../src/lib/build-info.ts'
import { INDEX_SCRIPT } from '../src/lib/index-page.ts'
import { showAt } from '../src/lib/load-format.ts'
import { loadMeter, type ServerLoad } from '../src/lib/server-load.ts'
import { SERVER_SCRIPT } from '../src/lib/server-page.ts'

const DOC = { id: 'demo', title: 'Demo', created: '2026-12-29', blocks: [] }

let dir: string
let s: Server
let at: string
const streams: AbortController[] = []
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'parley-load-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  // Other JSON is not a document, and is not counted.
  writeFileSync(join(dir, 'package.json'), '{"name":"x"}')
  s = startServer({ dir, port: 0 })
  at = `http://127.0.0.1:${await s.ready}`
})
afterEach(() => {
  for (const c of streams.splice(0)) c.abort()
})
afterAll(async () => {
  await s.close()
  rmSync(dir, { recursive: true, force: true })
})

const load = async (base = at, init?: RequestInit): Promise<ServerLoad> =>
  (await fetch(`${base}/server.json`, init)).json() as Promise<ServerLoad>

test('/server.json gives every number, each sane', async () => {
  const r = await fetch(`${at}/server.json`)
  expect(r.status).toBe(200)
  expect(r.headers.get('content-type')).toBe('application/json')
  expect(r.headers.get('cache-control')).toBe('no-store')
  const l = (await r.json()) as ServerLoad
  expect(Object.keys(l).sort()).toEqual(['loop', 'machine', 'parley', 'process', 'window'])
  expect(l.parley).toEqual({
    version: version(),
    build: BUILD_ID,
    documents: 1,
    pages: 0,
    saves: 0,
  })
  const p = l.process
  expect(Object.keys(p).sort()).toEqual([
    'cpu',
    'heapTotal',
    'heapUsed',
    'rss',
    'runtime',
    'uptime',
  ])
  for (const n of [p.rss, p.heapUsed, p.heapTotal]) expect(Number.isInteger(n) && n > 0).toBe(true)
  expect(p.rss).toBeGreaterThan(p.heapUsed)
  expect(p.cpu).toBeGreaterThanOrEqual(0)
  expect(p.uptime).toBeGreaterThan(0)
  expect(p.runtime).toBe(`node ${process.versions.node}`)
  const m = l.machine
  expect(m.load).toHaveLength(3)
  for (const n of m.load) expect(n).toBeGreaterThanOrEqual(0)
  expect(m.cpus).toBeGreaterThanOrEqual(1)
  expect(m.free).toBeGreaterThan(0)
  expect(m.free).toBeLessThanOrEqual(m.total)
  const { p50, p99, max } = l.loop
  for (const d of [p50, p99, max]) if (d !== null) expect(d).toBeGreaterThanOrEqual(0)
  if (p50 !== null && p99 !== null) expect([p99 >= p50, max! >= p99]).toEqual([true, true])
  expect(l.window).toBeGreaterThanOrEqual(0)
})

test('CPU and loop delay cover the window since the last sample, at least a second long', async () => {
  const meter = loadMeter()
  try {
    const counts = { documents: 0, pages: 0, saves: 0 }
    meter.read(counts)
    // The monitor counts from its first sample on.
    await sleep(100)
    // Busy for 300 ms of CPU, which also holds up the event loop that long.
    const from = process.cpuUsage()
    for (let used = 0; used < 300_000;) {
      const u = process.cpuUsage(from)
      used = u.user + u.system
    }
    await sleep(1100)
    const l = meter.read(counts)
    expect(l.window).toBeGreaterThanOrEqual(1)
    expect(l.process.cpu).toBeGreaterThan(5)
    // One long wait in 50 samples is under the p99, and is the longest.
    expect(l.loop.max).toBeGreaterThanOrEqual(200)
    expect(l.loop.p50).toBeLessThan(200)
    // A read inside the window gives the last window's numbers again.
    const again = meter.read(counts)
    expect([again.process.cpu, again.window]).toEqual([l.process.cpu, l.window])
  } finally {
    meter.close()
  }
})

test('pages are the open event streams, and saves the answers writes', async () => {
  const ctrl = new AbortController()
  streams.push(ctrl)
  const stream = await fetch(`${at}/events`, { signal: ctrl.signal })
  void stream.body!.getReader().read()
  await expect.poll(async () => (await load()).parley.pages).toBe(1)

  const got = await fetch(`${at}/a/demo`)
  const answers = (await got.json()) as Record<string, unknown>
  const put = (cid: string, etag: string) =>
    fetch(`${at}/a/demo`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': etag, 'parley-cid': cid },
      body: JSON.stringify({ ...answers, verdict: 'reviewing' }),
    })
  const first = await put('c1', got.headers.get('etag')!)
  expect(first.status).toBe(200)
  expect((await load()).parley.saves).toBe(1)
  // The same save sent again is answered and not written, so it is not counted.
  expect((await put('c1', first.headers.get('etag')!)).status).toBe(200)
  expect((await load()).parley.saves).toBe(1)
  // A stale save is refused, and not counted either.
  expect((await put('c2', got.headers.get('etag')!)).status).toBe(409)
  expect((await load()).parley.saves).toBe(1)

  ctrl.abort()
  await expect.poll(async () => (await load()).parley.pages).toBe(0)
})

test('/server shows the same numbers, and runs only its two scripts by hash', async () => {
  const r = await fetch(`${at}/server`)
  expect(r.status).toBe(200)
  expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8')
  const html = await r.text()
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
  expect(scripts).toEqual([INDEX_SCRIPT, SERVER_SCRIPT])
  const hashOf = (x: string) => `'sha256-${createHash('sha256').update(x).digest('base64')}'`
  expect(r.headers.get('content-security-policy')).toBe(
    `script-src ${hashOf(INDEX_SCRIPT)} ${hashOf(SERVER_SCRIPT)}; object-src 'none'; base-uri 'none'`,
  )
  const l = await load()
  for (const [key, f] of [
    ['parley.version', 'text'],
    ['parley.build', 'text'],
    ['parley.documents', 'n'],
    ['machine.cpus', 'n'],
    ['machine.total', 'bytes'],
    ['process.runtime', 'text'],
  ])
    expect(html).toContain(`<span data-k="${key}" data-f="${f}">${showAt(l, key!, f!)}</span>`)
  for (const key of ['process.rss', 'process.cpu', 'machine.load', 'loop.p50', 'loop.max'])
    expect(html).toContain(`data-k="${key}"`)
})

test('neither the page nor the JSON names a path, a user or a host', async () => {
  const words = [dir, realpathSync(dir), homedir(), tmpdir(), hostname(), userInfo().username]
  for (const path of ['/server', '/server.json']) {
    const body = await (await fetch(at + path)).text()
    for (const w of words) expect(body, `${path} names ${w}`).not.toContain(w)
  }
})

test('with a token, both need it, as the other routes do', async () => {
  const own = startServer({ dir, port: 0, token: 'tok-load' })
  try {
    const there = `http://127.0.0.1:${await own.ready}`
    for (const path of ['/server', '/server.json']) {
      expect((await fetch(there + path)).status).toBe(401)
      expect((await fetch(`${there}${path}?t=nope`)).status).toBe(401)
      const first = await fetch(`${there}${path}?t=tok-load`, { redirect: 'manual' })
      expect(first.status).toBe(302)
      const cookie = first.headers.get('set-cookie')!.split(';')[0]!
      expect((await fetch(there + path, { headers: { cookie } })).status).toBe(200)
    }
  } finally {
    await own.close()
  }
})

test('the network listener serves both behind its own token', async () => {
  const lan = await fetch(`${at}/lan?doc=demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  expect(lan.status).toBe(200)
  try {
    const { port, token } = s.lan!
    const there = `http://127.0.0.1:${port}`
    expect((await fetch(`${there}/server.json`)).status).toBe(401)
    const first = await fetch(`${there}/server.json?t=${token}`, { redirect: 'manual' })
    const cookie = first.headers.get('set-cookie')!.split(';')[0]!
    const l = await load(there, { headers: { cookie } })
    expect(l.parley.documents).toBe(1)
    expect((await fetch(`${there}/server`, { headers: { cookie } })).status).toBe(200)
  } finally {
    await fetch(`${at}/lan?doc=demo`, { method: 'DELETE' })
  }
})

test('mounted under a base, the page and its numbers are there, and the index links to it', async () => {
  const h = createHandler({ dir, base: '/parley' })
  const host: HttpServer = createServer((req, res) => {
    if (!h.handle(req, res)) res.writeHead(404).end()
  })
  await new Promise<void>((done) => host.listen(0, '127.0.0.1', done))
  try {
    const there = `http://127.0.0.1:${(host.address() as AddressInfo).port}`
    expect((await load(`${there}/parley`)).parley.documents).toBe(1)
    const page = await (await fetch(`${there}/parley/server`)).text()
    expect(page).toContain('<a class="brand" href="/parley/">')
    const index = await (await fetch(`${there}/parley/`)).text()
    expect(index).toContain('<a href="/parley/server">Server load</a>')
  } finally {
    await h.close()
    await new Promise<void>((done) => host.close(() => done()))
  }
})

test('each number is shown in its unit', () => {
  const l = {
    a: { b: 1536, c: 512, d: 3 * 1024 ** 3 },
    cpu: 12.345,
    ms: 0.5,
    load: [1, 0.5, 0.25],
    none: null,
  }
  expect(showAt(l, 'a.b', 'bytes')).toBe('1.5 KB')
  expect(showAt(l, 'a.c', 'bytes')).toBe('512 B')
  expect(showAt(l, 'a.d', 'bytes')).toBe('3.0 GB')
  expect(showAt(l, 'cpu', 'pct')).toBe('12.3%')
  expect(showAt(l, 'ms', 'ms')).toBe('0.50 ms')
  expect(showAt(l, 'load', 'load')).toBe('1.00 · 0.50 · 0.25')
  expect(showAt(l, 'none', 'ms')).toBe('–')
  expect(showAt(l, 'missing.key', 'n')).toBe('–')
  for (const [secs, shown] of [
    [42.7, '42 s'],
    [312, '5 min 12 s'],
    [3 * 3600 + 240, '3 h 4 min'],
    [2 * 86400 + 3 * 3600, '2 d 3 h'],
  ] as const)
    expect(showAt({ t: secs }, 't', 'time')).toBe(shown)
})
