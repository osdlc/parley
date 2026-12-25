/**
 * `parley serve` over HTTP (docs/guide/server.md): the routes, the one-writer rules for the answers file,
 * the event stream and the change log, the host check and the LAN token.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { events, http, Space, until, type Served } from './lib.ts'

const ID = 'release-plan'
const comment = (id: string, text: string, sent = true) => ({
  id,
  node: ID,
  text,
  at: '2026-10-01T10:00:00.000Z',
  ...(sent ? { sent: '2026-10-01T10:00:00.000Z' } : {}),
  replies: [],
})

describe('a served folder', () => {
  let space: Space
  let srv: Served
  beforeAll(async () => {
    space = new Space()
    space.examples('process/release-plan.json')
    space.write('docs/package.json', '{"name":"not-a-document"}')
    space.git()
    srv = await space.serve(['docs'])
  })
  afterAll(async () => {
    await srv?.close()
    space?.remove()
  })

  test('serve --json names the url, the folder and the documents', () => {
    expect(srv.started).toMatchObject({ v: 1, ok: true, command: 'serve', documents: [ID] })
    expect(srv.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
    expect(srv.started['dir']).toBe(space.docs)
  })

  test('the front page lists the documents', async () => {
    const r = await http(srv.port, '/')
    expect(r.status).toBe(200)
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(r.headers['content-security-policy']).toMatch(/script-src 'sha256-/)
    expect(r.body).toContain('Release 2.4: carrier tracking')
  })

  test('a document page carries its CSP and no-store', async () => {
    const r = await http(srv.port, `/d/${ID}`)
    expect(r.status).toBe(200)
    expect(r.headers['cache-control']).toBe('no-store')
    const csp = String(r.headers['content-security-policy'])
    expect(csp).toContain("'wasm-unsafe-eval'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(r.body).toContain('<title>Release 2.4: carrier tracking</title>')
  })

  test('downloads: html and md as attachments, anything else is 400', async () => {
    const html = await http(srv.port, `/d/${ID}?download=html`)
    expect(html.status).toBe(200)
    expect(html.headers['content-disposition']).toBe(`attachment; filename="${ID}.html"`)
    const md = await http(srv.port, `/d/${ID}?download=md`)
    expect(md.status).toBe(200)
    expect(md.headers['content-type']).toBe('text/markdown; charset=utf-8')
    expect(md.headers['content-disposition']).toBe(`attachment; filename="${ID}.md"`)
    expect(md.body).toContain('# Release 2.4: carrier tracking')
    expect((await http(srv.port, `/d/${ID}?download=pdf`)).status).toBe(400)
  })

  test('404 for a missing document and for JSON that is not a document', async () => {
    expect((await http(srv.port, '/d/nope')).status).toBe(404)
    const pkg = await http(srv.port, '/d/package')
    expect(pkg.status).toBe(404)
    expect(pkg.body).toContain('not a parley document')
    expect((await http(srv.port, '/a/package')).status).toBe(404)
  })

  test('another Host header is refused', async () => {
    expect((await http(srv.port, '/', { host: 'evil.example' })).status).toBe(403)
  })

  test('/whoami names the server and its folder', async () => {
    const r = await http(srv.port, '/whoami')
    expect(r.status).toBe(200)
    expect(JSON.parse(r.body)).toMatchObject({ parley: 'server', dir: space.docs })
  })

  test('/f/ serves files git lists, nothing else', async () => {
    const r = await http(srv.port, `/f/docs/${ID}.json`)
    expect(r.status).toBe(200)
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    expect((await http(srv.port, '/f/nope.txt')).status).toBe(404)
    expect((await http(srv.port, '/f/../../etc/passwd')).status).not.toBe(200)
  })

  test('GET /a: empty answers with an ETag, the seq, the log and the file', async () => {
    const r = await http(srv.port, `/a/${ID}`)
    expect(r.status).toBe(200)
    expect(r.headers['etag']).toMatch(/^"[0-9a-f]{64}"$/)
    expect(Number(r.headers['parley-seq'])).toBeGreaterThan(0)
    expect(r.headers['parley-log']).toBeTruthy()
    expect(r.headers['parley-file']).toBe(encodeURIComponent(`docs/${ID}.answers.json`))
    expect(JSON.parse(r.body)).toMatchObject({
      doc: ID,
      verdict: 'reviewing',
      comments: [],
      choices: {},
    })
  })

  test('PUT /a: 428 without If-Match, 200 with it, 409 on a stale one; a repeated cid stores once', async () => {
    const put = (body: unknown, etag?: string, cid?: string) =>
      http(srv.port, `/a/${ID}`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...(etag ? { 'if-match': etag } : {}),
          ...(cid ? { 'parley-cid': cid } : {}),
        },
        body: JSON.stringify(body),
      })
    const first = await http(srv.port, `/a/${ID}`)
    const base = JSON.parse(first.body) as Record<string, unknown>
    const etag = String(first.headers['etag'])

    expect((await put(base)).status).toBe(428)

    const body = { ...base, comments: [comment('c1', 'first')] }
    const saved = await put(body, etag, 'cid-1')
    expect(saved.status).toBe(200)
    const seq = saved.headers['parley-seq']
    // Same content, same cid, the old ETag: answered with the current answers, nothing written.
    const again = await put(body, etag, 'cid-1')
    expect(again.status).toBe(200)
    expect(again.headers['parley-seq']).toBe(seq)
    expect((JSON.parse(again.body) as { comments: unknown[] }).comments).toHaveLength(1)

    const stale = await put({ ...base, comments: [comment('c2', 'second')] }, etag, 'cid-2')
    expect(stale.status).toBe(409)
    const onDisk = space.json<{ comments: { id: string; text: string }[] }>(
      `docs/${ID}.answers.json`,
    )
    expect(onDisk.comments.map((c) => c.id)).toEqual(['c1'])
  })

  test('/log sends the ops after a cursor; a cursor ahead of the head is a reset', async () => {
    const a = await http(srv.port, `/a/${ID}`)
    const log = String(a.headers['parley-log'])
    const head = Number(a.headers['parley-seq'])
    const all = JSON.parse((await http(srv.port, `/log/${ID}?after=0&log=${log}`)).body) as {
      log: string
      head: number
      ops: { seq: number; lane: string; v: number; cid: string }[]
    }
    expect(all.log).toBe(log)
    expect(all.head).toBe(head)
    expect(all.ops.map((o) => o.seq)).toEqual(
      Array.from({ length: all.ops.length }, (_, i) => head - all.ops.length + 1 + i),
    )
    expect(all.ops.every((o) => o.v === 1 && (o.lane === 'ans' || o.lane === 'doc'))).toBe(true)
    const caught = JSON.parse(
      (await http(srv.port, `/log/${ID}?after=${head}&log=${log}`)).body,
    ) as { ops: unknown[] }
    expect(caught.ops).toEqual([])
    const ahead = JSON.parse(
      (await http(srv.port, `/log/${ID}?after=${head + 100}&log=${log}`)).body,
    ) as { reset?: boolean; state?: unknown }
    expect(ahead.reset).toBe(true)
    expect(ahead.state).toMatchObject({ doc: ID })
  })

  test('/events: an answers event after a save, and a doc event after an edit on disk', async () => {
    const stream = await events(srv.port)
    try {
      const a = await http(srv.port, `/a/${ID}`)
      const base = JSON.parse(a.body) as { comments: unknown[] }
      const r = await http(srv.port, `/a/${ID}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': String(a.headers['etag']) },
        body: JSON.stringify({ ...base, comments: [...base.comments, comment('c3', 'third')] }),
      })
      expect(r.status).toBe(200)
      const ev = await stream.next((e) => e['id'] === ID && e['kind'] === 'answers')
      expect(Number(ev['seq'])).toBe(Number(r.headers['parley-seq']))
      expect(ev['log']).toBe(r.headers['parley-log'])

      const doc = space.json<{ title: string }>(`docs/${ID}.json`)
      space.write(`docs/${ID}.json`, JSON.stringify({ ...doc, title: 'Edited on disk' }, null, 2))
      await stream.next(
        (e) => e['id'] === ID && e['kind'] !== 'answers' && e['kind'] !== 'listeners',
        15_000,
      )
      await until(
        'the page to follow the edit',
        async () =>
          (await http(srv.port, `/d/${ID}`)).body.includes('<title>Edited on disk</title>') ||
          undefined,
      )
    } finally {
      stream.close()
    }
  })
})

describe('the server and the CLI share one folder', () => {
  let space: Space
  let srv: Served
  beforeAll(async () => {
    space = new Space()
    space.examples('process/release-plan.json')
    space.git()
    srv = await space.serve(['docs'])
  })
  afterAll(async () => {
    await srv?.close()
    space?.remove()
  })

  test('a second serve for the folder reuses the running one', async () => {
    const again = await space.json1(['serve', 'docs', '--port', '0'])
    expect(again.code).toBe(0)
    expect(again).toMatchObject({ ok: true, reused: true, url: srv.url })
  })

  test('status lists it, open prints its link', async () => {
    const status = await space.json1(['status'])
    expect(status.code).toBe(0)
    expect(JSON.stringify(status)).toContain(srv.url.replace(/\/$/, ''))
    const open = await space.json1(['open', `docs/${ID}.json`])
    expect(open.code).toBe(0)
    expect(JSON.stringify(open)).toContain(`/d/${ID}`)
  })

  test('answers --reply goes through the server, and a page sees it on /a', async () => {
    const a = await http(srv.port, `/a/${ID}`)
    const base = JSON.parse(a.body) as Record<string, unknown>
    await http(srv.port, `/a/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': String(a.headers['etag']) },
      body: JSON.stringify({ ...base, comments: [comment('c1', 'why?')] }),
    })
    const r = await space.json1([
      'answers',
      ID,
      'docs',
      '--reply',
      'c1',
      '--text',
      'because',
      '--action',
      'answered',
      '--model',
      'test-model',
      '--harness',
      'none',
      '--id',
      'r1',
    ])
    expect(r.code, r.stderr).toBe(0)
    const after = JSON.parse((await http(srv.port, `/a/${ID}`)).body) as {
      comments: { id: string; replies: { id: string; from: string; text: string }[] }[]
    }
    expect(after.comments[0]!.replies).toEqual([
      expect.objectContaining({ id: 'r1', from: 'agent', text: 'because' }),
    ])
  })

  test('answers --wait wakes on a send and exits 0', async () => {
    const waiting = space.run(['answers', ID, 'docs', '--wait', '--timeout', '20', '--json'])
    // Give the listener time to register, then send a new comment from the "page".
    await until(
      'the listener',
      async () =>
        (await http(srv.port, `/a/${ID}`)).headers['parley-listening'] === '1' || undefined,
    )
    const a = await http(srv.port, `/a/${ID}`)
    const base = JSON.parse(a.body) as { comments: unknown[] }
    await http(srv.port, `/a/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': String(a.headers['etag']) },
      body: JSON.stringify({ ...base, comments: [...base.comments, comment('c9', 'one more')] }),
    })
    const r = await waiting
    expect(r.code, r.stderr).toBe(0)
    expect(r.stdout).toContain('one more')
  })

  test('stop stops it and removes its record', async () => {
    const r = await space.json1(['stop', 'docs'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    await until('the port to close', async () => {
      try {
        await http(srv.port, '/whoami')
        return undefined
      } catch {
        return true
      }
    })
    const status = await space.json1(['status'])
    expect(JSON.stringify(status)).not.toContain(srv.url.replace(/\/$/, ''))
  })
})

describe('--host opens the server behind a token', () => {
  test('401 without the token; the link sets a cookie and redirects', async () => {
    const space = new Space()
    space.examples('process/release-plan.json')
    const srv = await space.serve(['docs', '--host', '0.0.0.0'])
    try {
      const token = /[?&]t=([^&\s]+)/.exec(srv.url)?.[1]
      expect(token).toBeTruthy()
      const host = `127.0.0.1:${srv.port}`
      expect((await http(srv.port, `/a/${ID}`, { host })).status).toBe(401)
      const link = await http(srv.port, `/?t=${token}`, { host })
      expect([302, 303, 307]).toContain(link.status)
      const cookie = String(link.headers['set-cookie'] ?? '')
      expect(cookie).toMatch(/HttpOnly/i)
      expect(cookie).toMatch(/SameSite=Lax/i)
      const withCookie = await http(srv.port, `/a/${ID}`, {
        host,
        headers: { cookie: cookie.split(';')[0]! },
      })
      expect(withCookie.status).toBe(200)
    } finally {
      await srv.close()
      space.remove()
    }
  })
})
