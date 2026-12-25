/**
 * The snapshot of a region comment: the PNG check, the upload route and what it refuses, the
 * `crop` field in an answers body, and how `parley answers` shows it.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { captureContext } from '@osdlc/cli-tool'

import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { answersProblem } from '../src/lib/answers-shape.ts'
import {
  CROP_GRACE_MS,
  CROP_MAX_BYTES,
  CROP_MAX_PER_DOC,
  CROP_MAX_SIDE,
  cropPath,
  cropProblem,
} from '../src/lib/crop.ts'

const ID = (n: number | string) => `c${String(n).padStart(24, '0')}`

/** The bytes of a PNG with the given size: signature, header chunk, closing chunk. No pixels; the check does not decode. */
function png(w: number, h: number, pad = 0): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'latin1')
    return Buffer.concat([head, data, Buffer.alloc(4)])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  const body = pad ? chunk('IDAT', Buffer.alloc(pad)) : Buffer.alloc(0)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    body,
    chunk('IEND', Buffer.alloc(0)),
  ])
}

describe('cropProblem', () => {
  test('a PNG of 512 px or less is fine', () => {
    expect(cropProblem(png(1, 1))).toBeUndefined()
    expect(cropProblem(png(CROP_MAX_SIDE, 40))).toBeUndefined()
  })
  test('not a PNG: wrong signature, too short, or a JPEG', () => {
    expect(cropProblem(Buffer.from('hello'))).toBe('not a PNG')
    expect(
      cropProblem(Buffer.from([0xff, 0xd8, 0xff, ...Array.from({ length: 60 }, () => 0)])),
    ).toBe('not a PNG')
    const bad = png(10, 10)
    bad[1] = 0x51
    expect(cropProblem(bad)).toBe('not a PNG')
  })
  test('a header that is not IHDR, or a missing closing chunk', () => {
    const noHeader = png(10, 10)
    noHeader.write('XXXX', 12, 'latin1')
    expect(cropProblem(noHeader)).toContain('no header chunk')
    expect(cropProblem(png(10, 10).subarray(0, 40))).toBeDefined()
    const noEnd = png(10, 10)
    noEnd.write('XXXX', noEnd.length - 8, 'latin1')
    expect(cropProblem(noEnd)).toContain('no closing chunk')
  })
  test('a side over 512 px or of no size is refused', () => {
    expect(cropProblem(png(513, 10))).toContain('513x10')
    expect(cropProblem(png(10, 4000))).toContain('10x4000')
    expect(cropProblem(png(0, 10))).toBe('the crop has no size')
  })
  test('more than the byte cap is refused', () => {
    expect(cropProblem(png(10, 10, CROP_MAX_BYTES))).toContain('bytes')
  })
})

describe('answers body: crop', () => {
  const body = (crop: unknown) => ({
    doc: 'demo',
    updated: 't',
    verdict: 'reviewing',
    choices: {},
    comments: [{ id: 'c100000000000000000000000', node: 'f:a.png', text: 'x', at: 't', crop }],
  })
  test('the path the server wrote for this comment is accepted', () => {
    expect(answersProblem(body(cropPath('demo', 'c100000000000000000000000')))).toBeUndefined()
  })
  test.each([
    'x/other.png',
    '../x/crops/demo/c100000000000000000000000.png',
    '/etc/passwd',
    'x/demo-c1.png',
    'x/crops/demo/c100000000000000000000000.png/../../a',
  ])('any other path (%s) is refused', (crop) => {
    expect(answersProblem(body(crop))).toContain(
      '"crop" must be x/crops/demo/c100000000000000000000000.png',
    )
  })
  test('a crop that is not a string is refused', () => {
    expect(answersProblem(body(5))).toContain('"crop" must be a string')
  })
})

describe('PUT /crop/<doc>/<comment>', () => {
  let dir: string
  let server: Server
  let base = ''
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'parley-crop-'))
    writeFileSync(
      join(dir, 'demo.json'),
      JSON.stringify({
        id: 'demo',
        title: 'Demo',
        created: '2026-10-21',
        blocks: [{ type: 'prose', id: 'p', text: 'hi' }],
      }),
    )
    server = startServer({ dir, port: 0, root: dir })
    base = `http://127.0.0.1:${await server.ready}`
  })
  afterAll(async () => {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const put = (path: string, body: Buffer | string, type = 'image/png') =>
    fetch(base + path, { method: 'PUT', headers: { 'content-type': type }, body })

  test('saves the PNG at the path the server builds, and answers with it', async () => {
    const bytes = png(64, 32)
    const r = await put('/crop/demo/c1abc00000000000000000000', bytes)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ path: 'x/crops/demo/c1abc00000000000000000000.png' })
    expect(readFileSync(join(dir, 'x', 'crops', 'demo', 'c1abc00000000000000000000.png'))).toEqual(
      bytes,
    )
    // The file is then served like any image beside the documents.
    const got = await fetch(`${base}/x/crops/demo/c1abc00000000000000000000.png`)
    expect(got.status).toBe(200)
    expect(got.headers.get('content-type')).toBe('image/png')
  })

  test('leaves no temp file behind', () => {
    expect(readdirSync(join(dir, 'x', 'crops', 'demo')).filter((f) => f.endsWith('.tmp'))).toEqual(
      [],
    )
  })

  test('refuses bytes that are not a PNG, and writes nothing', async () => {
    const r = await put(
      '/crop/demo/cbad000000000000000000000',
      Buffer.from('<script>alert(1)</script>'),
    )
    expect(r.status).toBe(400)
    expect(await r.text()).toContain('not a PNG')
    expect(existsSync(join(dir, 'x', 'crops', 'demo', 'cbad000000000000000000000.png'))).toBe(false)
  })

  test('refuses a PNG over 512 px a side', async () => {
    const r = await put('/crop/demo/cb10000000000000000000000', png(2000, 1000))
    expect(r.status).toBe(400)
    expect(await r.text()).toContain('2000x1000')
    expect(existsSync(join(dir, 'x', 'crops', 'demo', 'cb10000000000000000000000.png'))).toBe(false)
  })

  test('refuses an upload over the byte cap', async () => {
    const r = await put('/crop/demo/cfa7000000000000000000000', png(10, 10, CROP_MAX_BYTES + 10))
    expect(r.status).toBe(413)
    expect(existsSync(join(dir, 'x', 'crops', 'demo', 'cfa7000000000000000000000.png'))).toBe(false)
  })

  test('needs image/png as the content type', async () => {
    expect(
      (await put('/crop/demo/c7e0000000000000000000000', png(8, 8), 'application/json')).status,
    ).toBe(415)
  })

  test.each([
    ['a comment id with a path', '/crop/demo/..%2F..%2Fevil'],
    ['a comment id with a dot', '/crop/demo/a.b'],
    ['a document id with a path', '/crop/..%2Fdemo/c100000000000000000000000'],
    ['a document that does not exist', '/crop/nodoc/c100000000000000000000000'],
  ])('refuses %s', async (_name, path) => {
    const r = await put(path, png(8, 8))
    expect(r.status).toBe(404)
    expect(existsSync(join(dir, '..', 'evil.png'))).toBe(false)
  })

  test.each([['c1'], ['a-b-c'], ['cABCDEFABCDEFABCDEFABCDEF'], ['c' + '0'.repeat(25)]])(
    'refuses a comment id that is not in the page-made form (%s)',
    async (id) => {
      expect((await put(`/crop/demo/${id}`, png(8, 8))).status).toBe(404)
    },
  )

  test('crops live in a folder of their own: an author image is never replaced', async () => {
    mkdirSync(join(dir, 'x'), { recursive: true })
    const author = join(dir, 'x', `demo-${ID(2)}.png`)
    writeFileSync(author, 'author image')
    expect((await put(`/crop/demo/${ID(2)}`, png(8, 8))).status).toBe(200)
    expect(readFileSync(author, 'utf8')).toBe('author image')
  })

  test('two documents whose ids run together do not share a file', async () => {
    for (const d of ['a-b', 'a'])
      writeFileSync(
        join(dir, `${d}.json`),
        JSON.stringify({
          id: d,
          title: d,
          created: '2026-10-21',
          blocks: [{ type: 'prose', id: 'p', text: 'x' }],
        }),
      )
    expect((await put(`/crop/a-b/${ID(3)}`, png(8, 8))).status).toBe(200)
    expect((await put(`/crop/a/${ID(3)}`, png(9, 9))).status).toBe(200)
    expect(readFileSync(join(dir, 'x/crops/a-b', `${ID(3)}.png`)).readUInt32BE(16)).toBe(8)
    expect(readFileSync(join(dir, 'x/crops/a', `${ID(3)}.png`)).readUInt32BE(16)).toBe(9)
  })

  test('a document holds at most 200 crops; one already there can be replaced', async () => {
    writeFileSync(
      join(dir, 'cap.json'),
      JSON.stringify({
        id: 'cap',
        title: 'c',
        created: '2026-10-21',
        blocks: [{ type: 'prose', id: 'p', text: 'x' }],
      }),
    )
    for (let i = 0; i < CROP_MAX_PER_DOC; i++)
      expect((await put(`/crop/cap/c${i.toString(16).padStart(24, '0')}`, png(4, 4))).status).toBe(
        200,
      )
    expect((await put(`/crop/cap/${ID('ffff')}`, png(4, 4))).status).toBe(429)
    expect((await put(`/crop/cap/c${'0'.padStart(24, '0')}`, png(5, 5))).status).toBe(200)
  })

  test('deleting a comment deletes its crop; an old crop no comment names is swept', async () => {
    writeFileSync(
      join(dir, 'del.json'),
      JSON.stringify({
        id: 'del',
        title: 'd',
        created: '2026-10-21',
        blocks: [{ type: 'prose', id: 'p', text: 'x' }],
      }),
    )
    const keep = ID(4)
    const drop = ID(5)
    const orphan = ID(6)
    for (const c of [keep, drop, orphan]) await put(`/crop/del/${c}`, png(6, 6))
    const comment = (id: string) => ({
      id,
      node: 'f:a.png',
      text: 'x',
      at: 't',
      crop: `x/crops/del/${id}.png`,
    })
    const answers = (comments: unknown[]) =>
      JSON.stringify({ doc: 'del', updated: 't', verdict: 'reviewing', choices: {}, comments })
    const save = async (comments: unknown[]) => {
      const v = (await fetch(`${base}/a/del`)).headers.get('etag')!
      return fetch(`${base}/a/del`, {
        method: 'PUT',
        headers: { 'if-match': v },
        body: answers(comments),
      })
    }
    expect((await save([comment(keep), comment(drop)])).status).toBe(200)
    expect((await save([comment(keep)])).status).toBe(200)
    const folder = join(dir, 'x/crops/del')
    expect(existsSync(join(folder, `${drop}.png`))).toBe(false)
    expect(existsSync(join(folder, `${keep}.png`))).toBe(true)
    // The orphan is young, so it stays; aged past the grace period, the next save sweeps it.
    expect(existsSync(join(folder, `${orphan}.png`))).toBe(true)
    const old = new Date(Date.now() - 2 * CROP_GRACE_MS)
    utimesSync(join(folder, `${orphan}.png`), old, old)
    utimesSync(join(folder, `${keep}.png`), old, old)
    expect((await save([comment(keep)])).status).toBe(200)
    expect(existsSync(join(folder, `${orphan}.png`))).toBe(false)
    expect(existsSync(join(folder, `${keep}.png`))).toBe(true)
  })

  test('only PUT writes a crop', async () => {
    const r = await fetch(`${base}/crop/demo/c100000000000000000000000`, {
      method: 'POST',
      body: png(8, 8),
    })
    expect(r.status).toBe(404)
  })
})

describe('parley answers shows the crop', () => {
  test('the digest lists the crop file with the region comment', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'parley-crop-answers-'))
    try {
      writeFileSync(
        join(dir, 'demo.json'),
        JSON.stringify({
          id: 'demo',
          title: 'Demo',
          created: '2026-10-21',
          blocks: [{ type: 'prose', id: 'p', text: 'hi' }],
        }),
      )
      writeFileSync(
        join(dir, 'demo.answers.json'),
        JSON.stringify({
          doc: 'demo',
          updated: 't',
          verdict: 'reviewing',
          choices: {},
          comments: [
            {
              id: 'c900000000000000000000000',
              node: 'f:shot.png',
              text: 'What is this?',
              at: 't',
              sent: 't',
              selector: { type: 'FragmentSelector', value: 'xywh=percent:1,2,3,4' },
              crop: 'x/crops/demo/c900000000000000000000000.png',
            },
          ],
        }),
      )
      const ctx = captureContext({ cwd: dir })
      expect(await answersMain(['demo', dir], ctx)).toBe(0)
      expect(ctx.io.out).toContain(
        '[comment] c900000000000000000000000 on f:shot.png\n    region x 0.01 y 0.02 w 0.03 h 0.04 on image shot.png\n',
      )
      expect(ctx.io.out).toContain('crop x/crops/demo/c900000000000000000000000.png')
      const json = captureContext({ cwd: dir })
      await answersMain(['demo', dir, '--json'], json)
      const pending = JSON.parse(json.io.out).pending[0]
      expect(pending.crop).toBe('x/crops/demo/c900000000000000000000000.png')
      expect(pending.region).toEqual({ x: 0.01, y: 0.02, w: 0.03, h: 0.04, image: 'shot.png' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
