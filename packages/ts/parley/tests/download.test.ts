/** `GET /d/<id>?download=html|md`: the page's document as a file, from `render`. */
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { pageCsp, startServer, type Server } from '../src/commands/serve.ts'
import { renderDoc, type ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'

const ID = 'orders-design-review'
const SRC = join(import.meta.dirname, '..', 'examples', 'sql', `${ID}.json`)
const doc = JSON.parse(readFileSync(SRC, 'utf8')) as ParleyDoc
const ANSWERS = {
  ...emptyAnswers(ID),
  comments: [
    { id: 'c1', node: 'intro', text: 'Is 0.4% measured on production?', at: 't', sent: 't' },
  ],
  choices: { 'q-enum-vs-table': { selected: ['table'], at: 't' } },
}

function get(port: number, path: string, headers: Record<string, string> = {}) {
  return new Promise<{
    status: number
    headers: Record<string, string | string[] | undefined>
    body: string
  }>((resolve, reject) => {
    request({ port, host: '127.0.0.1', path, headers }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }))
    })
      .on('error', reject)
      .end()
  })
}

describe('download', () => {
  let base: string
  let dir: string
  let server: Server
  let port = 0
  const token = randomBytes(18).toString('base64url').slice(0, 24)
  beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-download-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, `${ID}.json`), JSON.stringify(doc))
    writeFileSync(join(dir, `${ID}.answers.json`), JSON.stringify(ANSWERS))
    // A file whose name differs from its id: /d/<id> redirects to the file name.
    writeFileSync(join(dir, 'file-name.json'), JSON.stringify({ ...doc, id: 'other-id' }))
    server = startServer({ dir, port: 0, root: base, token })
    port = await server.ready
  })
  afterAll(async () => {
    await server.close()
    rmSync(base, { recursive: true, force: true })
  })
  const cookie = () => ({ cookie: `parley-${port}=${token}` })

  test('html is the static page with the answers, as an attachment named <id>.html', async () => {
    const r = await get(port, `/d/${ID}?download=html`, cookie())
    expect(r.status).toBe(200)
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(r.headers['content-disposition']).toBe(`attachment; filename="${ID}.html"`)
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    expect(r.headers['content-security-policy']).toBe(pageCsp(undefined))
    expect(r.body).toBe(renderDoc({ ...doc, id: ID }, [], { answers: ANSWERS }))
    expect(r.body).toContain('Is 0.4% measured on production?')
  })

  test('md is the markdown export as an attachment named <id>.md', async () => {
    const r = await get(port, `/d/${ID}?download=md`, cookie())
    expect(r.status).toBe(200)
    expect(r.headers['content-type']).toBe('text/markdown; charset=utf-8')
    expect(r.headers['content-disposition']).toBe(`attachment; filename="${ID}.md"`)
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    expect(r.body).toBe(renderMarkdown({ ...doc, id: ID }, { source: `${ID}.json` }))
  })

  test('another format is 400, an unknown document 404, no token 401', async () => {
    expect((await get(port, `/d/${ID}?download=pdf`, cookie())).status).toBe(400)
    expect((await get(port, `/d/nope?download=html`, cookie())).status).toBe(404)
    expect((await get(port, `/d/${ID}?download=html`)).status).toBe(401)
  })

  test('neither file holds the token or the server folder', async () => {
    for (const f of ['html', 'md']) {
      const { body } = await get(port, `/d/${ID}?download=${f}`, cookie())
      expect(body).not.toContain(token)
      expect(body).not.toContain(base)
    }
  })

  test('/d/<doc id>?download=md redirects to the file name and keeps the download', async () => {
    const first = await get(port, '/d/other-id?download=md', cookie())
    expect(first.status).toBe(302)
    expect(first.headers.location).toBe('/d/file-name?download=md')
    const r = await get(port, String(first.headers.location), cookie())
    expect(r.headers['content-disposition']).toBe('attachment; filename="file-name.md"')
  })
})
