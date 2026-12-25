/**
 * The size and render gate for a parley PR. It compares the head (this working tree) with a base
 * ref and prints a markdown table for the PR body's `## Size` section:
 *
 * - `parley.mjs` gzip bytes, each side building its own bundle (`scripts/bundle.ts` into its
 *   build/skill/).
 * - largest rendered example page, gzip bytes, each side rendering its own examples.
 * - render in node and page ready in Chromium, over the benchmark documents in `render-bench.ts`
 *   that the base can render. Examples the base rejects (a new block type) are head-only: the
 *   table lists them apart and does not gate them.
 *
 * Soft gate (`gate-report.ts`): page gzip growth over 2% or a render slowdown over 5% exits 1
 * unless `--reason` gives a written reason, which the table repeats. Bundle growth is reported only.
 *
 *   npm run gate
 *   npm run gate -- --base <ref>          # default $PARLEY_GATE_BASE, else origin/main
 *   npm run gate -- --head <ref>          # measure a ref instead of the working tree
 *   npm run gate -- --reason "<text>"     # accept an overrun
 *   npm run gate -- --json                # the numbers, with the ledger's size and render fields
 *   npm run gate -- --json-file <path>    # print the table and write the JSON, from one run
 *   npm run gate -- --rounds <n> --browser-rounds <n>   # at least 5 each
 *   npm run gate -- --skip-browser        # a partial run, for local use only
 *
 * The base (and a `--head` ref) is checked out as a detached git worktree under the OS temp dir,
 * with hooks off, and removed afterwards, also on failure or Ctrl-C. It uses this checkout's
 * node_modules (symlinked), not its own. Measure the noise with `--base X --head X`. A ref older
 * than this repository's own build setup cannot be built here.
 *
 * Exit codes: 0 pass (or overrun with a reason), 1 overrun without a reason, 2 error.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

import { spawnRunner } from '@osdlc/command-seam'
import { Git } from '@osdlc/typed-git'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Server, ServeOptions } from '../src/commands/serve.ts'
import { evaluate, ledgerFields, markdown, summarize, type GateInput } from './gate-report.ts'
import {
  benchExamples,
  rendersWith,
  timeHeadOnly,
  tryRender,
  selectBench,
  timeBrowser,
  timeNode,
} from './render-bench.ts'
import { repoRoot } from './repo-root.ts'

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = repoRoot(PKG)
const PKG_REL = relative(REPO, PKG)
/** Where `scripts/bundle.ts` builds the skill bundle, under the package. */
const BUNDLE_REL = 'build/skill/parley/parley.mjs'
/**
 * The ref the gate compares against unless `--base` or `PARLEY_GATE_BASE` names another, for a
 * change that builds on a branch other than main.
 */
const DEFAULT_BASE = 'origin/main'

/** Fewer rounds give a median and spread that mean nothing. */
const MIN_ROUNDS = 5

class UsageError extends Error {}

/** The exit code of a signal that stopped the run, which wins over the error it causes. */
let signalled: number | undefined

function args(argv: readonly string[]) {
  const value = (flag: string): string | undefined => {
    const i = argv.indexOf(flag)
    if (i < 0) return undefined
    const v = argv[i + 1]
    if (v === undefined || v.startsWith('--')) throw new UsageError(`${flag} needs a value`)
    return v
  }
  const count = (flag: string, fallback: number): number => {
    const v = value(flag)
    if (v === undefined) return fallback
    const n = Number(v)
    if (!Number.isInteger(n) || n < MIN_ROUNDS)
      throw new UsageError(`${flag} needs a whole number of at least ${MIN_ROUNDS}`)
    return n
  }
  return {
    base: value('--base') ?? process.env['PARLEY_GATE_BASE'] ?? DEFAULT_BASE,
    head: value('--head'),
    reason: value('--reason'),
    json: argv.includes('--json'),
    jsonFile: value('--json-file'),
    rounds: count('--rounds', 40),
    browserRounds: count('--browser-rounds', 12),
    skipBrowser: argv.includes('--skip-browser'),
  }
}

/** Git with hooks off: a post-checkout hook would install dependencies into the temp worktree. */
const git = new Git(REPO, {
  env: {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.hooksPath',
    GIT_CONFIG_VALUE_0: '/dev/null',
  },
})

function resolve(ref: string, flag: string): string {
  const sha = git.resolveRef(`${ref}^{commit}`)
  if (!sha) throw new UsageError(`${flag}: ${ref} is not a git commit`)
  return sha
}

interface Side {
  label: string
  /** The checkout root. */
  repo: string
  pkg: string
}

interface Modules {
  renderDoc: (doc: ParleyDoc) => string
  startServer: (opts: ServeOptions) => Server
}

async function load(side: Side): Promise<Modules> {
  const compose = (await import(join(side.pkg, 'src/lib/compose.ts'))) as Pick<Modules, 'renderDoc'>
  const serve = (await import(join(side.pkg, 'src/commands/serve.ts'))) as Pick<
    Modules,
    'startServer'
  >
  return { renderDoc: compose.renderDoc, startServer: serve.startServer }
}

const gz = (text: string | Buffer) => gzipSync(text).length

/** The side's skill bundle, built by its own `scripts/bundle.ts`, in gzip bytes. */
function bundleGzip(side: Side): number {
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href
  const r = spawnRunner(process.execPath).run(
    ['--import', tsx, join(side.pkg, 'scripts/bundle.ts')],
    { cwd: side.pkg },
  )
  if (r.exitCode !== 0) throw new Error(`${side.label}: the bundle did not build\n${r.stderr}`)
  return gz(readFileSync(join(side.pkg, BUNDLE_REL)))
}

/**
 * The side's largest example page by gzip size, rendered by its own code. An example the side
 * cannot render (a block type it does not know) is skipped.
 */
function largestPage(side: Side, renderDoc: Modules['renderDoc']): { file: string; size: number } {
  const root = join(side.pkg, 'examples')
  const pages = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      const page = tryRender(
        renderDoc,
        JSON.parse(readFileSync(join(root, f), 'utf8')) as ParleyDoc,
      )
      return page === undefined ? [] : [{ file: `examples/${f}`, size: gz(page) }]
    })
    .sort((a, b) => b.size - a.size)
  if (!pages[0]) throw new Error(`${side.label}: no examples to render`)
  return pages[0]
}

async function main(): Promise<number> {
  const opts = args(process.argv.slice(2))
  const baseSha = resolve(opts.base, '--base')
  const headSha = opts.head === undefined ? undefined : resolve(opts.head, '--head')

  const tmp = mkdtempSync(join(tmpdir(), 'parley-gate-'))
  const trees: string[] = []
  const servers: Server[] = []
  /** Closes what the browser phase started: the servers and Chromium. */
  const closers: (() => Promise<unknown>)[] = []
  const cleanup = () => {
    for (const t of trees) git.try.worktreeRemove(t, { force: true })
    rmSync(tmp, { recursive: true, force: true })
    if (trees.length) git.try.worktreePrune()
  }
  const onSignal = (code: number) => () => {
    signalled = code
    const exit = () => {
      cleanup()
      process.exit(code)
    }
    setTimeout(exit, 5_000).unref()
    void Promise.allSettled(closers.map((c) => c())).then(exit)
  }
  const onInt = onSignal(130)
  const onTerm = onSignal(143)
  process.on('SIGINT', onInt)
  process.on('SIGTERM', onTerm)
  // A server records itself under the state directory; keep that in the temp dir.
  process.env['XDG_STATE_HOME'] = join(tmp, 'state')

  const checkout = (name: string, sha: string): Side => {
    const repo = join(tmp, name)
    trees.push(repo)
    git.worktreeAdd(repo, { detach: true, startPoint: sha })
    for (const rel of ['node_modules', join(PKG_REL, 'node_modules')])
      if (existsSync(join(REPO, rel)) && !existsSync(join(repo, rel)))
        symlinkSync(join(REPO, rel), join(repo, rel))
    return { label: `${name} ${sha.slice(0, 10)}`, repo, pkg: join(repo, PKG_REL) }
  }

  try {
    const before = checkout('base', baseSha)
    const after: Side = headSha
      ? checkout('head', headSha)
      : { label: 'working tree', repo: REPO, pkg: PKG }
    const mods = { before: await load(before), after: await load(after) }

    const pageBefore = largestPage(before, mods.before.renderDoc)
    const pageAfter = largestPage(after, mods.after.renderDoc)
    // Both sides render the head's benchmark examples that the base can render: the benchmark
    // measures code, not documents. The rest are head-only and reported apart.
    const examples = benchExamples(after.pkg)
    const { common: docs, headOnly } = selectBench(examples, rendersWith(mods.before.renderDoc))
    for (const e of headOnly)
      process.stderr.write(
        `gate: ${e.file} is head-only: the base does not know a block type in it\n`,
      )
    const headOnlyDocs = timeHeadOnly(mods.after.renderDoc, headOnly, {
      warmup: 10,
      rounds: opts.rounds,
    })
    const log = (s: string) => opts.json || process.stderr.write(`${s}\n`)

    log(`gate: render in node, ${opts.rounds} rounds`)
    const node = await timeNode(
      { before: mods.before.renderDoc, after: mods.after.renderDoc },
      docs,
      { warmup: 10, rounds: opts.rounds },
    )

    let browser: Awaited<ReturnType<typeof timeBrowser>> | undefined
    if (opts.skipBrowser)
      process.stderr.write("gate: partial run, Chromium skipped: not for a PR's ## Size section\n")
    else {
      log(`gate: page ready in Chromium, ${opts.browserRounds} rounds`)
      const urls = { before: [] as string[], after: [] as string[] }
      for (const side of ['before', 'after'] as const) {
        const dir = join(tmp, `docs-${side}`)
        mkdirSync(dir, { recursive: true })
        for (const d of docs) writeFileSync(join(dir, `${d.id}.json`), JSON.stringify(d))
        const server = mods[side].startServer({ dir, port: 0, root: dir })
        servers.push(server)
        closers.push(() => server.close())
        const port = await server.ready
        urls[side] = docs.map((d) => `http://127.0.0.1:${port}/d/${d.id}`)
      }
      browser = await timeBrowser(urls, {
        warmup: 2,
        rounds: opts.browserRounds,
        onLaunch: (close) => closers.push(close),
      })
    }

    const input: GateInput = {
      bundle: { before: bundleGzip(before), after: bundleGzip(after) },
      page: {
        before: pageBefore.size,
        after: pageAfter.size,
        file: { before: pageBefore.file, after: pageAfter.file },
      },
      node: { before: summarize(node.before), after: summarize(node.after) },
      browser: browser && { before: summarize(browser.before), after: summarize(browser.after) },
      docs: docs.length,
      headOnly: headOnlyDocs,
    }
    const verdict = evaluate(input, opts.reason)
    const meta = {
      base: `${opts.base} (${baseSha.slice(0, 10)})`,
      head: opts.head ? `${opts.head} (${headSha!.slice(0, 10)})` : 'working tree',
    }
    const json = `${JSON.stringify({ ...meta, ...ledgerFields(input), measures: input, gate: verdict }, null, 2)}\n`
    if (opts.jsonFile) writeFileSync(opts.jsonFile, json)
    if (opts.json) process.stdout.write(json)
    else process.stdout.write(`${markdown(input, verdict, meta)}\n`)
    return verdict.pass ? 0 : 1
  } finally {
    await Promise.all(servers.map((s) => s.close()))
    process.off('SIGINT', onInt)
    process.off('SIGTERM', onTerm)
    cleanup()
  }
}

try {
  process.exit(await main())
} catch (e) {
  if (signalled === undefined)
    process.stderr.write(`gate: ${e instanceof Error ? e.message : String(e)}\n`)
  process.exit(signalled ?? 2)
}
