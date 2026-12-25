/**
 * The memory store (lib/store.ts): with PARLEY_STORE set, the commands that read and write
 * documents and answers files do so through `parley store`, and nothing lands on disk. The store
 * runs as a child process, because the CLI's client blocks its own thread while it waits.
 */
import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'
import { etag } from '@osdlc/etag-write'

import { main as parley } from '../src/cli.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { storeRead, storeWrite } from '../src/lib/store.ts'
import { NODE_TS } from './node-ts.ts'

const entry = join(import.meta.dirname, '../scripts/bundle-entry.ts')
let child: ChildProcess
let dir: string

beforeAll(async () => {
  child = spawn(process.execPath, [...NODE_TS, entry, 'store'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const url = await new Promise<string>((resolve, reject) => {
    let out = ''
    child.stdout!.on('data', (c: Buffer) => {
      out += c.toString()
      const m = /PARLEY_STORE=(\S+)/.exec(out)
      if (m) resolve(m[1]!)
    })
    child.once('exit', (code) => reject(new Error(`parley store exited with ${code}`)))
  })
  process.env.PARLEY_STORE = url
}, 30_000)

afterAll(() => {
  delete process.env.PARLEY_STORE
  child.kill('SIGTERM')
})

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-store-')))
  return () => rmSync(dir, { recursive: true, force: true })
})

async function run(args: string[]) {
  let out = ''
  let err = ''
  const ctx = {
    cwd: dir,
    env: { PARLEY_HINTS: '0' },
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
  } as unknown as CliContext
  const code = await parley(args, ctx)
  return { code, out, err }
}

const docPath = (id: string) => join(dir, 'docs/parley', `${id}.json`)

describe('the memory store', () => {
  test('new, add, set, get and check work, and nothing is written to disk', async () => {
    expect((await run(['new', 'plan', '--title', 'The plan'])).code).toBe(0)
    const added = await run([
      'add',
      'plan',
      '--in',
      'plan',
      'id=goals',
      'type=prose',
      'text=Ship it.',
    ])
    expect(added.code, added.err).toBe(0)
    expect((await run(['set', 'plan', 'goals', 'text=Ship it on Friday.'])).code).toBe(0)

    const outline = await run(['get', 'plan'])
    expect(outline.code).toBe(0)
    expect(outline.out).toContain('goals')
    expect((await run(['get', 'plan', 'goals', '--field', 'text'])).out).toContain(
      'Ship it on Friday.',
    )
    const checked = await run(['check', docPath('plan')])
    expect(checked.code, checked.out + checked.err).toBe(0)

    expect(existsSync(join(dir, 'docs'))).toBe(false)
    expect(readdirSync(dir)).toEqual([])
    expect(
      JSON.parse(storeRead(docPath('plan'))).blocks.map((b: { id: string }) => b.id),
    ).toContain('goals')
  })

  test('new refuses an id the store already holds', async () => {
    expect((await run(['new', 'twice'])).code).toBe(0)
    const again = await run(['new', 'twice'])
    expect(again.code).toBe(1)
    expect(again.out + again.err).toContain('already exists')
  })

  test('a write based on an old version is refused', () => {
    storeWrite(join(dir, 'x.json'), 'one', null)
    expect(() => storeWrite(join(dir, 'x.json'), 'two', etag('stale'))).toThrow()
    storeWrite(join(dir, 'x.json'), 'two', etag('one'))
    expect(storeRead(join(dir, 'x.json'))).toBe('two')
  })

  test('answers reads what was saved to the store, and a reply lands there', async () => {
    expect((await run(['new', 'ask'])).code).toBe(0)
    const answers = emptyAnswers('ask')
    const file = join(dir, 'docs/parley/ask.answers.json')
    const comment = {
      id: 'c1',
      node: 'ask',
      text: 'Is Friday right?',
      at: '2026-11-03T00:00:00.000Z',
      sent: '2026-11-03T00:00:01.000Z',
    }
    storeWrite(file, JSON.stringify({ ...answers, comments: [comment] }))

    const read = await run(['answers', 'ask'])
    expect(read.code, read.err).toBe(0)
    expect(read.out).toContain('Is Friday right?')

    const reply = await run(['answers', 'ask', '--reply', 'c1', '--text', 'Yes, Friday.'])
    expect(reply.code, reply.out + reply.err).toBe(0)
    expect(storeRead(file)).toContain('Yes, Friday.')
    expect(existsSync(join(dir, 'docs'))).toBe(false)
  })

  test('answers --wait is refused, since it watches files on disk', async () => {
    expect((await run(['new', 'w'])).code).toBe(0)
    const r = await run(['answers', 'w', '--wait'])
    expect(r.code).toBe(1)
    expect(r.out + r.err).toContain('PARLEY_STORE')
  })
})
