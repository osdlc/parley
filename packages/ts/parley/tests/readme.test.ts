/**
 * The README's first document must pass `check` and render, so a reader who copies it gets a page.
 * The screenshot under it, `docs/guide/first-document.webp`, is taken from this
 * document by hand; retake it when the document changes.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'vitest'
import { runChecked, spawnRunner } from '@osdlc/command-seam'

import { pickACache } from '../examples/pick-a-cache.ts'
import { packedEntry } from '../scripts/npm-pack.ts'
import { checkDoc, type ParleyDoc, renderDoc } from '../src/lib/compose.ts'

const README = readFileSync(join(import.meta.dirname, '..', 'README.md'), 'utf8')

test('the first document in the README passes check and renders', () => {
  const section = README.slice(README.indexOf('## Your first document'))
  const json = /```json\n([\s\S]*?)\n```/.exec(section)?.[1]
  expect(json).toBeDefined()
  const doc = JSON.parse(json!) as ParleyDoc
  expect(checkDoc(doc, doc.id)).toEqual([])
  expect(renderDoc(doc)).toContain('<!doctype html>')
  expect(json!.split('\n').length).toBeLessThanOrEqual(20)
  // The library examples run on the same document.
  expect(doc).toEqual(pickACache)
})

test('every relative link and image in the README ships in the package', () => {
  const pkg = join(import.meta.dirname, '..')
  const out = runChecked(spawnRunner('npm'), ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: pkg,
  })
  const shipped = new Set(packedEntry(out.stdout).files.map((f) => f.path))
  const targets = [...README.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1]!.replace(/#.*$/, '').replace(/^\.\//, ''))
    .filter((t) => t !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(t))
  expect(targets.length).toBeGreaterThan(5)
  for (const t of targets)
    expect(t.endsWith('/') ? [...shipped].some((f) => f.startsWith(t)) : shipped.has(t), t).toBe(
      true,
    )
  expect(targets).toContain('docs/guide/first-document.webp')
  expect(README).toContain('](docs/guide/blocks.md)')
}, 60_000) // npm pack is slow on a loaded machine

test('the markdown files in the package link only to shipped files or absolute URLs', () => {
  const pkg = join(import.meta.dirname, '..')
  const out = runChecked(spawnRunner('npm'), ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: pkg,
  })
  const shipped = new Set(packedEntry(out.stdout).files.map((f) => f.path))
  // CHANGELOG.md and CONTRIBUTING.md stay out: they are for contributors, not users. Each
  // version's changes are in its GitHub release on osdlc/parley.
  for (const name of ['CONTRIBUTING.md', 'CHANGELOG.md'])
    expect(shipped.has(name), name).toBe(false)
  // The runnable examples import the package by name and stay out; the JSON examples ship.
  expect([...shipped].filter((f) => f.startsWith('examples/') && f.endsWith('.ts'))).toEqual([])
  expect(shipped.has('examples/code/review-diff.json')).toBe(true)
  for (const name of ['SECURITY.md']) {
    expect(shipped.has(name), name).toBe(true)
    const text = readFileSync(join(pkg, name), 'utf8')
    const targets = [...text.matchAll(/\]\(([^)\s]+)\)/g)]
      .map((m) => m[1]!.replace(/#.*$/, ''))
      .filter((t) => t !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(t))
    for (const t of targets) expect(shipped.has(t.replace(/^\.\//, '')), `${name}: ${t}`).toBe(true)
  }
}, 60_000)

/** The code between `// #region <name>` and `// #endregion <name>` in an example, dedented. */
function regionsOf(source: string): string[] {
  return [...source.matchAll(/^( *)\/\/ #region (\S+)\n([\s\S]*?)\n *\/\/ #endregion \2$/gm)].map(
    (m) =>
      m[3]!
        .split('\n')
        .map((l) => l.slice(m[1]!.length))
        .join('\n'),
  )
}

test('every library snippet in the README is from a runnable example', () => {
  const dir = join(import.meta.dirname, '..', 'examples')
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
  const blocks = [...README.matchAll(/```js\n([\s\S]*?)\n```/g)].map((m) => m[1]!)
  expect(blocks.length).toBeGreaterThanOrEqual(4)
  for (const block of blocks) {
    const lines = block.split('\n')
    const imports = lines.filter((l) => l.startsWith('import '))
    const body = lines
      .filter((l) => !l.startsWith('import '))
      .join('\n')
      .trim()
    // The code is a region of one example, and that example makes the same imports.
    const source = sources.find((s) => regionsOf(s).includes(body))
    expect(source, `no example region holds:\n${body}`).toBeDefined()
    for (const line of imports) {
      const [, names, from] = /^import \{ (.+) \} from '(.+)'$/.exec(line) ?? []
      const taken = new RegExp(`import (?:type )?\\{([^}]*)\\} from '${from}'`, 'g')
      const have = [...source!.matchAll(taken)].flatMap((m) =>
        m[1]!.split(',').map((n) => n.trim()),
      )
      for (const name of names!.split(', ')) expect(have, `${line}: ${name}`).toContain(name)
    }
  }
})
