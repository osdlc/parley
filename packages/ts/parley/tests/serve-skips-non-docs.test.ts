/**
 * `parley serve` lists and serves a JSON file only when it is a parley document: a plain object
 * with a `blocks` array. package.json, tsconfig.json and other JSON are skipped, a request for one
 * gets a plain 404, and a folder holding only such files counts as empty.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { nestedDocs, startServer } from '../src/commands/serve.ts'

const DOC = {
  id: 'plan',
  title: 'The plan',
  created: '2026-10-21',
  blocks: [{ type: 'prose', id: 'p', text: 'Hello.' }],
}

describe('serve and non-document JSON', () => {
  let root: string
  let docs: string
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'parley-nondoc-'))
    docs = join(root, 'docs')
    mkdirSync(docs)
    writeFileSync(join(docs, 'plan.json'), JSON.stringify(DOC))
    writeFileSync(join(docs, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0' }))
    // JSON with comments and trailing commas, as tsconfig.json often has.
    writeFileSync(
      join(docs, 'tsconfig.json'),
      '{\n // strict\n "compilerOptions": {"strict": true,},\n}',
    )
    writeFileSync(join(docs, 'list.json'), '[1, 2, 3]')
    writeFileSync(join(docs, 'blocks-text.json'), JSON.stringify({ blocks: 'not a list' }))
    writeFileSync(join(docs, 'empty.json'), '')
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test('only the parley document is listed and served', async () => {
    const server = startServer({ dir: docs, port: 0, root })
    try {
      const base = `http://127.0.0.1:${await server.ready}`
      const index = await (await fetch(`${base}/`)).text()
      expect(index).toContain('The plan')
      expect(index).not.toContain('cannot be read')
      for (const id of ['package', 'tsconfig', 'list', 'blocks-text', 'empty'])
        expect(index).not.toContain(`/d/${id}`)
      expect((await fetch(`${base}/d/plan`)).status).toBe(200)
      for (const id of ['package', 'tsconfig', 'list', 'blocks-text', 'empty']) {
        const r = await fetch(`${base}/d/${id}`)
        expect(r.status).toBe(404)
        expect(await r.text()).toContain('not a parley document')
      }
    } finally {
      await server.close()
    }
  })

  test('a document being written (not yet valid JSON) is still listed', async () => {
    writeFileSync(join(docs, 'half.json'), '{"id":"half","title":"H","blocks":[{"type":"pro')
    const server = startServer({ dir: docs, port: 0, root })
    try {
      const base = `http://127.0.0.1:${await server.ready}`
      expect(await (await fetch(`${base}/`)).text()).toContain('half')
    } finally {
      await server.close()
      rmSync(join(docs, 'half.json'))
    }
  })

  test('a served document cut before its blocks is an error, not another file', async () => {
    const file = join(docs, 'cut.json')
    writeFileSync(file, JSON.stringify({ ...DOC, id: 'cut' }))
    const server = startServer({ dir: docs, port: 0, root })
    try {
      const base = `http://127.0.0.1:${await server.ready}`
      const status = async (path: string) => (await fetch(`${base}${path}`)).status
      expect(await status('/d/cut')).toBe(200)
      // Half written, before the `"blocks"` key: the page open on it keeps its last version.
      writeFileSync(file, '{"id":"cut","title":"The pl')
      expect(await status('/d/cut')).toBe(500)
      expect(await status('/a/cut')).toBe(200)
      expect(await (await fetch(`${base}/`)).text()).toContain('cut (cannot be read)')
      // Finished as other JSON: no longer a document.
      writeFileSync(file, '{"name":"x"}')
      expect(await status('/d/cut')).toBe(404)
      // And then broken: it was not a document any more.
      writeFileSync(file, '{"name":')
      expect(await status('/d/cut')).toBe(404)
      writeFileSync(file, JSON.stringify({ ...DOC, id: 'cut' }))
      expect(await status('/d/cut')).toBe(200)
    } finally {
      await server.close()
      rmSync(file)
    }
  })

  test('a folder holding only other JSON is empty, so the nested hint shows', async () => {
    const only = join(root, 'only-other')
    mkdirSync(join(only, 'sub'), { recursive: true })
    writeFileSync(join(only, 'package.json'), '{"name":"x"}')
    writeFileSync(join(only, 'sub', 'tsconfig.json'), '{"a":1}')
    writeFileSync(join(only, 'sub', 'real.json'), JSON.stringify(DOC))
    expect(nestedDocs(only)).toMatchObject({ count: 1, names: ['sub'] })
    const server = startServer({ dir: only, port: 0, root })
    try {
      const base = `http://127.0.0.1:${await server.ready}`
      const index = await (await fetch(`${base}/`)).text()
      expect(index).toContain('No documents in this folder, but 1 is in subfolders')
    } finally {
      await server.close()
    }
  })
})
