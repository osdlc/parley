/**
 * CLI messages an agent can act on: a `--reply` miss lists the pending ids, a text answer reads as
 * `answered: "…"` in the digest (`--wait` reports only the `[verdict]` line), `--version`, a closed pipe
 * on `render`, `--link` with a `=` in the href, and the index of a folder whose documents are in
 * subfolders. Runs the real script.
 */
// Long-lived process management: `serve` runs until killed; one-shot runs go through the seam.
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
import { spawnRunner } from '@osdlc/command-seam'

import { nestedMessage } from '../src/lib/index-page.ts'
import { nestedDocs, startServer } from '../src/commands/serve.ts'
import { NODE_TS } from './node-ts.ts'

const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')
const node = spawnRunner(process.execPath)
const sh = spawnRunner('bash')
const cli = (...args: string[]) => node.run([...NODE_TS, ENTRY, ...args], { cwd: dir })

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-17',
  blocks: [{ type: 'prose', id: 'tk2', text: 'Hello.' }],
  questions: [{ id: 'q-name', kind: 'text', prompt: 'Name?' }],
}
const SENT = '2026-10-17T00:00:00Z'
const answersBody = (over: Record<string, unknown>) =>
  JSON.stringify({
    doc: 'demo',
    updated: 't',
    verdict: 'reviewing',
    comments: [],
    choices: {},
    ...over,
  })

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-cli-messages-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('--action', () => {
  test('--action changed fails and lists revised', () => {
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({}))
    const r = cli('answers', 'demo', dir, '--reply', 'q-name', '--text', 'x', '--action', 'changed')
    expect(r.exitCode).toBe(2)
    expect(r.stderr).toContain('revised')
  })
})

describe('--reply miss', () => {
  test('caps a long list and strips control characters and escape sequences', () => {
    const comments = Array.from({ length: 300 }, (_, i) => ({
      id: `c${i}`,
      node: 'tk2',
      text: i === 0 ? '\x1b[31mred\x1b[0m\nline two\x07 ' + 'x'.repeat(200) : `Why ${i}?`,
      at: 't',
      sent: SENT,
    }))
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments }))
    const r = cli('answers', 'demo', dir, '--reply', 'nope', '--text', 'x')
    expect(r.exitCode).toBe(1)
    const lines = r.stderr.trimEnd().split('\n')
    expect(lines.length).toBeLessThan(30)
    expect(r.stderr).toContain(`... and 280 more; run \`parley answers demo ${dir}\` to see all`)
    expect([...r.stderr].some((c) => c < ' ' && c !== '\n')).toBe(false)
    expect(r.stderr).toContain('[comment] c0 on tk2: red line two xxx')
    expect(r.stderr).toContain('…')
  })

  test('lists the pending thread ids and says a node id is not one', () => {
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({
        comments: [{ id: 'cmvbvfqg7', node: 'tk2', text: 'Why?', at: 't', sent: SENT }],
      }),
    )
    const r = cli('answers', 'demo', dir, '--reply', 'tk2', '--text', 'x')
    expect(r.exitCode).toBe(1)
    expect(r.stderr).toContain('no comment or question with id "tk2"')
    expect(r.stderr).toContain('"tk2" is an item id')
    expect(r.stderr).toContain('[comment] cmvbvfqg7 on tk2')
    expect(r.stderr).toContain('Why?')
  })
  test('names a folder with a space, quoted, so the printed command works', () => {
    const spaced = join(dir, 'sp ace')
    mkdirSync(spaced, { recursive: true })
    writeFileSync(join(spaced, 'demo.json'), JSON.stringify(DOC))
    writeFileSync(join(spaced, 'demo.answers.json'), answersBody({}))
    const r = cli('answers', 'demo', spaced, '--reply', 'nope', '--text', 'x')
    expect(r.stderr).toContain(`run \`parley answers demo '${spaced}'\``)
  })
  test('leaves the folder out when it is the default', () => {
    mkdirSync(join(dir, 'docs/parley'), { recursive: true })
    writeFileSync(join(dir, 'docs/parley/demo.json'), JSON.stringify(DOC))
    writeFileSync(join(dir, 'docs/parley/demo.answers.json'), answersBody({}))
    const r = cli('answers', 'demo', '--reply', 'nope', '--text', 'x')
    expect(r.stderr).toContain('run `parley answers demo` to read the review')
  })
  test('says so when nothing is pending', () => {
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({}))
    const r = cli('answers', 'demo', dir, '--reply', 'nope', '--text', 'x')
    expect(r.exitCode).toBe(1)
    expect(r.stderr).toContain('Nothing is waiting for a reply')
  })
})

test('a text answer prints as answered: "<text>" in the digest, and --wait reports only the verdict', () => {
  // A text answer is not a message: before the verdict nothing wakes --wait, and the digest has no send tail.
  writeFileSync(
    join(dir, 'demo.answers.json'),
    answersBody({ choices: { 'q-name': { selected: [], note: 'orders_archive', at: 't' } } }),
  )
  const digest = cli('answers', 'demo', dir)
  expect(digest.stdout).toContain('answered: "orders_archive"')
  expect(digest.stdout).not.toContain('answered:  ·')
  expect(digest.stdout).not.toContain('not sent')
  expect(cli('answers', 'demo', dir, '--wait', '--timeout', '1').exitCode).toBe(10)
  // Finishing stamps it sent with the verdict; the wait line is the verdict, not the answer.
  writeFileSync(
    join(dir, 'demo.answers.json'),
    answersBody({
      verdict: 'changes-requested',
      finished: SENT,
      choices: { 'q-name': { selected: [], note: 'orders_archive', at: 't', sent: SENT } },
    }),
  )
  const wait = cli('answers', 'demo', dir, '--wait', '--timeout', '5')
  expect(wait.stdout).toContain('[verdict] changes-requested')
  expect(wait.stdout).not.toContain('[note]')
  expect(wait.stdout).not.toContain('(nothing)')
  expect(cli('answers', 'demo', dir).stdout).toContain('answered: "orders_archive"')
})

test('--version prints the package version and the build id, and exits 0', () => {
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'))
  const r = cli('--version')
  expect(r.exitCode).toBe(0)
  expect(r.stdout).toBe(`${pkg.version} (build source)\n`)
})

test('--where --json names the running file, and exits 0', () => {
  const r = cli('--where', '--json')
  expect(r.exitCode).toBe(0)
  expect(JSON.parse(r.stdout)).toMatchObject({
    name: 'parley',
    file: realpathSync(ENTRY),
    compiled: false,
  })
  expect(cli('--where').stdout).toContain(`file      ${realpathSync(ENTRY)}\n`)
})

describe('a closed pipe', () => {
  test.each([
    ['render', `render ${'$DOC'}`],
    ['schema', 'schema'],
  ])('%s | head -1 exits 0 with no stack trace', (_name, args) => {
    const doc = join(dir, 'demo.json')
    const r = sh.run(
      [
        '-c',
        `${[process.execPath, ...NODE_TS, ENTRY].join(' ')} ${args.replace('$DOC', doc)} | head -1; exit \${PIPESTATUS[0]:-0}`,
      ],
      { cwd: dir },
    )
    expect(r.exitCode).toBe(0)
    // The next-step hint is on stderr; a closed pipe adds nothing to it.
    expect(r.stderr).not.toMatch(/Error|EPIPE|\n\s+at /)
  })
})

describe('render --link', () => {
  const links = (...l: string[]) =>
    cli('render', join(dir, 'demo.json'), ...l.flatMap((x) => ['--link', x]))
  test('splits on the last =; with none, the string is the URL and the label', () => {
    const r = links('a?x=1=Docs', '/b')
    expect(r.exitCode).toBe(0)
    expect(r.stdout).toContain('<option value="a?x=1">Docs</option>')
    expect(r.stdout).toContain('<option value="/b">/b</option>')
    expect(links('a?x=1').stdout).toContain('<option value="a?x">1</option>')
  })
  test.each(['=Docs', 'a=', ''])('"%s" is a usage error', (l) => {
    const r = links(l)
    expect(r.exitCode).toBe(2)
    expect(r.stderr).toContain('needs a URL and a label')
  })
})

describe('an empty folder with documents in subfolders', () => {
  let root: string
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'parley-nested-'))
    mkdirSync(join(root, 'sub', 'deeper'), { recursive: true })
    mkdirSync(join(root, 'locked'))
    writeFileSync(join(root, 'sub', 'a.json'), JSON.stringify(DOC))
    writeFileSync(join(root, 'sub', 'deeper', 'b.json'), JSON.stringify(DOC))
    writeFileSync(join(root, 'sub', 'deeper', 'c.json'), JSON.stringify(DOC))
    mkdirSync(join(root, 'locked', 'in'))
    writeFileSync(join(root, 'locked', 'in', 'd.json'), JSON.stringify(DOC))
    chmodSync(join(root, 'locked'), 0o000)
  })
  afterAll(() => {
    chmodSync(join(root, 'locked'), 0o755)
    rmSync(root, { recursive: true, force: true })
  })

  test('the index names real subfolders and skips an unreadable one', async () => {
    const server = startServer({ dir: root, port: 0, root })
    try {
      const port = await server.ready
      const r = await fetch(`http://127.0.0.1:${port}/`)
      expect(r.status).toBe(200)
      const html = await r.text()
      expect(html).toContain('No documents in this folder, but 3 are in subfolders.')
      expect(html).toContain(`parley serve ${join(root, 'sub/deeper')}`)
      expect(html).not.toContain('&lt;subfolder&gt;')
    } finally {
      await server.close()
    }
  })

  test('says "at least" when the walk stops at its depth cap', () => {
    const deep = mkdtempSync(join(tmpdir(), 'parley-deep-'))
    try {
      mkdirSync(join(deep, 'a/b/c/d/e/f'), { recursive: true })
      writeFileSync(join(deep, 'a/x.json'), JSON.stringify(DOC))
      const n = nestedDocs(deep)
      expect(n).toMatchObject({ count: 1, atLeast: true, names: ['a'] })
      expect(nestedMessage(deep, n)).toContain('at least 1 are in subfolders')
    } finally {
      rmSync(deep, { recursive: true, force: true })
    }
  })

  test('does not say "at least" when the folder at the cap has no subfolders', () => {
    const deep = mkdtempSync(join(tmpdir(), 'parley-cap-'))
    try {
      mkdirSync(join(deep, 'a/b/c/d'), { recursive: true })
      mkdirSync(join(deep, 'a/.hidden/x/y/z'), { recursive: true })
      writeFileSync(join(deep, 'a/x.json'), JSON.stringify(DOC))
      expect(nestedDocs(deep)).toMatchObject({ count: 1, atLeast: false })
    } finally {
      rmSync(deep, { recursive: true, force: true })
    }
  })

  test('quotes a path with a space and prints one relative to the cwd', () => {
    const n = { count: 2, atLeast: false, names: ['sp ace', "it's", 'plain'] }
    expect(nestedMessage('/w/docs', n, '/w')).toBe(
      "2 are in subfolders. Serve one: parley serve 'docs/sp ace' or parley serve 'docs/it'\\''s' or parley serve docs/plain",
    )
  })

  test('serve prints the hint on stdout, also when the folder holds only a non-document .json', async () => {
    const only = mkdtempSync(join(tmpdir(), 'parley-only-json-'))
    try {
      mkdirSync(join(only, 'sub'))
      writeFileSync(join(only, 'sub', 'a.json'), JSON.stringify(DOC))
      writeFileSync(join(only, 'Config.json'), '{}')
      for (const [folder, count] of [
        [root, 3],
        [only, 1],
      ] as const) {
        // Long-lived process: serve runs until killed, which the capture-only command seam cannot do.
        const child = spawn(process.execPath, [...NODE_TS, ENTRY, 'serve', folder, '--port', '0'], {
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        try {
          let out = ''
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(() => reject(new Error(`no hint: ${out}`)), 10_000)
            child.stdout.on('data', (d) => {
              out += d
              if (out.includes('in subfolders')) {
                clearTimeout(t)
                resolve()
              }
            })
          })
          expect(out).toContain(`parley: no documents in ${folder}; ${count} `)
        } finally {
          child.kill()
        }
      }
    } finally {
      rmSync(only, { recursive: true, force: true })
    }
  }, 30_000)
})

describe('serve on a port that is taken', () => {
  test('prints one line and exits 1 instead of running on', async () => {
    const holder = startServer({ dir, port: 0, root: dir })
    try {
      const port = await holder.ready
      // Another folder: a second server on the holder's folder is refused before it binds.
      const other = mkdtempSync(join(tmpdir(), 'parley-taken-'))
      const child = spawn(
        process.execPath,
        [...NODE_TS, ENTRY, 'serve', other, '--port', String(port)],
        { cwd: dir },
      )
      let err = ''
      child.stderr.on('data', (d: Buffer) => (err += d.toString()))
      // A server that kept running would never exit; kill it so the test fails instead of hanging.
      const timer = setTimeout(() => child.kill('SIGKILL'), 15_000)
      const code = await new Promise<number | null>((done) => child.once('close', done))
      clearTimeout(timer)
      expect(code).toBe(1)
      // The dir is not a git checkout, so a first line says so; the failure is the last line.
      expect(err.trimEnd().split('\n').pop()).toBe(
        `parley serve: 127.0.0.1:${port} is already in use (try --port)`,
      )
    } finally {
      await holder.close()
    }
  })
})
