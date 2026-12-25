/**
 * The gallery server's save route and guards, and the claim that a new block type needs no change
 * to the gallery: a type added to the registries gets its cases.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { BLOCKS, registerBlock, unregisterBlock } from '../src/blocks/index.ts'
import { MAX_BODY, startGallery, type Gallery } from '../scripts/gallery.ts'
import { galleryCases, MANY } from '../scripts/gallery-cases.ts'

let g: Gallery
beforeAll(async () => {
  g = await startGallery({ port: 0 })
})
afterAll(async () => {
  await g.close()
})

const post = (id: string, body: string, headers: Record<string, string> = {}) =>
  fetch(`${g.url}/gallery/save/${id}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  })
const file = (id: string) => readFileSync(join(g.dir, `${id}.json`), 'utf8')

describe('save', () => {
  test('a body that is not an object is a 400 and the server stays up', async () => {
    const before = file('prose--example')
    for (const body of ['null', '5', '"s"', '[]', '{']) {
      const r = await post('prose--example', body)
      expect(r.status).toBe(400)
      expect(((await r.json()) as any).ok).toBe(false)
    }
    expect(file('prose--example')).toBe(before)
    expect((await fetch(`${g.url}/`)).status).toBe(200)
  })
  test('a bad id is a 404, also a malformed escape', async () => {
    expect((await post('nope', '{}')).status).toBe(404)
    expect((await post('..%2F..%2Fetc%2Fx', '{}')).status).toBe(404)
    expect((await post('%E0%A4%A', '{}')).status).toBe(404)
  })
  test('an edit check rejects leaves the document as it was', async () => {
    const before = file('prose--example')
    const r = await post('prose--example', JSON.stringify({ id: 'intro', type: 'prose' }))
    const j = (await r.json()) as any
    expect(j.ok).toBe(false)
    expect(j.problems[0]).toContain('`text` is required')
    expect(file('prose--example')).toBe(before)
  })
  test('a valid edit is written', async () => {
    const r = await post(
      'prose--long',
      JSON.stringify({ id: 'intro', type: 'prose', text: 'New.' }),
    )
    expect(((await r.json()) as any).ok).toBe(true)
    expect(file('prose--long')).toContain('New.')
  })
  test('a body must be JSON and under 1 MB', async () => {
    expect((await post('prose--example', '{}', { 'content-type': 'text/plain' })).status).toBe(415)
    const big = JSON.stringify({ id: 'intro', type: 'prose', text: 'x'.repeat(MAX_BODY) })
    const r = await post('prose--example', big).catch(() => undefined)
    // The server may cut the connection once it has answered.
    if (r) expect(r.status).toBe(413)
    expect((await fetch(`${g.url}/`)).status).toBe(200)
  })
})

describe('loopback only', () => {
  test('a foreign Host or Origin gets 403', async () => {
    const http = await import('node:http')
    const ask = (headers: Record<string, string>, path = '/') =>
      new Promise<number>((ok, bad) => {
        const u = new URL(g.url)
        http
          .request({ host: u.hostname, port: u.port, path, headers }, (r) => {
            r.resume()
            ok(r.statusCode ?? 0)
          })
          .on('error', bad)
          .end()
      })
    expect(await ask({ host: 'evil.example' })).toBe(403)
    expect(await ask({ host: 'evil.example' }, '/d/prose--example')).toBe(403)
    expect(await ask({ origin: 'http://evil.example' })).toBe(403)
    expect(await ask({})).toBe(200)
  })
})

describe('cases follow the registries', () => {
  test('a block type added to them appears with its cases and no change to the gallery', () => {
    const fake = 'zz-fake'
    registerBlock({
      ...BLOCKS.prose!,
      type: fake,
      example: { ...BLOCKS.prose!.example, id: 'zz', type: fake },
    })
    try {
      const ids = galleryCases()
        .filter((c) => c.type === (fake as never))
        .map((c) => c.id)
      expect(ids).toEqual(
        expect.arrayContaining([`${fake}--example`, `${fake}--reviewed`, `${fake}--long`]),
      )
    } finally {
      unregisterBlock(fake)
    }
  })
  test('a many case grows its main list to MANY, for every block that has one', () => {
    const many = galleryCases().filter((c) => c.id.endsWith('--many'))
    expect(many.length).toBeGreaterThan(5)
    for (const c of many) {
      expect(c.problems).toEqual([])
      const lists = Object.values(c.doc.blocks[0]!).filter((v) => Array.isArray(v))
      expect(lists.some((l) => l.length === MANY)).toBe(true)
    }
  })
})
