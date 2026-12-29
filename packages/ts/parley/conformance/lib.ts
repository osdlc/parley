/**
 * The conformance suite's one way to reach parley: a command line. Nothing here imports parley's
 * source, so the same files run against node, a compiled binary or another implementation.
 *
 *   PARLEY_CMD       the parley under test, split on spaces (default: node dist/parley.js)
 *   PARLEY_REF_CMD   the reference the parity tests compare with (default: node dist/parley.js)
 *
 * Each test gets a `Space`: a temp folder holding a docs folder and its own XDG_STATE_HOME, so
 * server records, logs and locks never leak between tests or into the user's state.
 *
 * Every server `serve` starts is tracked until it exits. After each test file, `stopServers`
 * (setup.ts) stops any still running, also one whose case failed or timed out before its `close`.
 * The run's teardown (servers.ts) checks that none is left.
 */
import {
  appendFileSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import {
  installGroupSignalForwarding,
  managedProcessRunner,
  spawnRunner,
  spawnRunnerAsync,
  stopProcess,
  type ManagedProcessHandle,
} from '@osdlc/command-seam'

import { startedAt, type Ledger } from './servers.ts'

// A server runs in a process group of its own, which a Ctrl-C to the run does not reach. A signal
// to this process stops the servers first, and its exit kills any still running.
installGroupSignalForwarding()

export const PKG = resolve(import.meta.dirname, '..')
export const EXAMPLES = join(PKG, 'examples')
export const FIXTURES = join(import.meta.dirname, 'fixtures')

const NODE_PARLEY = `${process.execPath} ${join(PKG, 'dist', 'parley.js')}`
const words = (s: string): [string, ...string[]] => {
  const w = s.trim().split(/\s+/)
  if (!w[0]) throw new Error('an empty parley command')
  return w as [string, ...string[]]
}
/** The parley under test. */
export const CMD = words(process.env['PARLEY_CMD'] || NODE_PARLEY)
/** The parley the parity tests compare with. */
export const REF = words(process.env['PARLEY_REF_CMD'] || NODE_PARLEY)
/** True when the parity tests would compare a parley with itself. */
export const SAME_AS_REF = CMD.join(' ') === REF.join(' ')

/** Every example document, as a path relative to `examples/`. */
export const EXAMPLE_DOCS: string[] = readdirSync(EXAMPLES, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))
  .filter((f) => {
    const v: unknown = JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8'))
    return typeof v === 'object' && v !== null && Array.isArray((v as { blocks?: unknown }).blocks)
  })
  .sort()

export interface Ran {
  code: number
  stdout: string
  stderr: string
}

export interface RunOptions {
  cwd?: string | undefined
  env?: Record<string, string | undefined> | undefined
  input?: string | undefined
  timeoutMs?: number | undefined
  /** Run the reference instead of the parley under test. */
  ref?: boolean | undefined
}

/** A temp folder for one test: `docs/` for documents and `state/` as XDG_STATE_HOME. */
export class Space {
  readonly root: string
  readonly docs: string
  readonly state: string

  constructor() {
    // realpath: macOS tmpdir is a symlink, and parley prints real paths.
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'parley-conform-')))
    this.docs = join(this.root, 'docs')
    this.state = join(this.root, 'state')
    mkdirSync(this.docs)
    mkdirSync(this.state)
  }

  /** Copies examples (paths relative to `examples/`) into `docs/`, flat; returns their ids. */
  examples(...files: string[]): string[] {
    return files.map((f) => {
      const src = join(EXAMPLES, f)
      cpSync(src, join(this.docs, basename(f)))
      // Media a document names sits beside it in the example folder.
      for (const m of readdirSync(dirname(src)))
        if (!m.endsWith('.json') && !existsSync(join(this.docs, m)))
          cpSync(join(dirname(src), m), join(this.docs, m), { recursive: true })
      return basename(f, '.json')
    })
  }

  path(...parts: string[]): string {
    return join(this.root, ...parts)
  }

  doc(id: string): string {
    return join(this.docs, `${id}.json`)
  }

  read(...parts: string[]): string {
    return readFileSync(this.path(...parts), 'utf8')
  }

  json<T = Record<string, unknown>>(...parts: string[]): T {
    return JSON.parse(this.read(...parts)) as T
  }

  write(rel: string, text: string): string {
    const p = this.path(rel)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, text)
    return p
  }

  /** Makes the space a git checkout with every file committed, for `/f/` and the checkout scope. */
  git(): this {
    const git = spawnRunner('git')
    const env = {
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@example.com',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@example.com',
    }
    for (const argv of [
      ['init', '-q'],
      ['add', '-A'],
      ['commit', '-qm', 'fixture'],
    ]) {
      const r = git.run(argv, { cwd: this.root, env })
      if (r.exitCode !== 0) throw new Error(`git ${argv.join(' ')}: ${r.stderr}`)
    }
    return this
  }

  /** The environment every parley in this space runs with. */
  env(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
    return { XDG_STATE_HOME: this.state, PARLEY_HINTS: '0', NO_COLOR: '1', ...extra }
  }

  /** Runs parley with `args` in the space's root. */
  async run(args: string[], opts: RunOptions = {}): Promise<Ran> {
    return parley(args, { cwd: this.root, ...opts, env: this.env(opts.env) })
  }

  /** Runs `args` with `--json` and parses the one line it prints. */
  async json1(args: string[], opts: RunOptions = {}): Promise<Envelope & Ran> {
    const r = await this.run([...args, '--json'], opts)
    return { ...envelope(r.stdout), ...r }
  }

  /** Starts `parley serve`; `close()` stops it. */
  async serve(args: string[] = ['docs'], opts: RunOptions = {}): Promise<Served> {
    return serve(args, { cwd: this.root, ...opts, env: this.env(opts.env) })
  }

  remove(): void {
    rmSync(this.root, { recursive: true, force: true })
  }
}

/** Every server `serve` started that has not exited, with the folder that holds its output. */
const running = new Map<ManagedProcessHandle, string>()
/** Stops the commands still running when `stopServers` runs, such as a `serve` that did not reuse. */
let runs = new AbortController()
/** The file the run's global setup names (servers.ts): a line as each server starts and ends. */
const LEDGER = process.env['PARLEY_CONFORM_SERVERS']
/** Set once the file's servers were stopped: a case that timed out may still try to start one. */
let swept = false
const notSwept = (what: string) => {
  if (swept) throw new Error(`${what} after this file's servers were stopped`)
}

/** Lets a file start servers again: setup.ts calls it first, so files may share a worker. */
export function startServers(): void {
  swept = false
}

/** Stops every server and command still running: a case that failed or timed out leaves them. */
export async function stopServers(): Promise<void> {
  swept = true
  runs.abort()
  runs = new AbortController()
  await Promise.all(
    [...running].map(async ([proc, dir]) => {
      await stopProcess(proc)
      rmSync(dir, { recursive: true, force: true })
    }),
  )
}

/** Runs a parley with `args`. */
export async function parley(args: string[], opts: RunOptions = {}): Promise<Ran> {
  notSwept(`parley ${args.join(' ')}`)
  const [bin, ...lead] = opts.ref ? REF : CMD
  const r = await spawnRunnerAsync(bin).run([...lead, ...args], {
    cwd: opts.cwd ?? PKG,
    env: { PARLEY_HINTS: '0', NO_COLOR: '1', ...opts.env },
    input: opts.input,
    timeoutMs: opts.timeoutMs ?? 30_000,
    signal: runs.signal,
  })
  return { code: r.exitCode, stdout: r.stdout, stderr: r.stderr }
}

/** The `--json` envelope every command prints (docs/guide/help-json.txt). */
export interface Envelope {
  v: number
  ok: boolean
  command: string
  warnings: string[]
  next: { run: string; why: string }[]
  error?: { code: string; message: string; candidates?: string[] }
  [field: string]: unknown
}

/** Parses one `--json` line; throws with the text when it is not one JSON object. */
export function envelope(stdout: string): Envelope {
  const line = stdout.trim()
  if (line.includes('\n')) throw new Error(`--json printed more than one line:\n${stdout}`)
  try {
    return JSON.parse(line) as Envelope
  } catch {
    throw new Error(`--json printed no JSON:\n${stdout}`)
  }
}

export interface Served {
  url: string
  port: number
  /** The `serve --json` line. */
  started: Envelope
  close(): Promise<void>
}

/** Starts `parley serve --port 0 --json` and waits for the line naming its URL. */
export async function serve(args: string[], opts: RunOptions = {}): Promise<Served> {
  notSwept(`parley serve ${args.join(' ')}`)
  const [bin, ...lead] = opts.ref ? REF : CMD
  const dir = mkdtempSync(join(tmpdir(), 'parley-serve-out-'))
  const out = join(dir, 'out')
  const err = join(dir, 'err')
  // The child writes to files, so a server that fills a pipe never blocks.
  const fds = [openSync(out, 'w'), openSync(err, 'w')] as const
  const withPort = args.includes('--port') ? args : [...args, '--port', '0']
  const argv = [...lead, 'serve', ...withPort, '--json']
  const proc: ManagedProcessHandle = managedProcessRunner(bin).run(argv, {
    cwd: opts.cwd ?? PKG,
    env: { PARLEY_HINTS: '0', NO_COLOR: '1', ...opts.env },
    processGroup: true,
    stdio: { stdout: fds[0], stderr: fds[1] },
  })
  for (const fd of fds) closeSync(fd)
  running.set(proc, dir)
  const record = (line: Ledger) => {
    if (LEDGER && proc.pid > 0) appendFileSync(LEDGER, `${JSON.stringify(line)}\n`)
  }
  // Its start time tells it from a later process that reuses the pid.
  if (LEDGER && proc.pid > 0)
    record({ pid: proc.pid, args: argv.join(' '), start: startedAt(proc.pid) })
  let ended = false
  void proc.exited.then(() => {
    ended = true
    running.delete(proc)
    record({ pid: proc.pid, gone: true })
  })
  const deadline = Date.now() + (opts.timeoutMs ?? 20_000)
  for (;;) {
    const text = readFileSync(out, 'utf8')
    if (text.includes('\n')) {
      const started = envelope(text.split('\n')[0]!)
      const url = typeof started['url'] === 'string' ? started['url'] : ''
      if (!started.ok || !url) {
        await stopProcess(proc)
        throw new Error(`serve did not start: ${text}${readFileSync(err, 'utf8')}`)
      }
      return {
        url,
        // A LAN server's link names `<this machine>`, not a host a URL parser takes.
        port: Number(/:(\d+)\//.exec(url)?.[1]),
        started,
        async close() {
          // SIGTERM, then SIGKILL if the server is still up after a grace.
          if (!ended) await stopProcess(proc)
          rmSync(dir, { recursive: true, force: true })
        },
      }
    }
    if (ended || Date.now() > deadline) {
      await stopProcess(proc)
      throw new Error(
        `serve printed no line${ended ? ' and exited' : ' in time'}: ${readFileSync(err, 'utf8')}`,
      )
    }
    await sleep(25)
  }
}

/**
 * What may differ between two correct parleys: the temp folder, the build id (a digest of the
 * built program) and the page digests that hash it, and times made at run time.
 */
export function normalize(text: string, root: string): string {
  return (
    text
      .replaceAll(root, '<root>')
      .replace(/\(build [0-9a-f]{12}\)/g, '(build <id>)')
      // The page names its build in Settings › About, and two digests hash the shell that holds it.
      .replace(/(<dt>Build<\/dt><dd><code>)[0-9a-f]{12}(<\/code>)/g, '$1<id>$2')
      // A served page names the program that serves it; its path is per build, not whether it is named.
      .replace(/(<dt>Served by<\/dt><dd><code>)[^<]*(<\/code>)/g, '$1<program>$2')
      // (also inside a JSON string, where the quotes are escaped)
      .replace(/(\\*")(version|shell)\1:\1[0-9a-f]{16}\1/g, '$1$2$1:$1<digest>$1')
      .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z\b/g, '<time>')
  )
}

/**
 * Throws unless `mine` equals `ref`, naming the first difference with some text around it, so a
 * one-line page that differs in one place reads as that place rather than a 300 KB diff.
 */
export function sameText(what: string, mine: string, ref: string): void {
  if (mine === ref) return
  let i = 0
  while (i < mine.length && i < ref.length && mine[i] === ref[i]) i++
  const line = mine.slice(0, i).split('\n').length
  const around = (t: string) => JSON.stringify(t.slice(Math.max(0, i - 120), i + 120))
  throw new Error(
    `${what} differs from the reference at line ${line}, offset ${i} (lengths ${mine.length} and ${ref.length}):\n` +
      `  this parley: ${around(mine)}\n  reference:   ${around(ref)}`,
  )
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Polls `fn` until it returns something other than undefined. */
export async function until<T>(
  what: string,
  fn: () => Promise<T | undefined> | T | undefined,
  ms = 10_000,
): Promise<T> {
  const deadline = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v !== undefined) return v
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await sleep(40)
  }
}

export interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

/** One HTTP request to a served parley; never throws for a status code. */
export function http(
  port: number,
  path: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string; host?: string } = {},
): Promise<Reply> {
  return new Promise((done, fail) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: opts.method ?? 'GET',
        headers: { ...(opts.host ? { host: opts.host } : {}), ...opts.headers },
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c: string) => (body += c))
        res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, body }))
      },
    )
    req.on('error', fail)
    req.setTimeout(10_000, () => req.destroy(new Error(`${path}: no answer in 10 s`)))
    if (opts.body !== undefined) req.write(opts.body)
    req.end()
  })
}

/** An open `/events` stream; `next()` resolves with the next event's parsed `data`. */
export interface EventStream {
  next(
    match?: (e: Record<string, unknown>) => boolean,
    ms?: number,
  ): Promise<Record<string, unknown>>
  close(): void
}

export function events(port: number, path = '/events'): Promise<EventStream> {
  return new Promise((done, fail) => {
    const queue: Record<string, unknown>[] = []
    let wake: (() => void) | undefined
    const req = request({ host: '127.0.0.1', port, path }, (res) => {
      if (res.statusCode !== 200) return fail(new Error(`${path}: ${res.statusCode}`))
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => {
        buf += c
        let i: number
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i)
          buf = buf.slice(i + 2)
          const data = block
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trimStart())
            .join('\n')
          if (data) {
            try {
              queue.push(JSON.parse(data) as Record<string, unknown>)
            } catch {
              queue.push({ raw: data })
            }
            wake?.()
          }
        }
      })
      done({
        async next(match = () => true, ms = 10_000) {
          const deadline = Date.now() + ms
          for (;;) {
            const i = queue.findIndex(match)
            if (i >= 0) return queue.splice(i, 1)[0]!
            const left = deadline - Date.now()
            if (left <= 0) throw new Error(`no matching event in ${ms} ms`)
            await new Promise<void>((r) => {
              wake = r
              setTimeout(r, Math.min(left, 200))
            })
          }
        },
        close: () => req.destroy(),
      })
    })
    req.on('error', (e) => fail(e))
    req.end()
  })
}
