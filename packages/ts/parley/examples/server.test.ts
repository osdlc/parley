/**
 * The sidecar, `@osdlc/parley/server`: the review server on a port of its own (`startServer`), and
 * its routes mounted under a path in a host's own HTTP server (`createHandler`). The README's two
 * server snippets are the `serve` and `mount` regions (tests/readme.test.ts holds them together).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { createHandler, startServer } from '@osdlc/parley/server'

import { pickACache } from './pick-a-cache.ts'

const was = process.cwd()
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-example-'))
  mkdirSync(join(dir, 'docs', 'parley'), { recursive: true })
  writeFileSync(join(dir, 'docs', 'parley', 'pick-a-cache.json'), JSON.stringify(pickACache))
  process.chdir(dir)
})
afterEach(() => {
  process.chdir(was)
  rmSync(dir, { recursive: true, force: true })
})

test('serve a folder of documents on a port of its own', async () => {
  // #region serve
  const server = startServer({ dir: 'docs/parley', port: 0 })
  const port = await server.ready // the port it bound
  // #endregion serve
  try {
    const page = await fetch(`http://127.0.0.1:${port}/d/pick-a-cache`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('Which cache should the orders API use?')
  } finally {
    await server.close()
  }
})

test('mount the routes under a path in your own server', async () => {
  // #region mount
  const parley = createHandler({ dir: 'docs/parley', base: '/parley' })
  const host = createServer((req, res) => {
    if (parley.handle(req, res)) return
    // ...your own routes
    res.writeHead(404).end('not parley')
  })
  // #endregion mount
  await new Promise<void>((done) => host.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${(host.address() as AddressInfo).port}`
  try {
    const page = await fetch(`${url}/parley/d/pick-a-cache`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('/parley/')
    expect((await fetch(`${url}/other`)).status).toBe(404)
  } finally {
    await parley.close()
    await new Promise<void>((done) => host.close(() => done()))
  }
})
