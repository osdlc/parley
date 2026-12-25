/**
 * Share on the network: GET, POST and DELETE /lan from this machine's page open and close a
 * second listener on every address, behind a token of its own. A page from another site cannot
 * turn it on, a network visitor cannot ask for it, and stopping revokes the link.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, expect, test } from 'vitest'

import { renderDoc } from '../src/lib/compose.ts'
import { startServer, type Server } from '../src/commands/serve.ts'

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-30',
  blocks: [{ type: 'prose', id: 'p1', text: 'hi' }],
}

let dir: string
let s: Server
let base: string
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'parley-lan-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  s = startServer({ dir, port: 0 })
  base = `http://127.0.0.1:${await s.ready}`
})
afterAll(async () => {
  await s.close()
  rmSync(dir, { recursive: true, force: true })
})

const lan = (method = 'GET', type = 'application/json') =>
  fetch(
    `${base}/lan?doc=demo`,
    method === 'GET'
      ? {}
      : { method, headers: { 'content-type': type }, ...(method === 'POST' ? { body: '{}' } : {}) },
  )

test('the page has a Share button and sheet', () => {
  const html = renderDoc(DOC as never, [])
  expect(html).toContain('id="share"')
  expect(html).toContain('id="share-sheet"')
})

test('sharing starts off, and a POST that is not JSON cannot turn it on', async () => {
  expect(await (await lan()).json()).toEqual({ on: false, fixed: false, links: [] })
  expect((await lan('POST', 'text/plain')).status).toBe(405)
  expect(s.lan).toBeUndefined()
  expect((await fetch(`${base}/lan?doc=..%2Fx`)).status).toBe(400)
})

test('POST opens a token-protected listener that a network visitor cannot steer, and DELETE closes it', async () => {
  const on = (await (await lan('POST')).json()) as { on: boolean; links: string[] }
  expect(on.on).toBe(true)
  const { port, token } = s.lan!
  for (const link of on.links) expect(link).toMatch(new RegExp(`:${port}/d/demo\\?t=${token}$`))
  const there = `http://127.0.0.1:${port}`

  expect((await fetch(`${there}/d/demo`)).status).toBe(401)
  const first = await fetch(`${there}/d/demo?t=${token}`, { redirect: 'manual' })
  expect(first.status).toBe(302)
  const cookie = first.headers.get('set-cookie')!.split(';')[0]!
  expect((await fetch(`${there}/d/demo`, { headers: { cookie } })).status).toBe(200)
  // The network listener never answers /lan: only this machine's page turns sharing on or off.
  expect((await fetch(`${there}/lan?doc=demo`, { headers: { cookie } })).status).toBe(403)

  expect(await (await lan('DELETE')).json()).toEqual({ on: false, fixed: false, links: [] })
  expect(s.lan).toBeUndefined()
  await expect(fetch(`${there}/d/demo?t=${token}`, { redirect: 'manual' })).rejects.toThrow()

  // Sharing again makes a new token, so a link given out before does not come back.
  await lan('POST')
  expect(s.lan!.token).not.toBe(token)
  await lan('DELETE')
})
