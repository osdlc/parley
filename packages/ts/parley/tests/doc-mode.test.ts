/**
 * Document mode: a markdown file read as a document (sections, levels, ids), its answers file
 * beside it, the server's routes for it, and the CLI commands that name it.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { captureContext } from '@osdlc/cli-tool'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { main as answersMain } from '../src/commands/answers.ts'
import { main as serveMain, startServer } from '../src/commands/serve.ts'
import { open } from '../src/commands/servers.ts'
import type { Answers } from '../src/lib/doc.ts'
import {
  markdownDoc,
  mdDocId,
  mdFileFor,
  renderMdSection,
  type MdSectionBlock,
} from '../src/lib/md-doc.ts'

const at = { id: 'notes', from: 'docs/notes.md', created: '2026-10-21' }
const sections = (text: string) =>
  markdownDoc(text, at).blocks.map((b) => {
    const s = b as unknown as { id: string; title: string; level: number; heading: boolean }
    return [s.id, s.title, s.level, s.heading]
  })

describe('a markdown file as a document', () => {
  test('the first heading is the title; the others are sections, the shallowest at level 1', () => {
    const doc = markdownDoc('# Plan\n\nWhy.\n\n## Goals\n\nShip.\n\n### Risk\n\n#### Deep\n', at)
    expect(doc.title).toBe('Plan')
    expect(sections('# Plan\n\nWhy.\n\n## Goals\n\nShip.\n\n### Risk\n\n#### Deep\n')).toEqual([
      ['s-top', 'Plan', 1, false],
      ['s-goals', 'Goals', 1, true],
      ['s-risk', 'Risk', 2, true],
      ['s-deep', 'Deep', 3, true],
    ])
  })

  test('no title heading: the file id is the title and no empty top section', () => {
    expect(markdownDoc('## A\n\nx\n', at).title).toBe('notes')
    expect(sections('## A\n\nx\n')).toEqual([['s-a', 'A', 1, true]])
  })

  test('a # inside a fence is not a heading; frontmatter stays in the first section', () => {
    const doc = markdownDoc('---\nid: T-1\n---\n# T\n\n```sh\n# comment\n```\n', at)
    expect(doc.blocks).toHaveLength(1)
    expect((doc.blocks[0] as unknown as { text: string }).text).toContain('id: T-1')
    expect((doc.blocks[0] as unknown as { text: string }).text).toContain('# comment')
  })

  test('section ids are unique and never the document id', () => {
    expect(sections('## Same\n\n## Same\n\n## Notes\n').map((s) => s[0])).toEqual([
      's-same',
      's-same-2',
      's-notes',
    ])
    expect(markdownDoc('## X\n', { ...at, id: 's-x' }).blocks[0]!.id).toBe('s-x-2')
  })

  test('a closing # run is stripped only after a space (CommonMark)', () => {
    expect(sections('## C#\n\n## Done ##\n\n## F# #\n').map((s) => s[1])).toEqual([
      'C#',
      'Done',
      'F#',
    ])
  })

  test('a #heading link in the file points at that section', () => {
    const doc = markdownDoc(
      '## Goals\n\nSee [steps](#next-steps) and [x](#nowhere).\n\n## Next steps\n',
      at,
    )
    const html = renderMdSection(doc.blocks[0] as unknown as MdSectionBlock).left
    expect(html).toContain('href="#s-next-steps"')
    expect(html).toContain('href="#nowhere"')
  })

  test('the id is the file name in lowercase; one with no letters or digits has none', () => {
    expect(mdDocId('Release-Plan.md')).toBe('release-plan')
    expect(mdDocId('My Notes.MD')).toBe('my-notes')
    expect(mdDocId('---.md')).toBeUndefined()
  })
})

describe('serving a markdown file', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'parley-doc-mode-'))
    writeFileSync(join(dir, 'Plan.md'), '# Plan\n\n## Goals\n\nShip it.\n')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  test('the page is served by its id and a save lands in <id>.answers.json beside the file', async () => {
    const server = startServer({ dir, file: join(dir, 'Plan.md'), port: 0, root: dir })
    try {
      const base = `http://127.0.0.1:${await server.ready}`
      const page = await fetch(`${base}/d/plan`)
      expect(page.status).toBe(200)
      expect(await page.text()).toContain('data-node="s-goals"')
      expect(await (await fetch(`${base}/`)).text()).toContain('/d/plan')
      const got = await fetch(`${base}/a/plan`)
      const answers = (await got.json()) as Answers
      const comment = { id: 'c1', node: 's-goals', text: 'When?', at: 't', sent: 't' }
      const put = await fetch(`${base}/a/plan`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': got.headers.get('etag')! },
        body: JSON.stringify({ ...answers, comments: [comment] }),
      })
      expect(put.status).toBe(200)
      const saved = JSON.parse(readFileSync(join(dir, 'plan.answers.json'), 'utf8')) as Answers
      expect(saved.comments.map((c) => c.text)).toEqual(['When?'])
      expect((await fetch(`${base}/d/other`)).status).toBe(404)
    } finally {
      await server.close()
    }
  })

  test('an approved markdown document named .MD is not sent to render', async () => {
    rmSync(join(dir, 'Plan.md'))
    writeFileSync(join(dir, 'Notes.MD'), '# Notes\n')
    writeFileSync(
      join(dir, 'notes.answers.json'),
      JSON.stringify({
        doc: 'notes',
        updated: 't',
        verdict: 'approved',
        comments: [],
        choices: {},
      }),
    )
    const ctx = captureContext({ cwd: dir })
    expect(await answersMain(['notes', dir], ctx)).toBe(0)
    expect(ctx.io.out).not.toContain('parley render')
  })

  test('open names the page of a markdown file by its path', async () => {
    const server = startServer({ dir, file: join(dir, 'Plan.md'), port: 0, root: dir })
    try {
      const port = await server.ready
      const ctx = captureContext({ cwd: dir })
      expect(await open(['Plan.md', '--json'], ctx)).toBe(0)
      expect(JSON.parse(ctx.io.out)).toMatchObject({
        doc: 'plan',
        url: `http://127.0.0.1:${port}/d/plan`,
      })
    } finally {
      await server.close()
    }
  })

  test('answers reads and replies to a markdown document by its id and folder', async () => {
    expect(mdFileFor(dir, 'plan')).toBe(join(dir, 'Plan.md'))
    writeFileSync(
      join(dir, 'plan.answers.json'),
      JSON.stringify({
        doc: 'plan',
        updated: 't',
        verdict: 'reviewing',
        comments: [{ id: 'c1', node: 's-goals', text: 'When?', at: 't', sent: 't' }],
        choices: {},
      }),
    )
    const read = captureContext({ cwd: dir })
    expect(await answersMain(['plan', dir], read)).toBe(0)
    expect(read.io.out).toContain('When?')
    const reply = captureContext({ cwd: dir })
    expect(await answersMain(['plan', dir, '--reply', 'c1', '--text', 'Friday.'], reply)).toBe(0)
    const saved = JSON.parse(readFileSync(join(dir, 'plan.answers.json'), 'utf8')) as Answers
    expect(saved.comments[0]!.replies?.[0]).toMatchObject({ from: 'agent', text: 'Friday.' })
  })

  test('serve refuses a missing file and a file whose id a document beside it has', async () => {
    const missing = captureContext({ cwd: dir })
    expect(await serveMain(['nope.md', '--port', '0'], missing)).toBe(2)
    expect(missing.io.err).toContain('no file nope.md')
    writeFileSync(join(dir, 'plan.json'), '{"blocks":[]}')
    const clash = captureContext({ cwd: dir })
    expect(await serveMain(['Plan.md', '--port', '0'], clash)).toBe(2)
    expect(clash.io.err).toContain('plan.json beside Plan.md')
    rmSync(join(dir, 'plan.json'))
    writeFileSync(join(dir, 'plan_.md'), '# Other\n')
    const twin = captureContext({ cwd: dir })
    expect(await serveMain(['Plan.md', '--port', '0'], twin)).toBe(2)
    expect(twin.io.err).toContain('plan_.md beside Plan.md has the same document id')
    expect(existsSync(join(dir, 'plan.answers.json'))).toBe(false)
  })
})
