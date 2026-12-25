/**
 * The server's routes mounted under a path in a host's own HTTP server (`createHandler`): requests
 * outside the path are left to the host, the routes answer under it, the page and its links name
 * it, and the parts that belong to a listener of its own (the server record, network sharing,
 * project files without a named root, and the Host check once a token is set) are off.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server as HttpServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { createHandler, type Handler, type HandlerOptions } from '../src/commands/serve.ts'
import { folderKey, serversDir } from '../src/lib/answers-file.ts'

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [{ id: 'why', type: 'prose', text: 'See [the readme](README.md).' }],
  questions: [{ id: 'go', prompt: 'Ship it?', kind: 'text' }],
}

let dir: string
let handler: Handler | undefined
let host: HttpServer | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-mount-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(dir, 'other.json'), JSON.stringify({ ...DOC, id: 'other', questions: [] }))
  writeFileSync(join(dir, 'README.md'), '# Read me\n')
})
afterEach(async () => {
  await handler?.close()
  handler = undefined
  await new Promise<void>((done) => (host ? host.close(() => done()) : done()))
  host = undefined
  rmSync(dir, { recursive: true, force: true })
})

/** A host server that mounts the routes at `/parley` and answers everything else itself. */
async function mount(opts: Partial<HandlerOptions> = {}): Promise<string> {
  const h = (handler = createHandler({ dir, base: '/parley', ...opts }))
  host = createServer((req, res) => {
    if (!h.handle(req, res)) res.writeHead(200, { 'content-type': 'text/plain' }).end('host')
  })
  await new Promise<void>((done) => host!.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(host.address() as AddressInfo).port}`
}

/** The status of a GET with these headers. `fetch` drops a `host` header, so this uses `request`. */
function status(at: string, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((ok, fail) => {
    const req = request(`${at}${path}`, { headers }, (res) => {
      res.resume()
      res.on('end', () => ok(res.statusCode!))
    })
    req.on('error', fail)
    req.end()
  })
}

test('the base is a path of plain segments, without its trailing slash', async () => {
  for (const [base, want] of [
    ['/parley', '/parley'],
    ['/tools/parley/', '/tools/parley'],
  ] as const) {
    const h = createHandler({ dir, base })
    expect(h.base).toBe(want)
    await h.close()
  }
  for (const bad of ['', '/', 'parley', '/a b', '/a/../b', '//x', '/a?b'])
    expect(() => createHandler({ dir, base: bad }), bad).toThrow(/base must be a path/)
})

test('requests outside the base are left to the host', async () => {
  const at = await mount()
  for (const path of ['/', '/a/demo', '/parleyx', '/other/parley/'])
    expect(await (await fetch(at + path)).text(), path).toBe('host')
})

test('the index and the page link under the base, and the page carries it', async () => {
  const at = await mount()
  for (const index of ['/parley', '/parley/']) {
    const html = await (await fetch(at + index)).text()
    expect(html).toContain('href="/parley/d/demo"')
    expect(html).toContain('<a class="brand" href="/parley/">')
  }
  const page = await fetch(`${at}/parley/d/demo`)
  expect(page.status).toBe(200)
  const html = await page.text()
  expect(html).toContain('"base":"/parley"')
  expect(html).toContain('<option value="/parley/">All documents</option>')
  expect(html).toContain('<option value="/parley/d/other">')
  // A repo link in the prose goes through the mounted /f/.
  expect(html).toContain('href="/parley/f/README.md"')
})

test('answers save and agent replies go through the mounted routes', async () => {
  const at = await mount()
  const got = await fetch(`${at}/parley/a/demo`)
  expect(got.status).toBe(200)
  const answers = (await got.json()) as Record<string, unknown>
  const put = await fetch(`${at}/parley/a/demo`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'if-match': got.headers.get('etag')! },
    body: JSON.stringify({
      ...answers,
      choices: { go: { selected: [], text: 'yes', at: new Date().toISOString() } },
    }),
  })
  expect(put.status).toBe(200)
  const file = join(dir, 'demo.answers.json')
  expect(JSON.parse(readFileSync(file, 'utf8')).choices.go.text).toBe('yes')
  const reply = await fetch(`${at}/parley/a/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'reply', to: 'go', text: 'Shipping.' }),
  })
  expect(reply.status).toBe(200)
  expect(readFileSync(file, 'utf8')).toContain('Shipping.')
  const log = await fetch(`${at}/parley/log/demo?after=0`)
  expect(log.status).toBe(200)
})

test('with a token the host decides which hosts it answers, and no server record is written', async () => {
  const at = await mount({ token: 'secret-token' })
  const headers = { host: 'review.example.test', authorization: 'Bearer secret-token' }
  expect(await status(at, '/parley/a/demo', headers)).toBe(200)
  expect(existsSync(join(serversDir(), `${folderKey(dir)}.json`))).toBe(false)
})

test('without a token only loopback host names are answered', async () => {
  const at = await mount()
  // A DNS-rebinding page names its own host; it must not reach the answers.
  expect(await status(at, '/parley/a/demo', { host: 'review.example.test:3000' })).toBe(403)
  for (const host of ['localhost:3000', '127.0.0.1'])
    expect(await status(at, '/parley/a/demo', { host }), host).toBe(200)
})

test('network sharing is off, and project files need a named root', async () => {
  const at = await mount()
  const lan = await fetch(`${at}/parley/lan?doc=demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  expect(lan.status).toBe(409)
  for (const path of ['/parley/f/README.md', '/parley/w/README', '/parley/resolve?n=README'])
    expect((await fetch(at + path)).status, path).toBe(404)
})

test('listed is false without a named root, even in a git checkout', async () => {
  const git = spawnRunner('git')
  const env = { GIT_CONFIG_GLOBAL: '/dev/null' }
  git.run(['init', '-q'], { cwd: dir, env })
  git.run(['add', 'README.md'], { cwd: dir, env })
  const named = createHandler({ dir, base: '/parley', root: dir })
  expect(named.listed).toBe(true)
  await named.close()
  await mount()
  expect(handler!.listed).toBe(false)
})

test('a token is taken from a bearer header, and the link sets a cookie for the base', async () => {
  const at = await mount({ token: 'secret-token' })
  expect((await fetch(`${at}/parley/a/demo`)).status).toBe(401)
  const bearer = await fetch(`${at}/parley/a/demo`, {
    headers: { authorization: 'Bearer secret-token' },
  })
  expect(bearer.status).toBe(200)
  const link = await fetch(`${at}/parley/d/demo?t=secret-token`, { redirect: 'manual' })
  expect(link.status).toBe(302)
  expect(link.headers.get('location')).toBe('/parley/d/demo')
  // `Path=/parley`, not `/parley/`: a browser then sends the cookie to the index at `/parley` too.
  expect(link.headers.get('set-cookie')).toContain('Path=/parley;')
})

test('a document that cannot be read gets a page that listens under the base', async () => {
  const at = await mount()
  writeFileSync(join(dir, 'other.json'), '{"id":"other","blocks":[')
  const res = await fetch(`${at}/parley/d/other`)
  expect(res.status).toBe(500)
  const html = await res.text()
  expect(html).toContain('other cannot be shown yet')
  expect(html).toContain('const events = "/parley/events"')
})

test('close ends an open event stream and leaves the host serving', async () => {
  const at = await mount()
  // The stream is a client of the routes once its headers arrive.
  const res = await new Promise<IncomingMessage>((ok, fail) => {
    const req = request(`${at}/parley/events`, ok)
    req.on('error', fail)
    req.end()
  })
  expect(res.statusCode).toBe(200)
  const ended = new Promise<void>((ok) => res.on('end', ok))
  res.resume()
  await handler!.close()
  handler = undefined
  await ended
  expect(await (await fetch(`${at}/elsewhere`)).text()).toBe('host')
})
