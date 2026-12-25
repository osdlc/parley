/**
 * Shared helpers for the alpha bar scripts: the result shape, a run of chosen test files (vitest
 * for `*.test.ts`, Playwright for `*.spec.ts`) with its counts, and a `parley serve` child process
 * that a script can probe and stop.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { spawnRunnerAsync, type CommandResult } from '@osdlc/command-seam'

import { NODE_TS } from '../node-ts.ts'

export const PKG = join(import.meta.dirname, '../..')
export const ENTRY = join(PKG, 'scripts/bundle-entry.ts')
export const node = spawnRunnerAsync(process.execPath)
/** The argv that runs the CLI from source: `node.run([...CLI, 'check', …])`. */
export const CLI = [...NODE_TS, ENTRY]

/** The path of `name`, a bin of the installed package `pkg`, found through its package.json. */
function bin(pkg: string, name: string): string {
  const manifest = createRequire(import.meta.url).resolve(`${pkg}/package.json`)
  const bins = (JSON.parse(readFileSync(manifest, 'utf8')) as { bin: Record<string, string> }).bin
  return join(dirname(manifest), bins[name]!)
}

export type Status = 'pass' | 'fail' | 'pending'

export interface RowResult {
  /** The bar row number, or `smoke` for the Firefox and WebKit run. */
  row: string
  title: string
  status: Status
  /** One line with the numbers. */
  summary: string
  /**
   * What ran, and a plain account of any failure, one entry per line. It goes on the results page,
   * so it holds no timings, versions or raw error text. A line that starts with two spaces is
   * nested under the line before it.
   */
  details: string[]
  /** Raw failure output for the console only; never on the page. */
  output?: string[]
  /** Console only; the page carries no timings. */
  seconds: number
}

export interface RowOptions {
  /** Row 1: how many times in a row the concurrent-writer tests must pass. */
  runs: number
}

export interface TestRun {
  ok: boolean
  pass: number
  fail: number
  skip: number
  seconds: number
  /** The failing tests and their errors, for the console, with paths made relative. */
  tail: string[]
  /** Names of the failing tests, with timings removed. */
  failed: string[]
  /** The expected test names that did not run and pass. */
  missing: string[]
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const unxml = (s: string) =>
  s
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

export interface Case {
  /** `<suite> > <test>`, or the bare test name for a test outside any suite. */
  name: string
  status: 'pass' | 'fail' | 'skip'
}

/**
 * The tests in a JUnit report from vitest or Playwright. vitest joins the suite and test names
 * with ` > `, Playwright with ` › `; both come back as ` > `. A test with a `failure` or `error`
 * child failed, one with `skipped` was skipped, any other passed.
 */
export function junitCases(junit: string): Case[] {
  return [...junit.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)].map((m) => {
    const name = unxml(/\bname="([^"]*)"/.exec(m[1]!)?.[1] ?? '').replaceAll(' › ', ' > ')
    const body = m[2] ?? ''
    const status = /<(failure|error)\b/.test(body)
      ? 'fail'
      : /<skipped\b/.test(body)
        ? 'skip'
        : 'pass'
    return { name, status }
  })
}

/**
 * Runs `files`: vitest for `*.test.ts`, Playwright for `*.spec.ts`. With `expected`, only tests
 * named by it run (the filter is a substring match on the test's name, so it can let extra tests
 * in), and the run fails unless every expected name equals the full name of a passing test, as
 * `<suite> > <test>` or the bare test name outside a suite: a renamed test must not shrink the
 * row silently. Without `expected` every test in the files runs. A skipped test fails the run, so
 * a skip never reads as a pass; a test the filter left out is not counted at all.
 */
export async function runTests(files: string[], expected?: string[]): Promise<TestRun> {
  const start = performance.now()
  const tmp = mkdtempSync(join(tmpdir(), 'parley-acceptance-junit-'))
  const filter = expected && expected.map((e) => escapeRegex(e.split(' > ').pop()!)).join('|')
  try {
    const results: CommandResult[] = []
    const cases: Case[] = []
    const unit = files.filter((f) => f.endsWith('.test.ts'))
    const browser = files.filter((f) => f.endsWith('.spec.ts'))
    if (unit.length) {
      const report = join(tmp, 'vitest.xml')
      const argv = ['run', ...unit.map((f) => `./tests/${f}`)]
      if (filter) argv.push('-t', filter)
      argv.push('--reporter=default', '--reporter=junit', `--outputFile.junit=${report}`)
      results.push(
        await node.run([bin('vitest', 'vitest'), ...argv], { cwd: PKG, timeoutMs: 600_000 }),
      )
      // vitest reports a test the filter left out as skipped.
      const re = filter ? new RegExp(filter) : undefined
      cases.push(...readCases(report).filter((c) => c.status !== 'skip' || !re || re.test(c.name)))
    }
    if (browser.length) {
      const report = join(tmp, 'playwright.xml')
      const argv = ['test', ...browser.map((f) => `tests/${f}`)]
      if (filter) argv.push('--grep', filter)
      argv.push('--reporter=line,junit')
      results.push(
        await node.run([bin('@playwright/test', 'playwright'), ...argv], {
          cwd: PKG,
          timeoutMs: 600_000,
          env: { PLAYWRIGHT_JUNIT_OUTPUT_NAME: report },
        }),
      )
      cases.push(...readCases(report))
    }
    return testRun(results, (performance.now() - start) / 1000, expected, cases)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** The cases in the report at `file`; none when the run wrote no report. */
function readCases(file: string): Case[] {
  try {
    return junitCases(readFileSync(file, 'utf8'))
  } catch {
    return []
  }
}

export function testRun(
  results: CommandResult[],
  seconds: number,
  expected: string[] = [],
  cases: Case[] = [],
): TestRun {
  const of = (status: Case['status']) => cases.filter((c) => c.status === status)
  const passed = of('pass').map((c) => c.name)
  const failed = of('fail').map((c) => c.name)
  const skip = of('skip').length
  const missing = expected.filter((e) => !passed.includes(e))
  const out = results.map((r) => `${r.stdout}\n${r.stderr}`).join('\n')
  return {
    ok:
      results.every((r) => r.exitCode === 0) &&
      failed.length === 0 &&
      skip === 0 &&
      passed.length > 0 &&
      missing.length === 0,
    pass: passed.length,
    fail: failed.length,
    skip,
    seconds,
    tail: [
      ...missing.map((m) => `no passing test named "${m}"`),
      ...out
        .split('\n')
        .filter((l) => /^\s*(FAIL|×|✘|Error:)/.test(l))
        .map((l) => l.trim().replaceAll(`${PKG}/`, ''))
        .slice(0, 12),
    ],
    failed,
    missing,
  }
}

/** One plain line for the page about why a test run failed. */
export function whyFailed(t: TestRun): string {
  const parts = []
  if (t.failed.length) parts.push(`failing: ${t.failed.join('; ')}`)
  const unseen = t.missing.filter((m) => !t.failed.some((f) => f.includes(m)))
  if (unseen.length) parts.push(`no passing test for: ${unseen.join('; ')}`)
  if (t.skip) parts.push(`${t.skip} skipped`)
  return parts.join('; ') || 'the test run failed'
}

/** The line that points from the page to the full output. */
export const SEE_OUTPUT = 'The full output is in the console of the acceptance run.'

/** A fuzzer or test result line with its timing removed, so the page is the same on a rerun. */
export const untimed = (line: string) => line.replace(/\s*\[[\d.]+m?s\]\s*$/, '')

/** `N pass, N fail, N skip` for a summary line. */
export const counts = (t: Pick<TestRun, 'pass' | 'fail' | 'skip'>) =>
  `${t.pass} pass, ${t.fail} fail, ${t.skip} skip`

export const secs = (n: number) => `${n.toFixed(1)} s`

/** A port no one listens on at the moment of asking. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address()
      s.close(() => resolve(typeof addr === 'object' && addr ? addr.port : 0))
    })
  })
}

export interface ChildServer {
  port: number
  /** Whether the process is still running. */
  alive(): boolean
  /** Stops the process and returns its output. */
  stop(): Promise<CommandResult>
}

/**
 * Starts `parley serve <dir> --port <free port>` as a child process, through `binary argv…`, and
 * waits until it answers. A crash shows as `alive()` turning false.
 */
export async function serveChild(
  binary: string,
  argv: string[],
  dir: string,
  cwd: string,
  env?: Record<string, string>,
): Promise<ChildServer> {
  const port = await freePort()
  const abort = new AbortController()
  let done = false
  const exited = spawnRunnerAsync(binary)
    .run([...argv, 'serve', dir, '--port', String(port)], { cwd, env, signal: abort.signal })
    .finally(() => (done = true))
  const end = Date.now() + 20_000
  for (;;) {
    if (done) throw new Error(`parley serve exited at start: ${(await exited).stderr}`)
    try {
      if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break
    } catch {
      // Not listening yet.
    }
    if (Date.now() > end) {
      abort.abort()
      throw new Error('parley serve did not answer within 20 s')
    }
    await sleep(100)
  }
  return {
    port,
    alive: () => !done,
    stop: async () => {
      abort.abort()
      return exited
    },
  }
}

export async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now()
  const v = await fn()
  return [v, (performance.now() - start) / 1000]
}

/** A fixed seed, so a rerun sends the same bodies. */
export const FUZZ_SEED = '7'

/** Runs `npm run fuzz <names…>` with the fixed seed; returns whether it passed and its result lines. */
export async function fuzz(
  names: string[],
): Promise<{ ok: boolean; lines: string[]; output: string[] }> {
  const r = await node.run([...NODE_TS, 'fuzz/run.ts', ...names, '--seed', FUZZ_SEED], {
    cwd: PKG,
    timeoutMs: 600_000,
  })
  const lines = `${r.stdout}\n${r.stderr}`.split('\n').filter((l) => /^(ok|FAIL|fail)\b/.test(l))
  return {
    ok: r.exitCode === 0,
    lines: lines.map(untimed),
    output: r.exitCode === 0 ? [] : [r.stderr.slice(-2000)],
  }
}
