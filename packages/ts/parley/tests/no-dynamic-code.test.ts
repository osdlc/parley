/**
 * Parley never loads or runs code that a document names, and runs a repo's code only through the
 * experimental extension loader. This scans the source for the ways a program loads or evaluates
 * code at run time, so another loader cannot come in by accident. The allowed uses are
 * `createRequire` in `lib/page/minify.ts`, which loads parley's own esbuild, the throwing
 * `createRequire` stand-in in `browser/no-node.ts`, and the dynamic
 * `import(` in `lib/extensions.ts`, which loads a trusted repo's block modules behind
 * `PARLEY_EXPERIMENTAL_EXTENSIONS` and `parley trust`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { expect, test } from 'vitest'

const SRC = join(import.meta.dirname, '../src')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|mjs|js)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  )
}

const FORBIDDEN: [string, RegExp][] = [
  ['dynamic import(', /(^|[^\w.$])import\s*\(/],
  ['eval(', /(^|[^\w.$])eval\s*\(/],
  ['new Function', /\bnew\s+Function\b/],
  ['vm.', /\bvm\.\w/],
  ['createRequire', /\bcreateRequire\b/],
]
const ALLOWED: Record<string, string[]> = {
  'lib/page/minify.ts': ['createRequire'],
  // The browser build's stand-in for node:module: a createRequire that only throws.
  'browser/no-node.ts': ['createRequire'],
  'lib/extensions.ts': ['dynamic import('],
}

test('the source loads and evaluates no code at run time', () => {
  const found: string[] = []
  for (const file of files(SRC)) {
    const rel = relative(SRC, file)
    const text = readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n')
    for (const [name, re] of FORBIDDEN)
      if (re.test(text) && !ALLOWED[rel]?.includes(name)) found.push(`${rel}: ${name}`)
  }
  expect(found).toEqual([])
})
