/**
 * The field notes (what `parley block` and `parley schema` say about each field) are not in the
 * bundle: the words are read from `reference-notes.json` beside it, and the enums stay in the
 * bundle. These tests pin the output of `block`, `blocks` and `schema` (hashes in
 * `fixtures/block-output.json`) in the source and in the built skill under node and, when it is
 * installed, bun; and hold that the commands still run when the file is absent or malformed.
 * After an intended change to a note or a block, regenerate the hashes with
 * `PARLEY_UPDATE_GOLDEN=1 npx vitest run tests/block-notes.test.ts`.
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { afterAll, describe, expect, test } from 'vitest'

import { BLOCK_TYPES } from '../src/blocks/index.ts'
import { proseOf } from '../src/lib/notes-types.ts'
import { BLOCK_NOTES, type Notes, PART_NOTES } from '../src/lib/reference-notes.ts'
import { commandLines, runLine } from './block-output.ts'

/** The skill folder `pnpm run bundle` builds. */
const SKILL = join(import.meta.dirname, '../build/skill/parley')
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)
const GOLDEN = join(import.meta.dirname, 'fixtures', 'block-output.json')
const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, string>

/** The environment every runtime gets: PATH only. A shim on PATH picks its version from it. */
const ENV = { PATH: process.env.PATH ?? '' }

const run = (exe: string, dir: string, file: string, args: string[]) =>
  spawnRunner(exe).run(
    [...(/^deno(\.exe)?$/i.test(basename(exe)) ? ['run', '-A'] : []), join(dir, file), ...args],
    { cwd: dir, env: ENV },
  )

/** Runs a copy of the bundle: stdout, stderr and the exit code as `runLine` writes them. */
function bundle(dir: string, args: string[], exe = process.execPath, file = 'parley.mjs'): string {
  const r = run(exe, dir, file, args)
  return `${r.exitCode}\n${r.stdout}\n---\n${r.stderr}`
}

/**
 * The path of the runtime `exe` runs, `exe` itself when the probe prints no path (the tests then run
 * through the shim), or undefined when it is not installed. A shim on PATH (proto, mise) can print
 * its own line before the runtime starts, now and then, and that line lands in the output of one
 * command line. So the tests run the real binary.
 */
function runtimePath(exe: string, probe: string[]): string | undefined {
  try {
    const r = spawnRunner(exe).run(probe, { cwd: process.cwd(), env: ENV })
    if (r.exitCode !== 0) return undefined
    const path = r.stdout.trim().split('\n').pop() ?? ''
    return isAbsolute(path) && existsSync(path) ? path : exe
  } catch {
    return undefined
  }
}
const BUN = runtimePath('bun', ['--print', 'process.execPath'])
const DENO = runtimePath('deno', ['eval', 'console.log(Deno.execPath())'])

describe('pinned output', () => {
  test('the golden holds every command line', async () => {
    if (process.env.PARLEY_UPDATE_GOLDEN) {
      const next: Record<string, string> = {}
      for (const l of commandLines()) next[l.join(' ')] = hash(await runLine(l))
      writeFileSync(GOLDEN, `${JSON.stringify(next, null, 2)}\n`)
      return
    }
    expect(Object.keys(golden).sort()).toEqual(
      commandLines()
        .map((l) => l.join(' '))
        .sort(),
    )
  })
  test('source', async () => {
    if (process.env.PARLEY_UPDATE_GOLDEN) return
    for (const line of commandLines())
      expect(hash(await runLine(line)), line.join(' ')).toBe(golden[line.join(' ')])
  })
  const built = (exe: string) => () => {
    if (process.env.PARLEY_UPDATE_GOLDEN) return
    for (const line of commandLines())
      expect(hash(bundle(SKILL, line, exe)), line.join(' ')).toBe(golden[line.join(' ')])
  }
  test('built skill under node, every line', { timeout: 300_000 }, built(process.execPath))
  test.skipIf(!BUN)('built skill under bun, every line', { timeout: 300_000 }, built(BUN!))
  test('the notes file holds the words of the source notes', () => {
    const file = JSON.parse(readFileSync(join(SKILL, 'reference-notes.json'), 'utf8'))
    expect(file).toEqual(JSON.parse(JSON.stringify(proseOf({ PART_NOTES, BLOCK_NOTES }))))
    expect(JSON.stringify(file)).not.toContain('"enums"')
  })
})

describe('through a symlink', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-link-')))
  mkdirSync(join(dir, 'bin'))
  symlinkSync(join(SKILL, 'parley.mjs'), join(dir, 'bin', 'parley'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const want = bundle(SKILL, ['block', 'table'])
  test('node finds the notes', () => {
    expect(bundle(dir, ['block', 'table'], process.execPath, 'bin/parley')).toBe(want)
  })
  test.skipIf(!BUN)('bun finds the notes', () => {
    expect(bundle(dir, ['block', 'table'], BUN!, 'bin/parley')).toBe(want)
  })
  test.skipIf(!DENO)('deno finds the notes', () => {
    expect(bundle(dir, ['block', 'table'], DENO!, 'bin/parley')).toBe(want)
  })
})

/** The first block field that takes a fixed list. */
const ENUM = (() => {
  for (const [type, n] of Object.entries(BLOCK_NOTES as Record<string, Notes>))
    for (const path of Object.keys(n.enums ?? {})) return { type, path }
  throw new Error('no block field has an enum')
})()

describe.each([
  ['absent', undefined],
  ['not JSON', 'not json'],
  ['an empty object', '{}'],
  ['an array', '[]'],
  ['notes of the wrong shape', '{"PART_NOTES":{"block":{"about":1}},"BLOCK_NOTES":{}}'],
])('with the notes file %s', (_, text) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-nonotes-')))
  copyFileSync(join(SKILL, 'parley.mjs'), join(dir, 'parley.mjs'))
  if (text !== undefined) writeFileSync(join(dir, 'reference-notes.json'), text)
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const where = join(dir, 'reference-notes.json')

  test('block <type> prints the fields and says where the notes belong', () => {
    for (const type of BLOCK_TYPES) {
      const out = bundle(dir, ['block', type])
      expect(out, type).toMatch(/^0\n/)
      expect(out, type).toContain(`${type} ·`)
      expect(out, type).toContain('fields (every block also takes')
      expect(out, type).toContain(where)
    }
  })
  test('block --json names the missing file', () => {
    const r = run(process.execPath, dir, 'parley.mjs', ['block', 'table', '--json'])
    expect(r.exitCode).toBe(0)
    expect(JSON.parse(r.stdout).notesMissing).toBe(where)
  })
  test('the enums of a field stay', () => {
    const r = run(process.execPath, dir, 'parley.mjs', [
      'block',
      ENUM.type,
      '--field',
      ENUM.path,
      '--json',
    ])
    expect(r.exitCode).toBe(0)
    expect(JSON.parse(r.stdout).field.allowed).toEqual(
      (BLOCK_NOTES as Record<string, Notes>)[ENUM.type]!.enums![ENUM.path],
    )
  })
  test('the page and check do not need it', () => {
    const doc = join(SKILL, 'examples', 'sql', 'orders-query.json')
    expect(bundle(dir, ['check', doc])).toMatch(/^0\n.*ok/)
    const r = run(process.execPath, dir, 'parley.mjs', ['render', doc])
    expect(r.exitCode).toBe(0)
    expect(r.stderr).not.toContain('notes')
  })
})
