/**
 * Shared pieces of the fuzzers: the example documents, the `Fuzzer` shape, the fast-check runner
 * and argument parsing.
 *
 * The fuzzers are fast-check properties. `npm run fuzz` runs them long (see `run.ts`);
 * `tests/fuzz.test.ts` runs each for a few hundred cases in the unit suite. See "Fuzzing" in
 * docs/planning/development.md.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { runChecked, spawnRunner } from '@osdlc/command-seam'
import * as fc from 'fast-check'

export const PKG = join(import.meta.dirname, '..')
export const EXAMPLES = join(PKG, 'examples')

export function out(line = ''): void {
  process.stdout.write(`${line}\n`)
}

export interface RunOptions {
  /** How many cases the fuzzer's main property runs. */
  runs: number
  /** fast-check's seed: the same seed and runs give the same cases. */
  seed: number
  /** Also run the fixed inputs (the server fuzzer's field-by-field matrix) before the random ones. */
  fixed: boolean
}

export interface Fuzzer {
  name: string
  about: string
  /** Default `runs` for `npm run fuzz`. */
  runs: number
  /** `runs` for the unit suite; absent when the fuzzer does not belong there (it needs a browser). */
  quickRuns?: number
  /** Throws on a failure, with fast-check's seed, shrunk counterexample and our message. */
  run(opts: RunOptions): Promise<{ skipped: string } | void>
}

/**
 * Runs a fast-check property. A failure throws with the seed, the shrunk counterexample and the
 * message of the error the property threw. `examples` run first; they are not shrunk and do not
 * count in `runs`.
 */
export async function assertProperty<T extends unknown[]>(
  property: fc.IProperty<T> | fc.IAsyncProperty<T>,
  { runs, seed }: Pick<RunOptions, 'runs' | 'seed'>,
  examples: T[] = [],
): Promise<void> {
  try {
    await fc.assert(property as fc.IAsyncProperty<T>, {
      numRuns: runs + examples.length,
      seed,
      examples,
    })
  } catch (e) {
    // fast-check's report names the seed and the counterexample; the property's own message goes
    // below it, without the stack.
    const cause = (e as Error).cause
    if (!(cause instanceof Error)) throw e
    throw new Error(`${(e as Error).message}\n\nFailure:\n${cause.message}`, { cause })
  }
}

/** Problems found outside a property, keeping the first of each key. */
export class Problems {
  private found = new Map<string, string>()
  add(key: string, message: string): void {
    if (!this.found.has(key)) this.found.set(key, message)
  }
  list(): string[] {
    return [...this.found.values()]
  }
  /** Throws one error listing every problem. */
  throwAny(): void {
    if (this.found.size) throw new Error(this.list().join('\n'))
  }
}

export function clip(s: string, n = 4000): string {
  return s.length > n ? `${s.slice(0, n)}… (${s.length - n} more characters)` : s
}

export function show(v: unknown): string {
  try {
    return JSON.stringify(v, (_k, x) => (x === undefined ? '«undefined»' : x)) ?? String(v)
  } catch {
    return String(v)
  }
}

export function errMsg(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).split('\n')[0]!.slice(0, 120)
}

export interface Example {
  /** Path relative to `examples/`. */
  name: string
  doc: Record<string, any>
}

/** Every reference document. A fresh copy per call, so a fuzzer may mutate it. */
export function loadExamples(): Example[] {
  return (readdirSync(EXAMPLES, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))
    .sort()
    .map((f) => ({
      name: relative(EXAMPLES, join(EXAMPLES, f)),
      doc: JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8')),
    }))
}

/** Blocks the examples lack, so figures, stories and shots get mutated too. */
export const EXTRA_BLOCKS: Record<string, any>[] = [
  {
    type: 'figure',
    id: 'fig1',
    src: 'x/a.png',
    alt: 'A',
    caption: 'cap',
    href: 'https://e.com',
    detail: 'd',
  },
  { type: 'figure', id: 'fig2', src: 'x/missing.png', alt: 'A' },
  {
    type: 'story',
    id: 'st1',
    stories: ['a-b--c', { id: 'x-y--z', width: 800, title: 'L' }],
    shots: ['x/s.png', { path: 'docs/a.png', caption: 'c' }],
    caption: 'c',
    detail: 'd',
  },
  {
    type: 'question',
    id: 'qb',
    questions: [
      {
        id: 'qq1',
        prompt: 'P?',
        kind: 'single',
        options: [
          { id: 'o1', title: 'A', shots: ['x/z.png'], stories: ['a-b--c'] },
          { id: 'o2', title: 'B' },
        ],
        recommended: 'o1',
      },
    ],
  },
]

/** The examples with `EXTRA_BLOCKS` appended, so figures, stories and shots get mutated too. */
export function examplesWithExtras(): Example[] {
  return loadExamples().map((ex) => {
    ex.doc.blocks = [...ex.doc.blocks, ...structuredClone(EXTRA_BLOCKS)]
    return ex
  })
}

/** Parses `--seed` and `--runs`; a bare word is the fuzzer name. */
export function parseArgs(argv: readonly string[]): {
  names: string[]
  seed: number | undefined
  runs: number | undefined
  error?: string
} {
  const names: string[] = []
  let seed: number | undefined
  let runs: number | undefined
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    const m = /^--(seed|runs)(?:=(.*))?$/.exec(a)
    if (!m) {
      if (a.startsWith('-')) return { names, seed, runs, error: `unknown flag ${a}` }
      names.push(a)
      continue
    }
    const raw = m[2] ?? argv[++i]
    const n = Number(raw)
    if (raw === undefined || raw.trim() === '' || !Number.isInteger(n) || n < 0)
      return { names, seed, runs, error: `--${m[1]} needs a non-negative integer, got "${raw}"` }
    if (m[1] === 'seed') seed = n
    else runs = n
  }
  return { names, seed, runs }
}

const gitRunner = spawnRunner('git')

/** Runs git in `cwd` and throws on failure. */
export function git(cwd: string, ...args: string[]): void {
  runChecked(gitRunner, args, { cwd, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
}
