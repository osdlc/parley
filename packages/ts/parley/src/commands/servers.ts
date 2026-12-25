/**
 * parley status, open and stop — the servers `parley serve` runs, read from their records in the
 * user's state directory (`serversDir`).
 *
 *   parley status [dir] [--all|--machine]  running servers, the documents each serves, who each
 *                                          waits on
 *   parley open <doc> [--launch]  the page's link on the server for the document's folder (a
 *                                 markdown file served by `serve <file.md>` too)
 *   parley stop [dir] [--all|--machine]    send the server for a folder SIGTERM, after checking
 *                                          the pid
 *
 * One scope pair for both commands. A server is in this checkout when its folder's nearest git
 * root is the working directory's nearest git root; a nested worktree or repository is another
 * checkout. With no git root, the working directory is the checkout and only a server for that
 * exact folder is in it. `status` lists the servers for the checkout by default, or one folder;
 * `--all` is the same as the default; `--machine` lists every server on the machine. `stop` takes the folder `dir` (default
 * docs/parley, not the checkout); `--all` stops every server in the checkout and `--machine` every
 * server on the machine. The JSON of both says which `scope` it used; the text output names it on stderr.
 * All three ask the recorded port whether a parley server is there (`checkServer`) before they
 * list, link or signal it: a live pid alone may be a reused one.
 *
 * Exit codes: 0 ok, 1 failed (no server for the document, a server did not stop), 2 usage.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'
import { spawnRunner } from '@osdlc/command-seam'

import {
  listServers,
  parseAnswers,
  readAnswersText,
  answersPath,
  realDir,
  removeServerInfo,
  runningServer,
  type ServerRecord,
} from '../lib/answers-file.ts'
import { alive } from '../lib/file-lock.ts'
import { docFile, folderArg } from '../lib/cli-path.ts'
import type { ParleyDoc } from '../lib/compose.ts'
import { isDocFile } from '../lib/doc.ts'
import { mdDocId } from '../lib/md-doc.ts'
import { columns, fail, type Hint, printHints, printJson, usageError } from '../lib/envelope.ts'
import { projectRoot } from '../lib/files.ts'
import { listeningDocs } from '../lib/listener.ts'
import { type Waits, waitsOn } from '../lib/waits.ts'
import { checkServer, serverBase } from '../lib/server-check.ts'
import { isDocPath } from './serve.ts'

/** How long `stop` waits for the server to exit after SIGTERM. */
const STOP_MS = 5000

const base = serverBase

/** A folder as printed: relative to `cwd` when it is inside it, else absolute. */
function shown(dir: string, cwd: string): string {
  const rel = relative(cwd, dir)
  return rel === '' ? '.' : rel.startsWith('..') || isAbsolute(rel) ? dir : rel
}

/** The servers a command acts on: one folder, this checkout, or the whole machine. */
type Scope = 'folder' | 'checkout' | 'machine'

/**
 * Is `dir` in the checkout `root`? Its own nearest git root must be `root`, so a nested worktree
 * or repository is another checkout. With no git root the working directory is the checkout and
 * only `dir === root` is in it.
 */
const inCheckout = (dir: string, root: string) => realDir(projectRoot(dir)) === root

/** The stderr line that names the scope a text run used. */
function scopeLine(scope: Scope, root: string, folder?: string): string {
  const at = scope === 'machine' ? '' : ` ${scope === 'folder' ? (folder ?? root) : root}`
  return `scope: ${scope}${at}`
}

/** A document as `status` lists it: who it waits on, with the numbers behind the phrase. */
type DocLine = { id: string; title: string } & (
  | (Pick<Waits, 'unreplied' | 'answered' | 'questions' | 'unread' | 'listening'> & {
      waitsOn: Waits['on']
      detail: string
    })
  | { waitsOn: 'unreadable'; detail: string }
)

/** The documents a server serves and who each waits on. */
function documents(dir: string): DocLine[] {
  const listening = listeningDocs(dir)
  let names: string[]
  try {
    names = readdirSync(dir).filter((f) => isDocFile(f) && isDocPath(join(dir, f)))
  } catch {
    return []
  }
  return names.sort().map((f): DocLine => {
    const id = f.slice(0, -5)
    try {
      const doc = JSON.parse(readFileSync(join(dir, f), 'utf8')) as ParleyDoc
      const a = parseAnswers(readAnswersText(answersPath(dir, id), id))
      const { on, verdict: _verdict, ...w } = waitsOn(doc, a, listening.has(id))
      return { id, title: doc.title, waitsOn: on, ...w }
    } catch (e) {
      return {
        id,
        title: id,
        waitsOn: 'unreadable',
        detail: `cannot be read: ${e instanceof Error ? e.message : String(e)}`,
      }
    }
  })
}

const statusCli = defineCli({
  name: 'parley status',
  summary: 'List the running servers, their documents and who each document waits on.',
  flags: {
    all: { kind: 'boolean', help: 'every server in this checkout, the default without a folder' },
    machine: { kind: 'boolean', help: 'every server on the machine, not only this checkout' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [
    {
      name: 'dir',
      help: 'list only the server for this folder (default: the servers for this checkout)',
    },
  ],
})

export async function status(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = statusCli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'status', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  const all = values.all === true
  const machine = values.machine === true
  if (all && machine)
    return usageError(ctx, argv, 'status', '--all and --machine are two scopes; give one')
  if ((all || machine) && positionals[0] !== undefined)
    return usageError(
      ctx,
      argv,
      'status',
      `--${machine ? 'machine' : 'all'} lists every server in its scope; it takes no folder`,
    )
  const want = positionals[0] === undefined ? undefined : realDir(resolve(ctx.cwd, positionals[0]))
  const root = realDir(projectRoot(ctx.cwd))
  const scope: Scope = machine ? 'machine' : want !== undefined ? 'folder' : 'checkout'
  const inScope = (s: ServerRecord) =>
    machine || (want !== undefined ? s.dir === want : inCheckout(s.dir, root))
  const warnings: string[] = []
  if (!json) {
    ctx.io.stderr(`parley: ${scopeLine(scope, root, want)}\n`)
    if (all)
      ctx.io.stderr(
        'parley: --all now means this checkout, the default; --machine lists every server on the machine\n',
      )
  }
  const servers: { s: ServerRecord; docs: DocLine[] }[] = []
  for (const s of listServers().filter(inScope)) {
    const check = await checkServer(s)
    if (check === 'no') {
      warnings.push(`pid ${s.pid} (port ${s.port}, ${s.dir}) is not a parley server; ignored`)
      continue
    }
    if (check === 'unknown')
      warnings.push(`could not confirm that pid ${s.pid} (port ${s.port}) is a parley server`)
    servers.push({ s, docs: documents(s.dir) })
  }
  const next: Hint[] = []
  const hint = (run: string, why: string) => next.length < 3 && next.push({ run, why })
  // The next-step rules in order: sends with no reply first, then a listener to start.
  const docs = servers.flatMap(({ s, docs }) =>
    docs.map((d) => ({ d, at: folderArg(s.dir, ctx.cwd) })),
  )
  for (const { d, at } of docs)
    if (d.waitsOn === 'agent' && d.unreplied)
      hint(`parley answers ${d.id}${at}`, `read the ${d.unreplied} sends and reply`)
  for (const { d, at } of docs)
    if (d.waitsOn === 'agent' && !d.unreplied)
      hint(`parley answers ${d.id}${at}`, 'changes requested: revise, then --new-round')
  for (const { d, at } of docs)
    if (d.waitsOn === 'reviewer' && !d.listening)
      hint(`parley answers ${d.id}${at} --wait`, "listen, or the reviewer's sends wait unseen")
  if (!servers.length) {
    const none = `no parley server runs ${
      machine ? 'on this machine' : want ? `for ${shown(want, ctx.cwd)}` : 'for this checkout'
    }`
    next.push({ run: `parley serve${want ? folderArg(want, ctx.cwd) : ''}`, why: 'start one' })
    if (json)
      printJson(ctx, { command: 'status', scope, servers: [], message: none, warnings, next })
    else {
      ctx.io.stdout(`${none}\n`)
      for (const w of warnings) ctx.io.stderr(`parley status: ${w}\n`)
      printHints(ctx, next)
    }
    return EXIT.ok
  }
  if (json) {
    printJson(ctx, {
      command: 'status',
      scope,
      servers: servers.map(({ s, docs }) => ({
        url: `${base(s)}/`,
        pid: s.pid,
        dir: s.dir,
        documents: docs,
      })),
      warnings,
      next,
    })
    return EXIT.ok
  }
  const out: string[] = []
  for (const { s, docs } of servers) {
    out.push(`${base(s)}/  ${shown(s.dir, ctx.cwd)}  pid ${s.pid}`)
    if (!docs.length) out.push('  no documents')
    const rows = docs.map((d) => [
      d.id,
      d.waitsOn === 'finished' || d.waitsOn === 'unreadable' ? d.waitsOn : `waits on ${d.waitsOn}`,
      d.detail,
    ])
    if (rows.length) out.push(...columns(rows).map((l) => `  ${l}`))
  }
  ctx.io.stdout(`${out.join('\n')}\n`)
  for (const w of warnings) ctx.io.stderr(`parley status: ${w}\n`)
  printHints(ctx, next)
  return EXIT.ok
}

const openCli = defineCli({
  name: 'parley open',
  summary: "Print a document's page link on the running server for its folder.",
  flags: {
    launch: { kind: 'boolean', help: 'also open the link in the default browser' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [
    {
      name: 'doc',
      required: true,
      help: 'a path to <id>.json or to a markdown file, or an id in docs/parley',
    },
  ],
})

/** The program that opens a link in the user's browser. */
function launcher(url: string): [string, string[]] {
  if (process.platform === 'darwin') return ['open', [url]]
  if (process.platform === 'win32') return ['cmd', ['/c', 'start', '""', url]]
  return ['xdg-open', [url]]
}

export async function open(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = openCli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'open', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  const file = docFile(positionals[0]!, ctx.cwd)
  if (!existsSync(file))
    return fail(ctx, json, 'open', {
      code: 'no-document',
      message: `${positionals[0]}: no document at ${file}`,
    })
  const dir = dirname(file)
  // A markdown file in document mode is served under the id its name gives.
  const id = /\.md$/i.test(file) ? (mdDocId(basename(file)) ?? '') : basename(file, '.json')
  const recorded = runningServer(dir)
  const check = recorded ? await checkServer({ ...recorded, dir: realDir(dir) }) : 'no'
  if (!recorded || check === 'no')
    return fail(
      ctx,
      json,
      'open',
      { code: 'no-server', message: `no parley server runs for ${shown(dir, ctx.cwd)}` },
      [{ run: `parley serve${folderArg(dir, ctx.cwd)}`, why: 'start one' }],
    )
  const warnings: string[] =
    check === 'unknown'
      ? [`could not confirm that pid ${recorded.pid} is a parley server; the link may be wrong`]
      : []
  const url = `${base(recorded)}/d/${encodeURIComponent(id)}${recorded.token ? `?t=${recorded.token}` : ''}`
  let launched = false
  if (values.launch) {
    const [bin, args] = launcher(url)
    // The link, token included, is an argument and shows in the process list while the opener
    // runs. A token exists only for a server on the network, and it is on the screen anyway.
    const r = spawnRunner(bin).run(args, { cwd: ctx.cwd, timeoutMs: 10_000 })
    launched = r.exitCode === 0 && !r.neverExited
    if (!launched) warnings.push(`could not open a browser with ${bin}; open the link yourself`)
  }
  const listening = listeningDocs(dir).has(id)
  const next: Hint[] = [
    listening
      ? { run: 'parley status', why: 'who each document waits on' }
      : {
          run: `parley answers ${id}${folderArg(dir, ctx.cwd)} --wait`,
          why: 'listen for the reviewer',
        },
  ]
  if (json) printJson(ctx, { command: 'open', doc: id, url, launched, warnings, next })
  else {
    ctx.io.stdout(`${url}\n`)
    for (const w of warnings) ctx.io.stderr(`parley open: ${w}\n`)
    printHints(ctx, next)
  }
  return EXIT.ok
}

const stopCli = defineCli({
  name: 'parley stop',
  summary:
    'Stop the server for a folder: SIGTERM, after the recorded port confirms a parley server. Without a folder it stops the server for docs/parley. --all stops every server in this checkout; --machine every server on the machine.',
  flags: {
    all: {
      kind: 'boolean',
      help: 'stop every server in this checkout (inside the nearest git root)',
    },
    machine: { kind: 'boolean', help: 'stop every server on the machine, in any checkout' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [
    {
      name: 'dir',
      help: 'folder of documents (default docs/parley; status defaults to the checkout)',
    },
  ],
})

/** SIGTERM the server and wait for it to go. Undefined when it stopped, else why not. */
async function signalAndWait(s: ServerRecord): Promise<string | undefined> {
  try {
    process.kill(s.pid, 'SIGTERM')
  } catch (e) {
    return `cannot signal pid ${s.pid}: ${e instanceof Error ? e.message : String(e)}`
  }
  for (let waited = 0; waited < STOP_MS; waited += 50) {
    if (!alive(s.pid)) {
      removeServerInfo(s.dir, s)
      return undefined
    }
    await sleep(50)
  }
  return `pid ${s.pid} did not exit in ${STOP_MS / 1000} s`
}

export async function stop(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = stopCli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'stop', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  const all = values.all === true
  const machine = values.machine === true
  if (all && machine)
    return usageError(ctx, argv, 'stop', '--all and --machine are two scopes; give one')
  if ((all || machine) && positionals[0] !== undefined)
    return usageError(
      ctx,
      argv,
      'stop',
      `--${machine ? 'machine' : 'all'} stops every server in its scope; it takes no folder`,
    )
  const scope: Scope = machine ? 'machine' : all ? 'checkout' : 'folder'
  const root = realDir(projectRoot(ctx.cwd))
  const given = resolve(ctx.cwd, positionals[0] ?? 'docs/parley')
  // A markdown file names the server for its folder, as `serve <file.md>` started it.
  const dir = realDir(/\.md$/i.test(given) ? dirname(given) : given)
  if (!json) ctx.io.stderr(`parley: ${scopeLine(scope, root, dir)}\n`)
  const targets = listServers().filter((s) =>
    machine ? true : all ? inCheckout(s.dir, root) : s.dir === dir,
  )
  const stopped: { url: string; pid: number; dir: string }[] = []
  const problems: string[] = []
  const warnings: string[] = []
  for (const s of targets) {
    const check = await checkServer(s)
    if (check === 'no') {
      // The record outlived its server and the pid went to another process: nothing to stop.
      removeServerInfo(s.dir, s)
      warnings.push(
        `pid ${s.pid} (port ${s.port}, ${shown(s.dir, ctx.cwd)}) is not a parley server; its record was removed and nothing was signalled`,
      )
    } else if (check === 'unknown') {
      problems.push(
        `cannot tell whether pid ${s.pid} (port ${s.port}) is a parley server; not signalled, record kept`,
      )
    } else {
      const why = await signalAndWait(s)
      if (why) problems.push(why)
      else stopped.push({ url: `${base(s)}/`, pid: s.pid, dir: s.dir })
    }
  }
  const nothing = !stopped.length && !problems.length
  const message = nothing
    ? `no parley server runs ${
        machine ? 'on this machine' : all ? 'for this checkout' : `for ${shown(dir, ctx.cwd)}`
      }; nothing to stop`
    : undefined
  const next: Hint[] = stopped.length
    ? [
        {
          run: `parley serve${scope === 'folder' ? folderArg(dir, ctx.cwd) : ''}`,
          why: 'start it again',
        },
      ]
    : nothing && !targets.length
      ? [{ run: 'parley status --machine', why: 'which servers run' }]
      : []
  if (problems.length) {
    const error = { code: 'not-stopped', message: problems.join('; ') }
    if (json) {
      printJson(ctx, { command: 'stop', scope, stopped, warnings, next }, error)
    } else {
      for (const x of stopped)
        ctx.io.stdout(`stopped ${x.url}  ${shown(x.dir, ctx.cwd)}  pid ${x.pid}\n`)
      for (const w of warnings) ctx.io.stderr(`parley stop: ${w}\n`)
      ctx.io.stderr(`parley stop: ${error.message}\n`)
    }
    return EXIT.error
  }
  if (json)
    printJson(ctx, {
      command: 'stop',
      scope,
      stopped,
      ...(message ? { message } : {}),
      warnings,
      next,
    })
  else {
    ctx.io.stdout(
      message
        ? `${message}\n`
        : stopped.map((x) => `stopped ${x.url}  ${shown(x.dir, ctx.cwd)}  pid ${x.pid}\n`).join(''),
    )
    for (const w of warnings) ctx.io.stderr(`parley stop: ${w}\n`)
    printHints(ctx, next)
  }
  return EXIT.ok
}
