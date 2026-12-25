/**
 * The library entry, `@osdlc/parley`: check a document, render it, edit it. The README's library
 * snippet is the `library` region (tests/readme.test.ts holds the two together). The vitest alias
 * runs the package name against `src/`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { applyOps, checkDoc, compose, indexItems, renderDoc, renderMarkdown } from '@osdlc/parley'
import type { Page, RenderOptions } from '@osdlc/parley'

import { pickACache } from './pick-a-cache.ts'

const was = process.cwd()
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-example-'))
  mkdirSync(join(dir, 'docs', 'parley'), { recursive: true })
  writeFileSync(join(dir, 'docs', 'parley', 'pick-a-cache.json'), JSON.stringify(pickACache))
  process.chdir(dir)
})
afterEach(() => {
  process.chdir(was)
  rmSync(dir, { recursive: true, force: true })
})

test('check a document and render it as a page and as markdown', () => {
  // #region library
  const doc = JSON.parse(readFileSync('docs/parley/pick-a-cache.json', 'utf8'))
  const errors = checkDoc(doc, 'pick-a-cache') // [] when the document passes
  const html = renderDoc(doc) // one self-contained page
  const md = renderMarkdown(doc) // markdown, each item ending in its id
  // #endregion library
  expect(errors).toEqual([])
  expect(html).toContain('<!doctype html>')
  expect(html).toContain('Which cache should the orders API use?')
  expect(md).toContain('<!-- parley:item cache')
})

test('check reports each problem as a string', () => {
  const problems = checkDoc({ ...pickACache, blocks: [{ id: 'x', type: 'nope' }] } as never)
  expect(problems.length).toBeGreaterThan(0)
  expect(problems.every((p) => typeof p === 'string')).toBe(true)
})

test('list the items of a document, then change one', () => {
  const index = indexItems(pickACache)
  expect(index.byId.get('cache')).toMatchObject({ kind: 'question', parent: 'pick-a-cache' })

  const edited = applyOps(pickACache, [
    { kind: 'doc.set', item: 'why', path: 'text', value: 'Order reads take 120 ms with a cache.' },
  ])
  expect(edited.ok).toBe(true)
  if (edited.ok) {
    expect(edited.results[0]).toMatchObject({ kind: 'doc.set', item: 'why' })
    expect(JSON.stringify(edited.doc)).toContain('120 ms')
  }
  // The document passed in is not changed.
  expect(JSON.stringify(pickACache)).toContain('900 ms')

  const refused = applyOps(pickACache, [{ kind: 'doc.del', item: 'no-such-item' }])
  expect(refused.ok).toBe(false)
})

test('compose gives the page before it is joined, and the option types are importable', () => {
  const opts: RenderOptions = { static: true }
  const page: Page = compose(pickACache, undefined, opts)
  expect(page.meta.id).toBe('pick-a-cache')
  expect(page.questions.map((q) => q.q.id)).toEqual(['cache'])
  expect(renderDoc(pickACache, undefined, opts)).toContain('<!doctype html>')
})
