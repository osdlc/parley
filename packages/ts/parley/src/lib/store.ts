/**
 * The memory store (experimental): documents and answers files held in a server's memory instead
 * of on disk. `parley store` runs the server and prints a `PARLEY_STORE` value; with it set, the
 * commands that read and write documents and answers files (`new`, `get`, `set`, `add`, `remove`,
 * `move`, `apply`, `check`, `answers`) do so through the store, and nothing is written to disk.
 * An agent that is given only the CLI then has no document file to read.
 *
 * Paths stay what the CLI resolves (`<cwd>/docs/parley/<id>.json`); the store keys its files by
 * them. Writes are compare-and-swap on the text's ETag, so the store needs no file locks.
 *
 * The CLI is synchronous, so the client makes its HTTP calls on a worker thread and blocks on
 * `Atomics.wait` until the answer comes back.
 */
import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads'

import { existsSync, readFileSync } from 'node:fs'

import { etag, WriteConflictError, writeCas } from '@osdlc/etag-write'

/** The store the CLI talks to: `PARLEY_STORE`, as `parley store` prints it. */
export function storeUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const v = env.PARLEY_STORE?.trim()
  return v ? v.replace(/\/+$/, '') : undefined
}

export const storeOn = (env: NodeJS.ProcessEnv = process.env): boolean =>
  storeUrl(env) !== undefined

interface Reply {
  status: number
  body: string
  error?: string
}

// The worker runs one request and posts the reply. `fetch` is global in every supported Node.
const WORKER = `
const { workerData } = require('node:worker_threads')
const { url, method, headers, body, flag, port } = workerData
const done = (msg) => { port.postMessage(msg); Atomics.store(flag, 0, 1); Atomics.notify(flag, 0) }
fetch(url, { method, headers, body })
  .then(async (r) => done({ status: r.status, body: await r.text() }))
  .catch((e) => done({ status: 0, body: '', error: String(e && e.message || e) }))
`

const TIMEOUT_MS = 30_000

function request(
  method: 'GET' | 'PUT' | 'DELETE',
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Reply {
  const base = storeUrl()
  if (!base) throw new Error('PARLEY_STORE is not set')
  const url = `${base}/f?path=${encodeURIComponent(path)}`
  const flag = new Int32Array(new SharedArrayBuffer(4))
  const { port1, port2 } = new MessageChannel()
  const worker = new Worker(WORKER, {
    eval: true,
    workerData: { url, method, headers, body, flag, port: port2 },
    transferList: [port2],
  })
  try {
    if (Atomics.wait(flag, 0, 0, TIMEOUT_MS) === 'timed-out')
      throw new Error(`the store at ${base} did not answer within ${TIMEOUT_MS / 1000} s`)
    const msg = receiveMessageOnPort(port1)?.message as Reply | undefined
    if (!msg) throw new Error(`the store at ${base} sent no answer`)
    if (msg.error) throw new Error(`cannot reach the store at ${base}: ${msg.error}`)
    if (msg.status === 401) throw new Error(`the store at ${base} refused the token`)
    return msg
  } finally {
    void worker.terminate()
    port1.close()
  }
}

const enoent = (path: string) =>
  Object.assign(new Error(`ENOENT: no such file in the store, '${path}'`), { code: 'ENOENT' })

/** The file's text, or an ENOENT error, as `readFileSync` would throw. */
export function storeRead(path: string): string {
  const r = request('GET', path)
  if (r.status === 404) throw enoent(path)
  if (r.status !== 200) throw new Error(`the store answered ${r.status} for ${path}: ${r.body}`)
  return r.body
}

export function storeExists(path: string): boolean {
  try {
    storeRead(path)
    return true
  } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return false
    throw e
  }
}

/**
 * Write `text`. `expected` is the ETag (`etag()` of the text it replaces) for a compare-and-swap,
 * `null` to create only (EEXIST when the file is there), or undefined to write whatever is there.
 */
export function storeWrite(path: string, text: string, expected?: string | null): void {
  const headers: Record<string, string> = { 'content-type': 'text/plain; charset=utf-8' }
  if (expected === null) headers['if-none-match'] = '*'
  else if (expected !== undefined) headers['if-match'] = `"${expected}"`
  const r = request('PUT', path, headers, text)
  if (r.status === 200 || r.status === 201) return
  if (r.status === 412) {
    if (expected === null)
      throw Object.assign(new Error(`EEXIST: file already exists in the store, '${path}'`), {
        code: 'EEXIST',
      })
    throw new WriteConflictError(path, 'changed')
  }
  throw new Error(`the store answered ${r.status} for ${path}: ${r.body}`)
}

// ---- what the commands call: the store when it is on, else the file

/** A document or answers file's text: from the store when `PARLEY_STORE` is set, else from disk. */
export function readText(path: string): string {
  return storeOn() ? storeRead(path) : readFileSync(path, 'utf8')
}

/** Whether a document or answers file exists: in the store when it is on, else on disk. */
export function textExists(path: string): boolean {
  return storeOn() ? storeExists(path) : existsSync(path)
}

/** Compare-and-swap write: through the store when it is on, else `writeCas` on disk. */
export function writeTextCas(path: string, text: string, expected: string): void {
  if (storeOn()) storeWrite(path, text, expected)
  else writeCas(path, text, expected)
}

// ---- the server

export interface StoreServer {
  url: string
  server: Server
  files: Map<string, string>
  close(): Promise<void>
}

/**
 * Start a store on loopback. Every request carries the token in its path, so another local user
 * or a web page cannot read it. `GET /<token>/f?path=` reads a file, `PUT` writes one (with
 * `If-Match` or `If-None-Match: *`), `DELETE` removes one, and `GET /<token>/files` lists the paths.
 */
export function startStore(opts: { port?: number; token?: string } = {}): Promise<StoreServer> {
  const token = opts.token ?? randomBytes(16).toString('hex')
  const files = new Map<string, string>()
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://store')
    const [, tok, route] = u.pathname.split('/')
    const send = (status: number, body = '', headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers })
      res.end(body)
    }
    if (tok !== token) return send(401, 'bad token')
    if (route === 'files' && req.method === 'GET')
      return send(200, JSON.stringify([...files.keys()].sort()), {
        'content-type': 'application/json',
      })
    if (route !== 'f') return send(404, 'not found')
    const path = u.searchParams.get('path')
    if (!path) return send(400, 'path is required')
    const have = files.get(path)
    if (req.method === 'GET')
      return have === undefined
        ? send(404, 'no such file')
        : send(200, have, { etag: `"${etag(have)}"` })
    if (req.method === 'DELETE') {
      files.delete(path)
      return send(204)
    }
    if (req.method !== 'PUT') return send(405, 'GET, PUT or DELETE')
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (c: string) => (body += c))
    req.on('end', () => {
      const match = req.headers['if-match']
      if (req.headers['if-none-match'] === '*' && have !== undefined) return send(412, 'exists')
      if (typeof match === 'string' && (have === undefined || match !== `"${etag(have)}"`))
        return send(412, 'changed')
      files.set(path, body)
      send(have === undefined ? 201 : 200, '', { etag: `"${etag(body)}"` })
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.port ?? 0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({
        url: `http://127.0.0.1:${port}/${token}`,
        server,
        files,
        close: () => new Promise((r) => server.close(() => r())),
      })
    })
  })
}
