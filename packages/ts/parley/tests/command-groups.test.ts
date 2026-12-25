/**
 * The command groups, `parley help`, and the `--json` envelope and `next:` hints on check, render,
 * schema, answers and serve. Commands run in process; serve runs as a child because it does not
 * return until it is stopped.
 */
// Long-lived process management: `serve` runs until killed; the rest run in process.
import { spawn } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'

import { main as answers } from '../src/commands/answers.ts'
import { main as check } from '../src/commands/check.ts'
import { main as help } from '../src/commands/help.ts'
import { main as render } from '../src/commands/render.ts'
import { main as schema } from '../src/commands/schema.ts'
import { main as parley } from '../src/cli.ts'
import { SHARE_GROUPS } from '../src/commands/share.ts'
import { NODE_TS } from './node-ts.ts'

const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')

/** Whether this tree has the `share` group: the published package's tree does not (share-off.ts). */
const SHARE = SHARE_GROUPS.length > 0

async function run(
  cmd: (argv: readonly string[], ctx: CliContext) => number | Promise<number>,
  args: string[],
  cwd: string,
  env: Record<string, string | undefined> = {},
) {
  let out = ''
  let err = ''
  const ctx = {
    cwd,
    env,
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
  } as unknown as CliContext
  const code = await cmd(args, ctx)
  return { code, out, err }
}
const parse = (s: string) => JSON.parse(s) as Record<string, any>

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-17',
  blocks: [{ type: 'prose', id: 'tk2', text: 'Hello.' }],
  questions: [{ id: 'q-name', kind: 'text', prompt: 'Name?' }],
}
const BAD = { ...DOC, id: 'bad', blocks: [{ type: 'prose', id: 'p1' }] }
const SENT = '2026-10-17T00:00:00Z'

let dir: string
let docs: string
beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-groups-')))
  docs = join(dir, 'docs', 'parley')
  mkdirSync(docs, { recursive: true })
  writeFileSync(join(docs, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(docs, 'bad.json'), JSON.stringify(BAD))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const answersFile = (over: Record<string, unknown>) =>
  writeFileSync(
    join(docs, 'demo.answers.json'),
    JSON.stringify({
      doc: 'demo',
      updated: 't',
      verdict: 'reviewing',
      comments: [],
      choices: {},
      ...over,
    }),
  )

describe('bare parley and --help', () => {
  test('print the groups, one line each, and a next step; exit 0', async () => {
    for (const args of [[], ['--help'], ['-h']]) {
      const r = await run(parley, args, dir)
      expect(r.code).toBe(0)
      const lines = r.out.trimEnd().split('\n')
      expect(lines.map((l) => l.split(/\s+/)[0])).toEqual([
        'find',
        'write',
        'review',
        'setup',
        'store',
        ...(SHARE ? ['share'] : []),
        'help',
        'next:',
      ])
      expect(r.out).toMatch(/^setup +trust \(experimental\)$/m)
      expect(r.out).toMatch(/^store +store \(experimental\)$/m)
      if (SHARE) expect(r.out).toMatch(/^share +share · revoke \(not built\)$/m)
      expect(r.out).toContain('next: parley blocks')
      expect(r.err).toBe('')
    }
  })
  test('lists only commands that exist', async () => {
    const out = (await run(parley, [], dir)).out
    for (const name of ['edit']) expect(out).not.toContain(name)
  })
  test('--json lists the groups', async () => {
    const j = parse((await run(parley, ['--json'], dir)).out)
    expect(j).toMatchObject({ v: 1, ok: true, command: 'parley' })
    expect(j.groups.map((g: any) => g.name)).toEqual([
      'find',
      'write',
      'review',
      'setup',
      'store',
      ...(SHARE ? ['share'] : []),
      'help',
    ])
    if (SHARE) expect(j.groups.find((g: any) => g.name === 'share').built).toBe(false)
    expect(j.groups.find((g: any) => g.name === 'setup').experimental).toBe(true)
    expect(j.groups.find((g: any) => g.name === 'store').experimental).toBe(true)
    expect(j.groups[0].commands).toEqual(['blocks', 'blocks search', 'block', 'schema'])
  })
  test('a leading --json goes to the command that follows', async () => {
    const j = parse((await run(parley, ['--json', 'blocks'], dir)).out)
    expect(j).toMatchObject({ ok: true, command: 'blocks' })
    expect(j.categories).toBeTruthy()
  })
  test('PARLEY_HINTS=0 drops the next step', async () => {
    const r = await run(parley, [], dir, { PARLEY_HINTS: '0' })
    expect(r.out).not.toContain('next:')
    expect(parse((await run(parley, ['--json'], dir, { PARLEY_HINTS: '0' })).out).next).toEqual([])
  })
  test('an unknown command is a usage error, as JSON when asked', async () => {
    const r = await run(parley, ['nope'], dir)
    expect(r.code).toBe(2)
    expect(r.err).toContain('unknown command "nope"')
    const j = await run(parley, ['nope', '--json'], dir)
    expect(j.code).toBe(2)
    expect(parse(j.out)).toMatchObject({ ok: false, error: { code: 'usage' } })
  })
})

describe.skipIf(!SHARE)('share and revoke', () => {
  test.each(['share', 'revoke'])('%s says it is not built and exits 2', async (name) => {
    const r = await run(parley, [name, 'demo'], dir)
    expect(r.code).toBe(2)
    expect(r.err).toContain(`${name} is designed, not built`)
    const j = await run(parley, [name, 'demo', '--json'], dir)
    expect(parse(j.out)).toMatchObject({ ok: false, command: name, error: { code: 'not-built' } })
  })
})

describe('parley help', () => {
  const topics = [
    'concepts',
    'ids',
    'loop',
    'writing',
    'answers',
    'json',
    'trust',
    'keep',
    'glossary',
  ]
  test('lists the topics', async () => {
    const r = await run(help, [], dir)
    expect(r.code).toBe(0)
    for (const t of topics) expect(r.out).toMatch(new RegExp(`^${t}\\s`, 'm'))
    expect(r.out).toContain('next: parley help concepts')
    const j = parse((await run(help, ['--json'], dir)).out)
    expect(j.topics.map((t: any) => t.name)).toEqual(topics)
  })
  test.each(topics)('%s prints text and a next step', async (t) => {
    const r = await run(help, [t], dir)
    expect(r.code).toBe(0)
    expect(r.out.length).toBeGreaterThan(100)
    expect(r.out).toContain('next: ')
    const j = parse((await run(help, [t, '--json'], dir)).out)
    expect(j).toMatchObject({ ok: true, command: 'help', topic: t })
    expect(j.text ?? j.words).toBeTruthy()
  })
  test('ids names the id warning check gives', async () => {
    expect((await run(help, ['ids'], dir)).out).toContain(
      'parley check warns on an id with whitespace or any of # [ ] : =',
    )
    const doc = { ...DOC, id: 'odd', blocks: [{ type: 'prose', id: 'a b', text: 'Hi.' }] }
    const file = join(dir, 'odd.json')
    writeFileSync(file, JSON.stringify(doc))
    const r = await run(check, [file], dir, { PARLEY_HINTS: '0' })
    expect(r.code).toBe(0)
    expect(r.out).toContain('warning: blocks[0] (prose a b): id "a b" holds whitespace')
  })
  test('the json topic names the reserved keys', async () => {
    const out = (await run(help, ['json'], dir)).out
    for (const k of ['v', 'ok', 'command', 'warnings', 'next', 'error'])
      expect(out).toMatch(new RegExp(`^  ${k}\\s`, 'm'))
  })
  test('every command a topic tells you to run exists', async () => {
    for (const t of ['concepts', 'ids', 'loop', 'writing', 'json']) {
      const out = (await run(help, [t], dir)).out
      for (const m of out.matchAll(/parley (\w+)/g))
        expect(
          [
            'blocks',
            'block',
            'new',
            'get',
            'set',
            'add',
            'remove',
            'move',
            'apply',
            'check',
            'serve',
            'open',
            'status',
            'stop',
            'answers',
            'render',
            'schema',
            'help',
            'with',
            'share',
            'revoke',
          ],
          `${t}: ${m[0]}`,
        ).toContain(m[1])
    }
  })
  test('glossary lists words and prints one entry', async () => {
    const all = await run(help, ['glossary'], dir)
    expect(all.out).toContain('Reviewer')
    const one = await run(help, ['glossary', 'reviewer'], dir)
    expect(one.out.startsWith('Reviewer\n')).toBe(true)
    expect(one.out).toContain('**Means**')
    expect(one.out).not.toContain('### ')
    const two = await run(help, ['glossary', 'ask', 'back'], dir)
    expect(two.code).toBe(2)
    const dashed = await run(help, ['glossary', 'ask-back'], dir)
    expect(dashed.out.startsWith('Ask back\n')).toBe(true)
  })
  test('an unknown topic or word fails with the nearest', async () => {
    const t = await run(help, ['concept'], dir)
    expect(t.code).toBe(1)
    expect(t.err).toContain('no help topic "concept"')
    expect(t.err).toContain('next: parley help concepts  did you mean')
    const w = await run(help, ['glossary', 'reviewr', '--json'], dir)
    expect(parse(w.out)).toMatchObject({ ok: false, error: { code: 'unknown-word' } })
  })
})

describe('check', () => {
  test('text keeps its lines and adds a next step', async () => {
    const r = await run(check, ['docs/parley/demo.json'], dir)
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/^docs\/parley\/demo\.json: ok\nnext: parley serve {2}show it/)
  })
  test('a failure points at the item it names, then the block type', async () => {
    const r = await run(check, ['docs/parley/bad.json'], dir)
    expect(r.code).toBe(1)
    expect(r.out).toContain('1 problem')
    expect(r.out).toContain('next: parley get docs/parley/bad.json p1')
    expect(r.out).toMatch(/^ {6}parley block prose/m)
  })
  test('a file that cannot be read names no block, so there is no hint', async () => {
    const r = await run(check, ['nope.json'], dir)
    expect(r.code).toBe(1)
    expect(r.out).not.toContain('next:')
    expect(parse((await run(check, ['nope.json', '--json'], dir)).out).next).toEqual([])
  })
  test('--json is one envelope for all files', async () => {
    const r = await run(check, ['docs/parley/demo.json', 'docs/parley/bad.json', '--json'], dir)
    expect(r.code).toBe(1)
    const j = parse(r.out)
    expect(j).toMatchObject({ v: 1, ok: false, command: 'check', error: { code: 'check-failed' } })
    expect(j.files.map((f: any) => [f.file, f.ok])).toEqual([
      ['docs/parley/demo.json', true],
      ['docs/parley/bad.json', false],
    ])
    expect(j.files[1].errors[0]).toContain('`text` is required')
    expect(j.next.map((h: any) => h.run)).toEqual([
      'parley get docs/parley/bad.json p1',
      'parley block prose',
    ])
    expect(r.out.trimEnd().split('\n')).toHaveLength(1)
  })
  test('--json on success; a missing file is a failed file, not a crash', async () => {
    const ok = parse((await run(check, ['docs/parley/demo.json', '--json'], dir)).out)
    expect(ok).toMatchObject({ ok: true, files: [{ ok: true, errors: [] }], warnings: [] })
    const gone = await run(check, ['nope.json', '--json'], dir)
    expect(gone.code).toBe(1)
    expect(parse(gone.out).files[0].errors).toEqual(['file not found'])
  })
  test('no documents is a usage error, as JSON when asked', async () => {
    const r = await run(check, ['--json'], dir)
    expect(r.code).toBe(2)
    expect(parse(r.out)).toMatchObject({ ok: false, error: { code: 'usage' } })
  })
})

describe('render', () => {
  test('with no --out the page is stdout and the hint is on stderr', async () => {
    const r = await run(render, ['docs/parley/demo.json'], dir)
    expect(r.out.startsWith('<!doctype html>')).toBe(true)
    expect(r.out).not.toContain('next:')
    expect(r.err).toContain('next: parley serve')
  })
  test('with --out the hint follows the confirmation on stdout', async () => {
    const r = await run(render, ['docs/parley/demo.json', '--out', 'out.md'], dir)
    expect(r.code).toBe(0)
    expect(readFileSync(join(dir, 'out.md'), 'utf8')).toContain('Hello.')
    expect(r.out).toMatch(/^next: parley serve/)
  })
  test('--json with --out names the file; without it carries the page', async () => {
    const a = parse(
      (await run(render, ['docs/parley/demo.json', '--out', 'o.md', '--json'], dir)).out,
    )
    expect(a).toMatchObject({ ok: true, command: 'render', format: 'markdown', out: 'o.md' })
    expect(a.content).toBeUndefined()
    const b = parse((await run(render, ['docs/parley/demo.json', '--json'], dir)).out)
    expect(b).toMatchObject({ format: 'html' })
    expect(b.content.startsWith('<!doctype html>')).toBe(true)
  })
  test('failures use the envelope with --json', async () => {
    const gone = await run(render, ['missing.json', '--json'], dir)
    expect(gone.code).toBe(1)
    expect(parse(gone.out)).toMatchObject({ ok: false, error: { code: 'not-found' } })
    const bad = await run(render, ['docs/parley/bad.json', '--json'], dir)
    expect(parse(bad.out)).toMatchObject({ ok: false, error: { code: 'cannot-draw' } })
    expect(parse(bad.out).next[0].run).toBe('parley check docs/parley/bad.json')
  })
})

describe('schema', () => {
  test('a block type prints the schema and points to block on stderr', async () => {
    const r = await run(schema, ['matrix'], dir)
    expect(parse(r.out).properties).toBeTruthy()
    expect(r.err).toBe('also: parley block matrix\n')
    expect((await run(schema, ['matrix'], dir, { PARLEY_HINTS: '0' })).err).toBe('')
  })
  test('the whole document prints no pointer', async () => {
    expect((await run(schema, [], dir)).err).toBe('')
  })
  test('--json wraps the schema or the markdown', async () => {
    const a = parse((await run(schema, ['matrix', '--json'], dir)).out)
    expect(a).toMatchObject({ ok: true, command: 'schema', name: 'matrix' })
    expect(a.schema.properties).toBeTruthy()
    expect(a.next[0].run).toBe('parley block matrix')
    const m = parse((await run(schema, ['--md', '--json'], dir)).out)
    expect(typeof m.markdown).toBe('string')
  })
  test('an unknown type is a usage error', async () => {
    const r = await run(schema, ['zzz', '--json'], dir)
    expect(r.code).toBe(2)
    expect(parse(r.out).error.code).toBe('usage')
  })
})

describe('answers', () => {
  test('the digest lists the reply to make as the next step', async () => {
    answersFile({
      comments: [{ id: 'c1', node: 'tk2', text: 'Why?', sent: SENT, created: SENT }],
    })
    const r = await run(answers, ['demo'], dir)
    expect(r.code).toBe(0)
    expect(r.out).toContain('next: parley answers demo --reply c1 --text "..."')
    expect(r.out).toContain('then listen for the next send')
  })
  test('--json keeps the digest fields at the top level and adds the reserved ones', async () => {
    const j = parse((await run(answers, ['demo', '--json'], dir)).out)
    expect(j).toMatchObject({
      v: 1,
      ok: true,
      command: 'answers',
      doc: 'demo',
      verdict: 'reviewing',
    })
    expect(j.pending).toHaveLength(1)
    expect(j.questions['q-name']).toBeTruthy()
    expect(j.revision).toBe(1)
    expect(j.next[0].run).toBe('parley answers demo --reply c1 --text "..."')
    const old = parse((await run(answers, ['demo', '--output', 'json'], dir)).out)
    expect(old.pending).toHaveLength(1)
  })
  test('the verdict picks the next step once nothing waits', async () => {
    answersFile({ verdict: 'changes-requested', finished: SENT })
    expect((await run(answers, ['demo'], dir)).out).toContain(
      'next: parley answers demo --new-round',
    )
    answersFile({ verdict: 'approved', finished: SENT })
    expect((await run(answers, ['demo'], dir)).out).toContain(
      'next: parley render docs/parley/demo.json --out demo.md',
    )
    answersFile({})
    expect((await run(answers, ['demo'], dir)).out).toContain('next: parley answers demo --wait')
  })
  test('a reply and a new round print a next step; --json prints the envelope', async () => {
    answersFile({
      comments: [{ id: 'c1', node: 'tk2', text: 'Why?', sent: SENT, created: SENT }],
    })
    const r = await run(answers, ['demo', '--reply', 'c1', '--text', 'Because.'], dir)
    expect(r.out).toMatch(/^replied to c1\nnext: parley answers demo --wait/)
    const j = parse(
      (await run(answers, ['demo', '--reply', 'c1', '--text', 'Again.', '--json'], dir)).out,
    )
    expect(j).toMatchObject({ ok: true, command: 'answers', op: 'reply', thread: 'c1' })
    answersFile({ verdict: 'approved', finished: SENT })
    const n = parse((await run(answers, ['demo', '--new-round', '--json'], dir)).out)
    expect(n).toMatchObject({ ok: true, op: 'new-round', changed: true })
  })
  test('failures use the envelope with --json and keep their text without it', async () => {
    const gone = await run(answers, ['nope', '--json'], dir)
    expect(gone.code).toBe(1)
    expect(parse(gone.out)).toMatchObject({ ok: false, error: { code: 'no-document' } })
    const text = await run(answers, ['nope'], dir)
    expect(text.err.startsWith('parley answers: no document nope in ')).toBe(true)
    answersFile({
      comments: [{ id: 'c1', node: 'tk2', text: 'Why?', sent: SENT, created: SENT }],
    })
    const miss = await run(answers, ['demo', '--reply', 'zz', '--text', 'x', '--json'], dir)
    expect(parse(miss.out)).toMatchObject({
      ok: false,
      error: { code: 'no-thread', candidates: ['c1'] },
    })
    const plain = await run(answers, ['demo', '--reply', 'zz', '--text', 'x'], dir)
    expect(plain.err.startsWith('no comment or question with id "zz"\n')).toBe(true)
    const usage = await run(answers, ['demo', '--text', 'x', '--json'], dir)
    expect(usage.code).toBe(2)
    expect(parse(usage.out).error.code).toBe('usage')
  })
  test('--mark-read that fails still prints one object', async () => {
    answersFile({})
    chmodSync(docs, 0o555)
    try {
      const r = await run(answers, ['demo', '--mark-read', '--json'], dir)
      if (r.code === 0) return // a user that ignores directory modes (root) cannot make the write fail
      expect(r.code).toBe(1)
      expect(r.out.trimEnd().split('\n')).toHaveLength(1)
      expect(parse(r.out)).toMatchObject({ ok: false, doc: 'demo', error: { code: 'failed' } })
    } finally {
      chmodSync(docs, 0o755)
    }
  })
  test('--wait --json prints one envelope per send; a timeout is an envelope too', async () => {
    answersFile({
      comments: [{ id: 'c1', node: 'tk2', text: 'Why?', sent: SENT, created: SENT }],
    })
    const r = await run(answers, ['demo', '--wait', '--json'], dir)
    expect(r.code).toBe(0)
    const j = parse(r.out)
    expect(j).toMatchObject({ ok: true, command: 'answers', doc: 'demo' })
    expect(j.sends[0]).toMatchObject({ id: 'c1', kind: 'comment' })
    expect(r.err).not.toContain('next:')
    answersFile({})
    const t = await run(answers, ['demo', '--wait', '--timeout', '1', '--json'], dir)
    expect(t.code).toBe(10)
    expect(parse(t.out)).toMatchObject({ ok: false, error: { code: 'timeout' } })
  })
})

describe('serve', () => {
  test('--json prints one envelope when the server is up', async () => {
    // Long-lived process: serve runs until killed.
    const child = spawn(
      process.execPath,
      [...NODE_TS, ENTRY, 'serve', docs, '--port', '0', '--json'],
      { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    try {
      let out = ''
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`no output: ${out}`)), 10_000)
        child.stdout.on('data', (d) => {
          out += d
          if (out.includes('\n')) {
            clearTimeout(t)
            resolve()
          }
        })
      })
      const j = parse(out.split('\n')[0]!)
      expect(j).toMatchObject({ v: 1, ok: true, command: 'serve', dir: docs })
      expect(j.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
      expect(j.documents).toEqual(['bad', 'demo'])
      expect(j.next[0].run).toBe('parley answers bad --wait')
    } finally {
      child.kill()
    }
  }, 30_000)
  test('text prints the link and a next step with a real id', async () => {
    const child = spawn(process.execPath, [...NODE_TS, ENTRY, 'serve', '--port', '0'], {
      cwd: dir,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    try {
      let out = ''
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`no output: ${out}`)), 10_000)
        child.stdout.on('data', (d) => {
          out += d
          if (out.includes('next:')) {
            clearTimeout(t)
            resolve()
          }
        })
      })
      expect(out).toMatch(/^parley: http:\/\/127\.0\.0\.1:\d+\//)
      expect(out).toContain('next: parley answers bad --wait  listen in the background')
    } finally {
      child.kill()
    }
  }, 30_000)
  test('a bad port is a usage error, as JSON when asked', async () => {
    const r = await run(parley, ['serve', '--port', 'x', '--json'], dir)
    expect(r.code).toBe(2)
    expect(parse(r.out).error.code).toBe('usage')
  })
})
