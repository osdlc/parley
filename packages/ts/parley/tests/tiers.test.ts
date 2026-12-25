/**
 * The API tiers: an export is stable unless its doc comment says `@experimental`, and the README's
 * "Stability" section lists the experimental ones. The two must agree, and every export of the
 * three entry points (`.`, `./page`, `./server`) must have a doc comment.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'vitest'
import ts from 'typescript'

const PKG = join(import.meta.dirname, '..')
const ENTRIES = ['index', 'page', 'server'].map((name) => join(PKG, 'src', `${name}.ts`))

type Tiers = Map<string, { experimental: boolean; documented: boolean }>

/** Every name the entry points export, with whether its declaration is tagged and documented. */
function exportsOf(): Tiers {
  const program = ts.createProgram(ENTRIES, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    types: ['node'],
  })
  const checker = program.getTypeChecker()
  const out: Tiers = new Map()
  for (const file of ENTRIES) {
    const source = program.getSourceFile(file)!
    for (const sym of checker.getExportsOfModule(checker.getSymbolAtLocation(source)!)) {
      const real = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym
      const experimental = real.getJsDocTags(checker).some((t) => t.name === 'experimental')
      const documented =
        ts.displayPartsToString(real.getDocumentationComment(checker)).trim() !== ''
      const before = out.get(sym.name)
      // The same name from two entry points is the same item: it must read the same in both.
      if (before)
        expect(before, `${sym.name} differs between entry points`).toEqual({
          experimental,
          documented,
        })
      out.set(sym.name, { experimental, documented })
    }
  }
  return out
}

/** The names the README's "Stability" section lists: the code spans in its bullets. */
function listed(): string[] {
  const readme = readFileSync(join(PKG, 'README.md'), 'utf8')
  const start = readme.indexOf('\n## Stability\n')
  expect(start, 'the README has a "Stability" section').toBeGreaterThan(-1)
  const rest = readme.slice(start + 1)
  const section = rest.slice(0, rest.indexOf('\n## ', 1))
  // A bullet and the lines that continue it.
  const bullets = section.split('\n').filter((l) => /^(- |  )/.test(l))
  return bullets.flatMap((l) => [...l.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)).sort()
}

test('the README lists exactly the exports tagged @experimental', () => {
  const tagged = [...exportsOf()]
    .filter(([, t]) => t.experimental)
    .map(([name]) => name)
    .sort()
  expect(tagged.length).toBeGreaterThan(0)
  expect(listed()).toEqual(tagged)
})

test('every export has a doc comment', () => {
  const bare = [...exportsOf()].filter(([, t]) => !t.documented).map(([name]) => name)
  expect(bare).toEqual([])
})
