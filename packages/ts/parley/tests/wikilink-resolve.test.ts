/**
 * How a `[[wikilink]]` picks a file when several share its name, and how `parley check` reports it.
 * Rule: a path-qualified name matches that path; a bare name prefers the repo root, then the file
 * nearest the linking document (longest shared folder prefix), then the shortest path, then the
 * alphabetically first. `candidates` lists every file a name could mean, best first.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { checkFile } from '../src/commands/check.ts'
import { ProjectFiles } from '../src/lib/files.ts'

let base: string
let root: string
let withRoot: ProjectFiles
let noRoot: ProjectFiles

function put(rel: string, content = '# x\n') {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), content)
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'parley-wikilinks-'))
  root = join(base, 'repo')
  mkdirSync(root)
  spawnRunner('git').run(['init', '-q'], { cwd: root, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
  put('README.md')
  put('docs/planning/decisions/sdlc-cli/README.md')
  put('docs/guide/README.md')
  put('docs/guide/intro.md')
  put('docs/guide/deep/notes.md')
  put('docs/other/notes.md')
  put('a/dup.md')
  put('b/dup.md')
  put('b/c/dup.md')
  put('docs/guide/D-ABCD-first.md')
  put('docs/other/D-ABCD-second.md')
  spawnRunner('git').run(['add', '-A'], { cwd: root, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
  withRoot = new ProjectFiles(root)
  noRoot = withRoot
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('wikilink resolution with duplicate names', () => {
  test('the repo root wins over any nested file of the same name', () => {
    expect(withRoot.resolve('README')).toBe('README.md')
    expect(withRoot.resolve('README', 'docs/guide')).toBe('README.md')
    expect(withRoot.resolve('README.md', 'docs/planning/decisions/sdlc-cli')).toBe(
      'docs/planning/decisions/sdlc-cli/README.md',
    ) // .md with a folder is an explicit file beside the document
  })
  test('with no root file, the nearest to the document wins', () => {
    expect(noRoot.resolve('notes', 'docs/guide')).toBe('docs/guide/deep/notes.md')
    expect(noRoot.resolve('notes', 'docs/other')).toBe('docs/other/notes.md')
    expect(noRoot.resolve('dup', 'b/c')).toBe('b/c/dup.md')
    expect(noRoot.resolve('dup', 'b')).toBe('b/dup.md')
    expect(noRoot.resolve('dup', 'a')).toBe('a/dup.md')
  })
  test('with no folder to be near, the shortest path wins, then the alphabetical first', () => {
    expect(noRoot.resolve('dup')).toBe('a/dup.md')
    expect(noRoot.resolve('notes')).toBe('docs/other/notes.md')
    expect(noRoot.resolve('D-ABCD', 'docs/other')).toBe('docs/other/D-ABCD-second.md')
    expect(noRoot.resolve('D-ABCD')).toBe('docs/guide/D-ABCD-first.md')
  })
  test('a path-qualified name matches that path, however many files share the basename', () => {
    expect(withRoot.resolve('docs/planning/decisions/sdlc-cli/README')).toBe(
      'docs/planning/decisions/sdlc-cli/README.md',
    )
    expect(withRoot.resolve('guide/README')).toBe('docs/guide/README.md')
    expect(withRoot.resolve('other/notes')).toBe('docs/other/notes.md')
    expect(withRoot.resolve('c/dup')).toBe('b/c/dup.md')
    expect(withRoot.resolve('nope/dup')).toBeUndefined()
  })
  test('candidates lists every match, best first', () => {
    expect(withRoot.candidates('README', 'docs/guide')).toEqual([
      'README.md',
      'docs/guide/README.md',
      'docs/planning/decisions/sdlc-cli/README.md',
    ])
    expect(noRoot.candidates('dup', 'b')).toEqual(['b/dup.md', 'b/c/dup.md', 'a/dup.md'])
    expect(withRoot.candidates('guide/README')).toEqual(['docs/guide/README.md'])
    expect(withRoot.candidates('missing')).toEqual([])
  })
})

describe('parley check and ambiguous wikilinks', () => {
  const doc = (text: string) => {
    const path = join(root, 'docs/guide/check.json')
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(
      path,
      JSON.stringify({
        id: 'check',
        title: 'T',
        created: '2026-10-21',
        blocks: [{ type: 'prose', id: 'p', text }],
      }),
    )
    return checkFile(path)
  }
  test('warns and lists the files an ambiguous link could mean', () => {
    const r = doc('See [[README]].')
    expect(r.errors).toEqual([])
    const w = r.warnings.find((x) => x.includes('[[README]]'))
    expect(w).toContain('opens README.md, the repo root file')
    expect(w).toContain('[[guide/README]]')
    expect(w).toContain('[[sdlc-cli/README]]')
    expect(w).toContain('docs/guide/README.md')
    expect(w).toContain('docs/planning/decisions/sdlc-cli/README.md')
  })
  test('does not warn for a unique or a path-qualified link, or an unknown one', () => {
    const r = doc('[[intro]] [[guide/README]] [[missing]] [[intro|label]]')
    expect(r.warnings.filter((x) => x.includes('[['))).toEqual([])
  })
  test('skips links in code spans and in diff and code-flow blocks', () => {
    const path = join(root, 'docs/guide/code.json')
    writeFileSync(
      path,
      JSON.stringify({
        id: 'code',
        title: 'T',
        created: '2026-10-21',
        blocks: [
          { type: 'prose', id: 'p', text: 'Write `[[dup]]` to link.' },
          { type: 'diff', id: 'd', file: 'x.md', patch: '+[[dup]]' },
        ],
      }),
    )
    expect(checkFile(path).warnings.filter((x) => x.includes('[[dup]]'))).toEqual([])
  })
  test('warns once per name', () => {
    const r = doc('[[dup]] again [[dup]] and [[dup|label]]')
    expect(r.warnings.filter((x) => x.includes('[[dup]]'))).toHaveLength(1)
  })
})
