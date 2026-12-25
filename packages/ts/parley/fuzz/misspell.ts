/**
 * Misspelt-key fuzzer: renames a key of an example in a near-miss way (plural, truncated,
 * capitalised, suffixed, or a synonym) and holds that renaming a required key gives exactly one
 * error: "<key> is required". A rename that cascades into further errors fails. Keys the check
 * does not require (the rename leaves no "is required" error) are skipped.
 *
 * Each case draws one rename from every (key, misspelling) pair of every example. With `fixed`,
 * every pair runs first, so `npm run fuzz` is exhaustive.
 */
import * as fc from 'fast-check'

import { checkDoc } from '../src/lib/compose.ts'
import { assertProperty, clip, errMsg, type Fuzzer, loadExamples, show } from './lib.ts'
import { addKey, allPaths, getAt, misspellings, type Path } from './mutations.ts'

interface Rename {
  /** Index into the examples. */
  example: number
  path: Path
  key: string
  to: string
}

export const misspell: Fuzzer = {
  name: 'misspell',
  about: 'a renamed required key gives exactly one "is required" error',
  runs: 1000,
  quickRuns: 200,
  async run({ runs, seed, fixed }) {
    const examples = loadExamples()
    const all: Rename[] = []
    examples.forEach((ex, example) => {
      for (const path of allPaths(ex.doc)) {
        const key = path[path.length - 1]
        if (typeof key !== 'string') continue
        for (const to of misspellings(key)) all.push({ example, path, key, to })
      }
    })
    let required = 0
    await assertProperty(
      fc.property(fc.constantFrom(...all), (r) => {
        const ex = examples[r.example]!
        const d: any = structuredClone(ex.doc)
        const o = getAt(d, r.path.slice(0, -1))
        if (!o || r.to in o) return
        addKey(o, r.to, o[r.key])
        delete o[r.key]
        let errors: string[]
        try {
          errors = checkDoc(d)
        } catch (e) {
          throw new Error(
            `checkDoc threw on a renamed key: ${errMsg(e)}\nexamples/${ex.name}: ${r.path.join('.')} renamed to ${r.to}`,
          )
        }
        const mine = errors.filter((e) => e.includes(`\`${r.key}\` is required`))
        if (!mine.length) return
        required++
        if (errors.length === 1 && mine.length === 1) return
        throw new Error(
          [
            `renaming required key \`${r.key}\` gave ${errors.length} errors, not one`,
            `examples/${ex.name}: ${r.path.join('.')} renamed to ${r.to}`,
            `errors: ${clip(show(errors), 1200)}`,
          ].join('\n'),
        )
      }),
      { runs, seed },
      fixed ? all.map((r) => [r]) : [],
    )
    // A run of any size must hit required keys; none means the message filter above matches nothing.
    if (!required && runs >= 100)
      throw new Error(
        'no rename produced an "is required" error; the message filter matches nothing',
      )
  },
}
