/**
 * The shipped declarations and the optional `@types/node` peer: the types of `./page` compile with
 * no Node types at all, and the types of `.` and `./server` compile with them, as the README's
 * Library section says. Reads `dist/`, like page-library.spec.ts: run `pnpm run build` first.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'vitest'
import ts from 'typescript'

const PKG = join(import.meta.dirname, '..')
const DIST = join(PKG, 'dist')
/** Each test runs the compiler: seconds of CPU alone, and several times that on a busy machine. */
const COMPILE = { timeout: 60_000 }

/** The errors a strict consumer sees compiling one entry's declarations with the given `types`. */
function problems(entry: string, types: string[]): string[] {
  const file = join(DIST, entry)
  if (!existsSync(file)) throw new Error(`no ${file}: run pnpm run build first`)
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    types,
    typeRoots: [join(PKG, 'node_modules', '@types')],
  })
  return ts
    .getPreEmitDiagnostics(program)
    .map(
      (d) =>
        `${d.file ? d.file.fileName.slice(DIST.length + 1) : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`,
    )
}

test('the types of ./page compile without @types/node', COMPILE, () => {
  expect(problems('page.d.ts', [])).toEqual([])
})

test('the types of . and ./server compile with @types/node', COMPILE, () => {
  expect(problems('index.d.ts', ['node'])).toEqual([])
  expect(problems('server.d.ts', ['node'])).toEqual([])
})

test('the types of . need @types/node, for the Node imports of the server', COMPILE, () => {
  const without = problems('index.d.ts', [])
  expect(without.length).toBeGreaterThan(0)
  for (const p of without) expect(p).toMatch(/install type definitions for node/)
})
