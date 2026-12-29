/**
 * parley serve — the server. Serves every `<id>.json` in a folder as a rendered page and persists
 * answers beside it as `<id>.answers.json`.
 *
 *   parley serve [dir] [--port 4321] [--host 0.0.0.0] [--root <path>] [--storybook <url>]
 *     dir defaults to docs/parley; host defaults to 127.0.0.1 (loopback only).
 *     dir may be a markdown file instead (document mode, lib/md-doc.ts): it is served from its
 *     folder as one more document, its answers beside it.
 *     root is the project whose files the pages link to; it defaults to the git checkout holding dir.
 *     Pass --host 0.0.0.0 to review from another machine on the LAN. A host that is not loopback
 *     gets a random token, printed in the link; every request needs it, from the link's `?t=` or
 *     the cookie the first visit sets. Anyone with the link can read every tracked file, so a
 *     committed secret (a tracked .env or key) is readable to them.
 *     Requests are checked against the Host header (DNS rebinding): only 127.0.0.1, localhost,
 *     [::1] and the --host value pass, except with --host 0.0.0.0 or ::, where any Host does.
 *
 *   GET  /            index of documents and who each waits on; ?show=you|agent|finished filters it.
 *                     Its CSP runs only its theme script. Other JSON is skipped
 *   GET  /d/<id>      the rendered page, with a CSP that runs only the page's own scripts. Every
 *                     route keys on the file name (<id>.json). /d/<id> with no <id>.json redirects
 *                     to the file whose document has that `id` (which `check` rejects)
 *   GET  /a/<id>      answers JSON (empty answers if none yet), with its version as the ETag.
 *                     parley-file names the answers file, parley-broken says why a save would be refused
 *                     (the file's shape), and parley-listening is 1 while a listener waits on the document,
 *                     and parley-old is 1 when a newer build is on disk than this server runs
 *   PUT  /a/<id>      the page's save: its answers, with If-Match set to the ETag it is based on. A
 *                     parley-cid header (the page and the CLI send one) names the change; one sent again
 *                     after it was stored gets 200 with the current answers and writes nothing, also on POST.
 *                     A current one is merged with what is on disk by `recordAnswers`
 *                     (lib/lifecycle.ts: stamps, history, agent replies) and answered 200 with the
 *                     stored answers and their ETag; a stale one gets 409 with the current answers,
 *                     no If-Match gets 428, and a document that cannot be read 503 with Retry-After
 *   PUT  /crop/<id>/<comment>  the page's PNG snapshot of a region comment, saved as x/crops/<id>/<comment>.png beside the
 *                     documents; image/png only, at most 512 px a side and 512 KB, 200 crops a document, comment id in the page's form; 200 with {path}
 *   POST /a/<id>      an agent change from the CLI (lib/agent-change.ts): a reply, a seen mark, a new
 *                     round, a read mark; 200 with the stored answers, 404 when a reply or mark names no thread
 *   GET  /storybook?url=<base>  whether a local Storybook answers, as {ok}; the page shows a start hint when not
 *   GET  /events      server-sent events: {kind: "doc" | "answers", id, seq, log, folder} when a file's content changes;
 *                     seq and log are the document's log head and log id (lib/event-log.ts)
 *   GET  /log/<id>?after=<seq>&log=<id>  the ops after the page's cursor: {log, head, ops}, or when
 *                     the cursor is ahead of the head, older than the retained ops, or from another
 *                     log, {log, head, reset: true, state: <answers>}. Without `after` the cursor is 0.
 *                     Every answers response (GET /log, GET /a, PUT /a, POST /a) carries parley-seq (the
 *                     log head the answers are at) and parley-log (the log's id), so a page starts its
 *                     cursor. A `doc` op is logged when the document file changes, and when a new
 *                     build serves it, so a page that sees one fetches the document again
 *   GET  /me          {me, owner}: who the page writes as (lib/identity.ts); null `me` on the network
 *                     link, where the page names its guest in a parley-who header. PUT {name} from
 *                     the local page renames the owner
 *   GET  /whoami      {parley: "server", pid, dir}: how status, open and stop tell this server from a reused pid
 *                     (a document that stays not JSON too); {kind: "listeners", on: [id]} on connect
 *                     and when the documents a listener waits on change
 *   GET  /server      the server's load as a page that fetches /server.json again every 3 s: memory, CPU,
 *                     event loop delay, the machine's load, and the documents, pages and saves; the index's CSP
 *                     with the page's own script added. GET /server.json gives the same numbers
 *                     (lib/server-load.ts), and neither names a path, user or host
 *   GET  /f/<path>    a project file read-only: .md rendered (?view=source for its lines), anything else as
 *                     numbered source; #L12-L20 highlights; images and PDFs as themselves;
 *                     ?part=body is the body alone, for the page's file viewer. Only files
 *                     git lists (tracked or untracked, not ignored), so nothing is served outside a git
 *                     checkout; text at most 1 MB, media 25 MB; always nosniff, media sandboxed,
 *                     a file page with a CSP that runs only its own script.
 *   GET  /w/<name>[?from=<dir>]  a [[wikilink]]: redirects to /f/<path> of the <name>.md that wikilink resolution picks (docs/guide/answers.md)
 *   GET  /resolve?n=…[&from=<dir>]  which [[wikilinks]] resolve, as {name: path | null}; the page unlinks the rest.
 *                     `from` is the linking file's folder; a document page omits it and gets the served folder
 *
 * Every text response, and every event, names the folder by a hash of its path (parley-folder, or
 * `folder`), so that a page left open while another folder's server took its port leaves that server
 * alone. The page names its own folder on a save, and a request that names another one gets 412.
 *
 * node:http so it runs under bun, node and deno unchanged. Pages are rendered on every request and
 * the folder is watched, so when an agent rewrites a document the open page updates in place, and
 * when it rewrites the answers the page re-reads them. A save through PUT /a/<id> is announced at
 * once. The loop is: agent writes, reviewer answers, agent reads.
 *
 * The server is the one writer of the answers files while it runs: it records itself in the
 * user's state directory, the CLI sends its changes here, and each write is made under the file's
 * lock by temp file and rename (lib/answers-file.ts).
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from 'node:http'
import type { Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import {
  type AgentChange,
  type Applied,
  agentChangeProblem,
  applyAgentChange,
  CHANGED_HEADER,
  takenMessage,
} from '../lib/agent-change.ts'
import { allQuestions } from '../lib/answers.ts'
import {
  answersEtag,
  answersJson,
  answersPath as answersFile,
  BrokenAnswersError,
  checkAnswersShape,
  parseAnswers,
  SERVER_LOCK_MS,
  sweepAnswersTemps,
  claimStart,
  folderKey,
  logsDir,
  readAnswersText,
  realDir,
  removeServerInfo,
  runningServer,
  type ServerInfo,
  updateAnswersFile,
  writeAnswersFile,
  writeServerInfo,
} from '../lib/answers-file.ts'
import { noteConfig, startFrom } from '../lib/extensions.ts'
import { LockTimeoutError, withFileLock } from '../lib/file-lock.ts'
import { answersOp } from '../lib/answers-op.ts'
import { EventLog } from '../lib/event-log.ts'
import { checkServer } from '../lib/server-check.ts'
import { answersProblem } from '../lib/answers-shape.ts'
import {
  CROP_MAX_BYTES,
  CropLimitError,
  cropProblem,
  isCommentId,
  removeCrop,
  sweepCrops,
  writeCrop,
} from '../lib/crop.ts'
import type { Answers } from '../lib/doc.ts'
import { folderArg } from '../lib/cli-path.ts'
import { fail, type Hint, printHints, printJson, usageError } from '../lib/envelope.ts'
import { DOC_ID, encodePath, isDocFile } from '../lib/doc.ts'
import { PDFJS_LIB } from '../lib/page/viewer.ts'
import { recordAnswers } from '../lib/lifecycle.ts'
import { listeningDocs } from '../lib/listener.ts'
import { mdDoc, mdDocId } from '../lib/md-doc.ts'
import { fileBody, filePage } from '../lib/file-view.ts'
import { ProjectFiles, projectRoot } from '../lib/files.ts'
import {
  INDEX_SCRIPT,
  indexPage,
  nestedMessage,
  type IndexEntry,
  type Nested,
} from '../lib/index-page.ts'
import type { ParleyDoc } from '../lib/compose.ts'
import { BUILD_ID, startedProgram, staleCheck, type Program } from '../lib/build-info.ts'
import { loadMeter } from '../lib/server-load.ts'
import { SERVER_SCRIPT, serverPage } from '../lib/server-page.ts'
import { renderDoc } from '../lib/compose.ts'
import { overlayChecks, recordChecks } from '../lib/checks.ts'
import { renderMarkdown } from '../lib/markdown.ts'
import { gitFileAt } from '../lib/excerpt.ts'
import { watchFolder, type WatchFolderOptions } from '../lib/watch.ts'
import { waitsOn } from '../lib/waits.ts'
import { loadIdentity, renameIdentity } from '../lib/identity.ts'
import { guestWho, stampWho } from '../lib/who.ts'
import { route, withBase } from '../lib/prose-kit.ts'

export const DEFAULT_PORT = 4321
/** How long a document stays not JSON before the open page is told it cannot be loaded. */
const UNREADABLE_MS = 1500
/** How often the server looks for listeners. */
const LISTENER_POLL_MS = 1000

const cli = defineCli({
  name: 'parley serve',
  summary: 'Serve every document in a folder, watch it, and save answers beside each one.',
  flags: {
    port: { kind: 'string', valueName: 'n', default: String(DEFAULT_PORT), help: 'port to bind' },
    host: {
      kind: 'string',
      valueName: 'addr',
      default: '127.0.0.1',
      help: 'address to bind; 0.0.0.0 opens it to the LAN, behind a token printed in the link',
    },
    root: {
      kind: 'string',
      valueName: 'path',
      help: 'the project whose files pages link to (default: the git checkout holding dir)',
    },
    storybook: {
      kind: 'string',
      valueName: 'url',
      help: "the Storybook stories embed from, over each document's own storybook",
    },
    json: {
      kind: 'boolean',
      help: 'print one JSON object when the server is up: url, folder, documents, next step',
    },
  },
  positionals: [
    {
      name: 'dir',
      help: 'folder of documents (default docs/parley), or a markdown file to review as a page',
    },
  ],
})

/**
 * The folder `serve` searches for the repo config from: the folder it serves, or a markdown file's
 * folder (lib/extensions.ts).
 */
const startOf = (positionals: string[], cwd: string) => {
  const given = resolve(cwd, positionals[0] ?? 'docs/parley')
  return /\.md$/i.test(given) ? dirname(given) : given
}
export const configStart = startFrom(cli, startOf)

/** A document or its answers: `<id>.json` or `<id>.answers.json`. */
const EVENT_FILE = /^([a-z0-9][a-z0-9-]*?)(\.answers)?\.json$/
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  webm: 'video/webm',
  mp4: 'video/mp4',
}
/** A Storybook base the server will probe for the page: loopback only, so it cannot be used to scan a network. */
const LOCAL_STORYBOOK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/** Whether `host` only takes connections from this machine; any other bind needs the link token. */
export function isLoopback(host: string): boolean {
  const h = host.replace(/^\[(.*)\]$/, '$1').toLowerCase()
  return h === 'localhost' || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h)
}

/** What `startServer` takes. */
export interface ServeOptions {
  /** The folder of documents. */
  dir: string
  port?: number
  host?: string
  /** The project whose files pages link to; defaults to the git checkout holding `dir`. */
  root?: string | undefined
  /** Replaces each document's `storybook` for stories that name none of their own. */
  storybook?: string | undefined
  /** How the folder is watched; for tests. */
  watch?: WatchFolderOptions | undefined
  /** The clock that stamps answers; for tests. */
  now?: (() => Date) | undefined
  /**
   * The token every request must carry. Defaults to a random one when `host` is not loopback, and
   * to none on loopback.
   */
  token?: string | undefined
  /** Ops kept per document log; for tests. */
  logKeep?: number | undefined
  /** The program file this server runs, for About and the stale-server check; for tests. */
  program?: Program | undefined
  /** A markdown file in `dir` served as a document too, under the id `mdDocId` gives its name. */
  file?: string | undefined
}

/** What `startServer` returns: `await ready` gives the port it bound, and `close()` stops it. */
export interface Server {
  server: HttpServer
  dir: string
  root: string
  /** Whether `root` is a git checkout, so project files are served. */
  listed: boolean
  /** The token each request must carry, or undefined when none is needed. */
  token: string | undefined
  /** The network listener the page turned on, or undefined while it is off. */
  readonly lan: { port: number; token: string } | undefined
  /** Resolves once the server is listening, with the port it bound. */
  ready: Promise<number>
  close(): Promise<void>
}

/** What `createHandler` takes. */
export interface HandlerOptions extends Omit<ServeOptions, 'port' | 'host'> {
  /** The path the routes are mounted under in the host's server, such as `/parley`. */
  base: string
}

/** The server's routes, for a host's own HTTP server to answer requests under `base`. */
export interface Handler {
  /** Answers a request under `base` and returns true; any other request it leaves alone. */
  handle(req: IncomingMessage, res: ServerResponse): boolean
  base: string
  dir: string
  root: string
  /** Whether project files are served: `root` was given and is a git checkout. */
  listed: boolean
  /** The token each request must carry, or undefined when none is needed. */
  token: string | undefined
  /** Stops the folder watcher and ends the open event streams. */
  close(): Promise<void>
}

/** Start the server. The caller waits on `ready` and closes it when done. */
export function startServer(opts: ServeOptions): Server {
  return open(opts, undefined) as Server
}

/**
 * The server's routes without a listener of its own, to mount under `base` in a host's server. The
 * host owns the port and the bind address. With `token` set the Host check is off; without one, only
 * loopback host names are answered. No record is written (so the CLI writes the answers file under
 * its lock), and network sharing is off. Project files (`/f/`, `/w/`) are served only when `root`
 * is given.
 */
export function createHandler(opts: HandlerOptions): Handler {
  return open(opts, mountBase(opts.base)) as Handler
}

/** `base` without a trailing slash; it must be a path of plain segments, and not `/`. */
function mountBase(base: string): string {
  const b = base.replace(/\/+$/, '')
  if (!/^(\/[A-Za-z0-9._~-]+)+$/.test(b) || b.split('/').some((s) => s === '.' || s === '..'))
    throw new Error(`base must be a path such as /parley, not ${JSON.stringify(base)}`)
  return b
}

function open(opts: ServeOptions, base: string | undefined): Server | Handler {
  const dir = resolve(opts.dir)
  // Temp files a writer killed mid-write left in the docs folder, which can be committed.
  sweepAnswersTemps(dir)
  const host = opts.host ?? '127.0.0.1'
  const root = resolve(opts.root ?? projectRoot(dir))
  const files = new ProjectFiles(root)
  const fileAt = gitFileAt(root)
  // The folder a document sits in, repo-relative: where a wikilink on the page is "nearest" from.
  const docFrom = relative(root, dir).split(sep).join('/')
  const token = opts.token ?? (isLoopback(host) ? undefined : randomBytes(18).toString('base64url'))
  const opened = token
  // Network sharing turned on from the page: a second listener on every address, with a token of
  // its own, made new each time so stopping revokes the links given out.
  let lanServer: HttpServer | undefined
  let lanToken: string | undefined
  let lanPort = 0
  const lanSockets = new Set<Socket>()
  // The real path: a restart that spells the folder another way still serves the same one.
  const folderId = hash(realDir(dir)).slice(0, 12)
  // The person running parley: what the local page writes is theirs, and the agent's replies are
  // their agent's. Read on each use, so `parley me --name` takes effect without a restart.
  loadIdentity(dir)
  const owner = () => loadIdentity(dir)
  const program = opts.program ?? startedProgram()
  const stale = program ? staleCheck(program) : () => false
  // For /server: the load since the last sample, and the answers files written since start.
  const meter = loadMeter()
  let saves = 0

  /** The hostnames a request may name; with a wildcard bind (LAN mode) any Host is accepted. */
  const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', host, `[${host}]`])
  const ANY_HOST = host === '0.0.0.0' || host === '::'
  function hostAllowed(header: string): boolean {
    if (ANY_HOST) return true
    const name = header.startsWith('[')
      ? header.slice(0, header.indexOf(']') + 1)
      : header.split(':')[0]!
    return LOCAL_HOSTS.has(name.toLowerCase())
  }

  // Document mode: the markdown file served as a document beside the folder's own.
  const mdName = opts.file ? basename(opts.file) : undefined
  const mdId = mdName ? mdDocId(mdName) : undefined
  const mdPath = mdName && join(dir, mdName)
  const isMd = (id: string) => id === mdId
  /** The `<id>.json` files that have been documents while this server ran. */
  const known = new Set<string>()
  /**
   * Whether `<id>.json` is a parley document. One that was, and now is not JSON, still is: a write
   * may be cut before its `"blocks"` key, and the page open on it is told that it cannot be read.
   */
  function isDoc(id: string): boolean {
    const path = join(dir, `${id}.json`)
    if (isDocPath(path)) known.add(id)
    else if (!existsSync(path) || isJson(path)) known.delete(id)
    return known.has(id)
  }
  /** Whether `<id>` is a document this server serves: the markdown file, or a parley `<id>.json`. */
  const hasDoc = (id: string) => (isMd(id) ? existsSync(mdPath!) : isDoc(id))
  /**
   * How many documents the folder holds, for /server, which asks every few seconds: a file that has
   * been a document while this server ran is not read again.
   */
  function docCount(): number {
    const ids = readdirSync(dir)
      .filter(isDocFile)
      .map((f) => f.slice(0, -5))
      .filter((id) => known.has(id) || isDoc(id))
    return ids.length + (mdId && existsSync(mdPath!) && !ids.includes(mdId) ? 1 : 0)
  }
  function docIds(): string[] {
    const ids = readdirSync(dir)
      .filter(isDocFile)
      .map((f) => f.slice(0, -5))
      .filter(isDoc)
    if (mdId && existsSync(mdPath!) && !ids.includes(mdId)) ids.push(mdId)
    return ids.sort()
  }
  function indexArgs(): [IndexEntry[], Nested | undefined] {
    const entries = docIds().map(readEntry)
    return [entries, entries.length ? undefined : nestedDocs(dir)]
  }
  function readDoc(id: string): ParleyDoc {
    if (isMd(id)) return mdDoc(mdPath!, id, root)
    return JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
  }
  const answersPath = (id: string) => answersFile(dir, id)
  const now = opts.now ?? (() => new Date())
  /**
   * One row of the index: the document and who it waits on, by the rule `status` uses. A document
   * or answers file that cannot be read is listed as such, so it never takes down the index.
   */
  function readEntry(id: string): IndexEntry {
    try {
      const doc = readDoc(id)
      const a = parseAnswers(readAnswersText(answersPath(id), id))
      const { on, detail, unread } = waitsOn(doc, a, listeningOn.has(id))
      return {
        id,
        title: doc.title,
        summary: doc.summary,
        on,
        detail,
        unread,
        updated: a.updated && a.updated > doc.created ? a.updated : undefined,
        created: doc.created,
      }
    } catch (e) {
      return {
        id,
        title: `${id} (cannot be read)`,
        on: 'unreadable',
        detail: String(e instanceof Error ? e.message : e),
        unread: 0,
        created: '',
      }
    }
  }

  // ---- change notifications: an event only when a file's content changed since the last one, so
  // a watcher reporting a write from before it started, or a rewrite with the same bytes, is quiet.
  const clients = new Set<ServerResponse>()
  const pending = new Map<string, NodeJS.Timeout>()
  /** The content hash of each file as last announced (or seen at startup); '-1' when missing. */
  const hashes = new Map<string, string>()
  /**
   * A file's content hash, '-1' when it is missing, or undefined when it cannot be read or is not
   * JSON yet: a write in progress, which reports again when it is done. With `raw`, the hash of
   * text that is not JSON.
   */
  const hashFile = (file: string, raw = file === mdName): string | undefined => {
    let text: string
    try {
      text = readFileSync(join(dir, file), 'utf8')
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ENOENT' ? '-1' : undefined
    }
    try {
      JSON.parse(text)
    } catch {
      return raw ? hash(text) : undefined
    }
    return hash(text)
  }
  if (existsSync(dir))
    for (const f of readdirSync(dir)) {
      const h = EVENT_FILE.test(f) || f === mdName ? hashFile(f) : undefined
      if (h !== undefined) hashes.set(f, h)
    }
  /** An event as sent: each names the folder, for a page left open from another folder's server. */
  const event = (e: object) => JSON.stringify({ ...e, folder: folderId })
  function broadcast(file: string) {
    if (file === mdName) {
      const payload = event({ kind: 'doc', id: mdId, ...position(mdId!) })
      for (const c of clients) c.write(`data: ${payload}\n\n`)
      return
    }
    const m = EVENT_FILE.exec(file)!
    // Other JSON in the folder (package.json) is not a document; a missing file is still announced.
    const own = join(dir, file)
    if (!m[2] && existsSync(own) && !isDoc(m[1]!)) return
    const payload = event({ kind: m[2] ? 'answers' : 'doc', id: m[1], ...position(m[1]!) })
    for (const c of clients) c.write(`data: ${payload}\n\n`)
  }
  function notify(file: string) {
    clearTimeout(pending.get(file))
    pending.set(
      file,
      setTimeout(() => {
        pending.delete(file)
        const now = hashFile(file)
        if (now === undefined) return void stuck(file)
        if ((hashes.get(file) ?? '-1') === now) return
        hashes.set(file, now)
        broadcast(file)
      }, 120),
    )
  }
  /**
   * A document that is still not JSON a while after its last change was not a write in progress:
   * announce it, so the open page says it cannot load it. Any change to the file first cancels this.
   */
  function stuck(file: string) {
    if (EVENT_FILE.exec(file)![2]) return
    pending.set(
      file,
      setTimeout(() => {
        pending.delete(file)
        const now = hashFile(file, true)
        if (now === undefined || (hashes.get(file) ?? '-1') === now) return
        hashes.set(file, now)
        broadcast(file)
      }, UNREADABLE_MS),
    )
  }
  const watcher = watchFolder(dir, (f) => EVENT_FILE.test(f) || f === mdName, notify, opts.watch)

  // ---- change logs: one per document (lib/event-log.ts), opened when first asked for. A sync
  // reads both files and appends an op for each whose content differs from the last op logged, so
  // the log catches up with edits made while the server was down or the watcher was late.
  const logs = new Map<string, EventLog>()
  const prevAnswers = new Map<string, unknown>()
  const logDir = join(logsDir(), folderKey(dir))
  // Logs of documents that are gone hold reviewer text; they are removed when the server starts.
  try {
    for (const f of readdirSync(logDir))
      if (!hasDoc(f.replace(/\.jsonl$/, ''))) rmSync(join(logDir, f), { force: true })
  } catch {}
  /**
   * Bring the log of document `id` up to date and return it with the answers text it is at. With
   * `given` (the text a response is about to send) the log is synced to that text, so the seq sent
   * with a body is never ahead of it; the document file is then left for the next sync.
   */
  /** The checks in the stored answers of `id`, or none when they cannot be read. */
  function storedChecks(id: string): Answers['checks'] {
    try {
      return (JSON.parse(readAnswersText(answersPath(id), id)) as Answers).checks
    } catch {
      return undefined
    }
  }

  function syncLog(id: string, cid?: string, given?: string): { log: EventLog; text: string } {
    let log = logs.get(id)
    if (!log) logs.set(id, (log = EventLog.open(join(logDir, `${id}.jsonl`), opts.logKeep)))
    const text = given ?? readAnswersText(answersPath(id), id)
    try {
      const h = answersEtag(text)
      const next: unknown = JSON.parse(text)
      if (h !== log.last('ans')) {
        const op = prevAnswers.has(id) ? answersOp(prevAnswers.get(id), next) : { full: next }
        log.append('ans', { ...op, h }, cid)
      }
      prevAnswers.set(id, next)
    } catch {
      // Not JSON (a write in progress, or broken): the next sync tries again.
    }
    // The page also changes with the build that renders it, so a new build logs a doc op.
    const dh = given === undefined ? hashFile(isMd(id) ? mdName! : `${id}.json`) : undefined
    if (dh !== undefined && dh + BUILD_ID !== log.last('doc'))
      log.append('doc', { h: dh + BUILD_ID })
    return { log, text }
  }
  /** Where the log of `id` is, for an event; nothing for a file that is not a served document. */
  function position(id: string): { seq?: number; log?: string } {
    try {
      if (!hasDoc(id)) return {}
      const { log } = syncLog(id)
      return { seq: log.head, log: log.id }
    } catch {
      return {}
    }
  }
  /**
   * A file a save would be refused for: the page says why, and which file to fix. `parley-file`
   * names it for any answers response.
   */
  function brokenHeaders(id: string, text: string): Record<string, string> {
    const h: Record<string, string> = { 'parley-file': answersName(id) }
    try {
      checkAnswersShape(parseAnswers(text))
    } catch (e) {
      if (!(e instanceof BrokenAnswersError)) throw e
      h['parley-broken'] = encodeURIComponent(e.message)
    }
    return h
  }
  /** The log's position as headers on an answers response. */
  const logHeaders = (log: EventLog) => ({
    'parley-seq': String(log.head),
    'parley-log': log.id,
  })

  // ---- listeners: which documents an agent waits on (lib/listener.ts), sent to every page on
  // connect and whenever it changes.
  // The poll owns the state: a connecting page runs it, then is told its answer. A read beside it
  // could say "on" just before the heartbeat stops, and the poll, seeing no change from its own
  // last answer, would never correct it.
  let listeningOn = listeningDocs(dir)
  const keyOf = (on: Set<string>) => [...on].sort().join(' ')
  // Whether a newer build is on disk goes with it, so an open page says so too.
  let old = stale()
  let listening = keyOf(listeningOn)
  const listeningEvent = (on: Set<string>) =>
    `data: ${event({ kind: 'listeners', on: [...on].sort(), ...(old && { old }) })}\n\n`
  const pollListeners = () => {
    const on = listeningDocs(dir)
    const key = keyOf(on)
    const nowOld = stale()
    if (key === listening && nowOld === old) return
    listening = key
    old = nowOld
    listeningOn = on
    for (const c of clients) c.write(listeningEvent(on))
  }
  const listenerPoll = setInterval(pollListeners, LISTENER_POLL_MS)
  listenerPoll.unref()
  /** Where a document's answers file is, as the page names it: from the project root when inside it. */
  const answersName = (id: string) => {
    const rel = relative(root, answersPath(id))
    return encodeURIComponent(
      rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : `${id}.answers.json`,
    )
  }

  /**
   * Whether the request carries the token: the cookie, or `?t=` from the printed link. A GET with a
   * good `?t=` is answered with the cookie and a redirect to the same URL without it, so the token
   * stays out of the address bar and the Referer. Returns false once it has answered the request.
   */
  function tokenOk(req: IncomingMessage, res: ServerResponse, url: URL, lan: boolean): boolean {
    const token = lan ? lanToken : opened
    if (!token) return true
    const name = `parley-${req.socket.localPort}`
    const cookie = (req.headers.cookie ?? '')
      .split(';')
      .map((c) => c.trim().split('='))
      .find(([k]) => k === name)?.[1]
    if (cookie !== undefined && same(cookie, token)) return true
    const bearer = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (bearer !== undefined && same(bearer, token)) return true
    const given = url.searchParams.get('t')
    if (given !== null && same(given, token)) {
      if (req.method !== 'GET') return true
      url.searchParams.delete('t')
      // Lax, not Strict: a link clicked on another site (chat, mail) is a cross-site navigation,
      // and Chromium would not send a Strict cookie on the request this redirect leads to.
      res.writeHead(302, {
        // `Path=/parley` covers `/parley` itself; `Path=/parley/` would not (RFC 6265 §5.1.4).
        'set-cookie': `${name}=${token}; Path=${base ?? '/'}; HttpOnly; SameSite=Lax`,
        // One leading slash: a path such as `//evil.com/` would be a redirect to another host.
        location: `${base ?? ''}/${url.pathname.replace(/^\/+/, '')}${url.search}`,
        'cache-control': 'no-store',
      })
      res.end()
      return false
    }
    res.writeHead(401, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
    res.end('this server needs its token: open the link `parley serve` printed\n')
    return false
  }

  // Every open connection, so close() can end each one. On Node, closeAllConnections() already
  // does; under Bun it can miss a connection that is mid-request, and the browser then reuses it
  // to reopen /events on a stopped server.
  const sockets = new Set<Socket>()
  const handle = (req: IncomingMessage, res: ServerResponse, lan: boolean): boolean => {
    let url: URL | undefined
    try {
      // A fixed base: the Host header is the client's, and a malformed one must not throw here.
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {}
    if (base !== undefined) {
      if (!url || (url.pathname !== base && !url.pathname.startsWith(`${base}/`))) return false
      url.pathname = url.pathname.slice(base.length) || '/'
    }
    withBase(base, () => respond(req, res, lan, url))
    return true
  }
  function respond(req: IncomingMessage, res: ServerResponse, lan: boolean, url: URL | undefined) {
    // RFC 9112 §3.2: more than one Host field is a 400. Node keeps only the first, so count the
    // raw headers, and refuse a comma-joined value, which is several merged into one.
    const hosts = req.rawHeaders.filter((h, i) => i % 2 === 0 && h.toLowerCase() === 'host')
    if (hosts.length > 1 || req.headers.host?.includes(',')) {
      res.writeHead(400, { 'content-type': 'text/plain' })
      return res.end('more than one Host header')
    }
    if (!req.headers.host) {
      res.writeHead(400, { 'content-type': 'text/plain' })
      return res.end('no Host header')
    }
    // Mounted with a token, the host's server decides which hosts it answers. Without one, the
    // check stays: it is what stops a DNS-rebinding page from reaching the routes.
    if (!lan && (base === undefined || !opened) && !hostAllowed(req.headers.host)) {
      res.writeHead(403, { 'content-type': 'text/plain' })
      return res.end('forbidden host')
    }
    const send = (
      code: number,
      body: string,
      type = 'text/html; charset=utf-8',
      headers: Record<string, string> = {},
    ) => {
      res.writeHead(code, {
        'content-type': type,
        'cache-control': 'no-store',
        'parley-folder': folderId,
        ...headers,
      })
      res.end(body)
    }
    if (!url) return send(400, 'malformed request', 'text/plain')
    const [, area, id] = url.pathname.split('/')
    try {
      if (!tokenOk(req, res, url, lan)) return
      // A page left open from another folder's server on this port: its answers are not for this one.
      const from = req.headers['parley-folder']
      if (from !== undefined && from !== folderId)
        return send(412, 'this server serves another folder than the page is from', 'text/plain')
      if (url.pathname === '/lan') return lanRoute(req, url, lan, send)
      if (url.pathname === '/me') return meRoute(req, lan, send)
      if (url.pathname === '/')
        return send(
          200,
          indexPage(dir, ...indexArgs(), url.searchParams.get('show') ?? undefined, stale()),
          undefined,
          { 'content-security-policy': INDEX_CSP },
        )
      if (url.pathname === '/server' || url.pathname === '/server.json') {
        const load = meter.read({ documents: docCount(), pages: clients.size, saves })
        return url.pathname === '/server'
          ? send(200, serverPage(load), undefined, { 'content-security-policy': SERVER_CSP })
          : send(200, JSON.stringify(load), 'application/json')
      }
      // Who this is, for `status`, `open` and `stop` to tell a parley server from a reused pid.
      if (url.pathname === '/whoami')
        return send(
          200,
          JSON.stringify({ parley: 'server', pid: process.pid, dir: realDir(dir) }),
          'application/json',
        )
      if (url.pathname === '/events') {
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        })
        // retry: how soon the browser reconnects after a drop (its default is several seconds).
        res.write('retry: 2000\n: connected\n\n')
        pollListeners()
        res.write(listeningEvent(listeningOn))
        clients.add(res)
        req.on('close', () => clients.delete(res))
        return
      }
      const xAt = url.pathname.startsWith('/x/') ? 3 : url.pathname.startsWith('/d/x/') ? 5 : 0
      if (xAt && req.method === 'GET') {
        // An image or video from the x/ folder beside the documents, for figures and shots; nothing outside it. The page
        // lives at /d/<id>, so its relative `x/…` resolves to /d/x/…; a rendered page beside the folder uses x/ directly.
        // nosniff and sandbox as on /f/: an SVG here must not run script in this origin.
        res.setHeader('x-content-type-options', 'nosniff')
        const rel = decodePath(url.pathname.slice(xAt))
        if (rel === undefined) return send(400, 'malformed path', 'text/plain')
        const ext = rel.split('.').pop()?.toLowerCase() ?? ''
        const type = Object.hasOwn(IMAGE_TYPES, ext) ? IMAGE_TYPES[ext] : undefined
        const file = mediaFile(join(dir, 'x'), rel)
        if (!type || !file) return send(404, 'not found', 'text/plain')
        return sendMedia(req.headers.range, res, readFileSync(file), {
          'content-type': type,
          'cache-control': 'no-store',
          'content-security-policy': 'sandbox',
        })
      }
      if (url.pathname === '/storybook') {
        const base = (url.searchParams.get('url') ?? '').replace(/\/+$/, '')
        if (!LOCAL_STORYBOOK.test(base))
          return send(200, JSON.stringify({ ok: false, local: false }), 'application/json')
        fetch(`${base}/index.json`, { signal: AbortSignal.timeout(2000) })
          .then((r) => send(200, JSON.stringify({ ok: r.ok }), 'application/json'))
          .catch(() => send(200, JSON.stringify({ ok: false }), 'application/json'))
        return
      }
      // Mounted in a host's server, which may listen beyond this machine, the checkout's files are
      // served only when the host names the root.
      if (
        base !== undefined &&
        opts.root === undefined &&
        (area === 'f' || area === 'w' || url.pathname === '/resolve')
      )
        return send(404, 'project files are not served: pass root to createHandler', 'text/plain')
      if (url.pathname === '/resolve') {
        const names = url.searchParams.getAll('n').slice(0, 500)
        const from = url.searchParams.get('from') ?? docFrom
        return send(
          200,
          JSON.stringify(Object.fromEntries(names.map((n) => [n, files.resolve(n, from) ?? null]))),
          'application/json',
        )
      }
      if (area === 'w' && req.method === 'GET') {
        const name = decodePath(url.pathname.slice(3))
        if (name === undefined) return send(400, 'malformed path', 'text/plain')
        const rel = files.resolve(name, url.searchParams.get('from') ?? docFrom)
        if (!rel) return send(404, 'no such file in this project', 'text/plain')
        res.writeHead(302, { location: route(`/f/${encodePath(rel)}`) })
        return res.end()
      }
      if (area === 'f' && req.method === 'GET') {
        // nosniff on every /f/ response; media is also sandboxed so an SVG cannot run script in this origin.
        res.setHeader('x-content-type-options', 'nosniff')
        const rel = decodePath(url.pathname.slice(3))
        if (rel === undefined) return send(400, 'malformed path', 'text/plain')
        const file = files.file(rel)
        if (!file)
          return send(
            404,
            'not served: missing, ignored by git, binary (images and PDFs excepted) or too large',
            'text/plain',
          )
        if (file.media) {
          return sendMedia(req.headers.range, res, readFileSync(file.path), {
            'content-type': file.media,
            'cache-control': 'no-store',
            'content-security-policy': 'sandbox',
          })
        }
        const text = readFileSync(file.path, 'utf8')
        const view = url.searchParams.get('view') ?? undefined
        // ?part=body is the parley page's viewer asking for the body alone.
        return send(
          200,
          url.searchParams.get('part') === 'body'
            ? fileBody(rel, text, view)
            : filePage(rel, text, view),
          undefined,
          {
            'content-security-policy':
              url.searchParams.get('part') === 'body' ? NO_SCRIPT_CSP : fileCsp(),
          },
        )
      }
      if (!id || !DOC_ID.test(id)) return send(404, 'not found', 'text/plain')
      if (area === 'd' && req.method === 'GET') {
        if (!isMd(id) && !existsSync(join(dir, `${id}.json`))) {
          // A document is served by its file name; the URL by its `id` points there (the first
          // by file name when several match).
          const named = docIds().find((d) => {
            try {
              return readDoc(d).id === id
            } catch {
              return false
            }
          })
          if (!named) return send(404, 'not found', 'text/plain')
          res.writeHead(302, {
            location: route(`/d/${named}${url.search}`),
            'cache-control': 'no-store',
          })
          return void res.end()
        }
        if (!hasDoc(id))
          return send(
            404,
            isMd(id) ? 'not found' : `${id}.json is not a parley document`,
            'text/plain',
          )
        // ?download=html|md: the document as a file, built before the sibling links are read. The
        // static copy is `render`'s page with the answers as they are now, and no server details
        // or links. The id matches DOC_ID, so it is safe in the file name without quoting.
        const download = url.searchParams.get('download')
        if (download !== null) {
          if (download !== 'html' && download !== 'md')
            return send(400, 'download is html or md', 'text/plain')
          const md = download === 'md'
          let answers: unknown
          try {
            answers = JSON.parse(syncLog(id).text)
          } catch {}
          const doc = overlayChecks(
            { ...readDoc(id), id },
            (answers as Answers | undefined)?.checks,
          )
          return send(
            200,
            md
              ? renderMarkdown(doc, { source: isMd(id) ? mdName! : `${id}.json`, answers })
              : renderDoc(doc, [], { fileAt, answers }),
            md ? 'text/markdown; charset=utf-8' : undefined,
            {
              'content-disposition': `attachment; filename="${id}.${download}"`,
              'x-content-type-options': 'nosniff',
              ...(md ? {} : { 'content-security-policy': pageCsp(opts.storybook) }),
            },
          )
        }
        // Another document that cannot be read is still linked, by its id; it must not break this page.
        const title = (d: string) => {
          try {
            return readDoc(d).title
          } catch {
            return `${d} (cannot be read)`
          }
        }
        const links = docIds()
          .filter((d) => d !== id)
          .map((d) => ({ href: route(`/d/${d}`), label: title(d) }))
        return send(
          200,
          // The file name is the key for the page's answers, events and URL. `check` rejects an
          // `id` that differs from it; the page uses the file name so it still works.
          // The states readers set on the page show over the document (lib/checks.ts).
          renderDoc(
            overlayChecks({ ...readDoc(id), id }, storedChecks(id)),
            [{ href: route('/'), label: 'All documents' }, ...links],
            {
              storybook: opts.storybook,
              updated: statSync(isMd(id) ? mdPath! : join(dir, `${id}.json`)).mtime,
              fileAt,
              base,
              folder: folderId,
              // A LAN reviewer, or one through a host's server, sees the file's name, not the path
              // on this machine.
              server: program && {
                file:
                  isLoopback(host) && !lan && base === undefined
                    ? program.file
                    : basename(program.file),
                stale: stale(),
              },
            },
          ),
          undefined,
          { 'content-security-policy': pageCsp(opts.storybook) },
        )
      }
      if (area === 'a' && req.method === 'GET') {
        const docPath = join(dir, `${id}.json`)
        if (existsSync(docPath) && !isDoc(id))
          return send(404, `${id}.json is not a parley document`, 'text/plain')
        const { log, text } = syncLog(id)
        return send(200, text, 'application/json', {
          etag: answersEtag(text),
          ...logHeaders(log),
          ...brokenHeaders(id, text),
          'parley-listening': listeningDocs(dir).has(id) ? '1' : '0',
          'parley-old': stale() ? '1' : '0',
        })
      }
      if (area === 'log' && req.method === 'GET') {
        if (!hasDoc(id)) return send(404, 'not found', 'text/plain')
        const { log, text } = syncLog(id)
        const q = url.searchParams
        const limit = Math.min(Math.max(Number(q.get('limit')) || 1000, 1), 1000)
        const got = log.after(Number(q.get('after')), q.get('log'), limit)
        const body = { log: log.id, head: log.head }
        // A state that is not JSON (a hand-edited file) is sent as null, with parley-broken as on GET /a.
        let state: unknown = null
        if (!got)
          try {
            state = JSON.parse(text)
          } catch {}
        // The seq sent is where the body leaves the page: short of the head when more follow.
        const at = got?.more ? got.ops.at(-1)!.seq : log.head
        return send(
          200,
          JSON.stringify(got ? { ...body, ...got } : { ...body, reset: true, state }),
          'application/json',
          {
            etag: answersEtag(text),
            ...logHeaders(log),
            'parley-seq': String(at),
            ...brokenHeaders(id, text),
          },
        )
      }
      if (area === 'crop' && req.method === 'PUT') {
        // The page's snapshot of a region comment. The path is built here from two checked ids; the
        // page only sends bytes, which must be a small PNG (lib/crop.ts).
        const commentId = url.pathname.split('/')[3] ?? ''
        if (!id || !DOC_ID.test(id) || !isCommentId(commentId))
          return send(404, 'not found', 'text/plain')
        if (!/^image\/png\s*$/i.test(req.headers['content-type'] ?? ''))
          return send(415, 'a crop is sent as image/png', 'text/plain')
        const declared = Number(req.headers['content-length'] ?? 0)
        if (declared > CROP_MAX_BYTES)
          return send(413, `the crop is over ${CROP_MAX_BYTES} bytes`, 'text/plain')
        const chunks: Buffer[] = []
        let size = 0
        let over = false
        req.on('data', (c: Buffer) => {
          size += c.length
          if (size > CROP_MAX_BYTES) over = true
          else chunks.push(c)
        })
        req.on('end', () => {
          try {
            if (over) return send(413, `the crop is over ${CROP_MAX_BYTES} bytes`, 'text/plain')
            if (!hasDoc(id)) return send(404, 'not found', 'text/plain')
            const bytes = Buffer.concat(chunks)
            const problem = cropProblem(bytes)
            if (problem) return send(400, `not a crop: ${problem}`, 'text/plain')
            const rel = writeCrop(dir, id, commentId, bytes)
            send(200, JSON.stringify({ path: rel }), 'application/json')
          } catch (e) {
            if (e instanceof CropLimitError) return send(429, e.message, 'text/plain')
            send(500, String(e instanceof Error ? e.message : e), 'text/plain')
          }
        })
        return
      }
      if (area === 'a' && (req.method === 'PUT' || req.method === 'POST')) {
        // A POST is an agent change, which only the CLI sends. Requiring JSON makes a cross-site
        // form post need a preflight, which this server never grants.
        if (
          req.method === 'POST' &&
          !/^application\/json\b/.test(req.headers['content-type'] ?? '')
        )
          return send(415, 'an agent change is sent as application/json', 'text/plain')
        const version = req.headers['if-match']
        if (req.method === 'PUT' && !version)
          return send(
            428,
            'send If-Match with the ETag of the answers this save is based on (from GET /a/<id>)',
            'text/plain',
          )
        // Decode once at the end: a chunk can end inside a multibyte character.
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          try {
            const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            if (!isMd(id) && !existsSync(join(dir, `${id}.json`)))
              return send(404, 'not found', 'text/plain')
            if (!hasDoc(id))
              return send(
                404,
                isMd(id) ? 'not found' : `${id}.json is not a parley document`,
                'text/plain',
              )
            let doc: ParleyDoc
            try {
              doc = readDoc(id)
            } catch (e) {
              // Being written, or left broken: nothing is wrong with the page's save, so it is
              // asked for again. An agent change keeps the 400.
              if (req.method !== 'PUT') throw e
              return send(
                503,
                `the document ${id}.json cannot be read: ${e instanceof Error ? e.message : String(e)}`,
                'text/plain',
                { 'retry-after': '2' },
              )
            }
            const p = answersPath(id)
            let result: { status: number; text: string; changed?: boolean }
            // A change already stored under this cid is not applied again.
            const cid = req.headers['parley-cid']
            const seen = typeof cid === 'string' && syncLog(id)
            if (seen && seen.log.find(cid as string))
              return send(200, seen.text, 'application/json', {
                etag: answersEtag(seen.text),
                ...logHeaders(seen.log),
              })
            if (req.method === 'POST') {
              const problem = agentChangeProblem(parsed)
              if (problem) return send(400, `not an agent change: ${problem}`, 'text/plain')
              const change = parsed as AgentChange
              let applied = 'missing' as Applied
              const r = updateAnswersFile(
                p,
                id,
                (a) =>
                  (applied = applyAgentChange(
                    a,
                    change,
                    doc.revision ?? 1,
                    now().toISOString(),
                    owner(),
                  )) === 'changed',
                SERVER_LOCK_MS,
              )
              if (applied === 'missing' && (change.op === 'reply' || change.op === 'ack'))
                return send(404, `no comment or question with id "${change.to}"`, 'text/plain')
              if ((applied === 'taken' || applied === 'differs') && change.op === 'reply')
                return send(409, takenMessage(change.id, applied), 'text/plain')
              result = { status: 200, text: r.text, changed: applied === 'changed' }
            } else {
              const problem = answersProblem(parsed)
              if (problem) return send(400, `not an answers file: ${problem}`, 'text/plain')
              if ((parsed as Answers).doc !== id) return send(400, 'doc id mismatch', 'text/plain')
              // The lock wait blocks the event loop, so it is short (SERVER_LOCK_MS): a 503
              // sends the page to its backoff, and the CLI sends its change again while its
              // budget leaves room for an answer (agent-change.ts).
              result = withFileLock(
                p,
                () => {
                  const current = readAnswersText(p, id)
                  const stored = parseAnswers(current)
                  checkAnswersShape(stored)
                  // A save based on an older version would undo what was written since: the page
                  // gets the current answers back, re-applies its edits to them and saves again.
                  if (version !== answersEtag(current)) return { status: 409, text: current }
                  const merged = recordAnswers(
                    stored,
                    parsed as Answers,
                    allQuestions(doc),
                    doc.revision ?? 1,
                    now(),
                  )
                  const checks = recordChecks(stored, parsed as Answers, doc, now())
                  if (checks) merged.checks = checks
                  else delete merged.checks
                  stampWho(
                    stored,
                    merged,
                    lan ? guestWho(req.headers['parley-who']) : pick(owner()),
                  )
                  const text = answersJson(merged)
                  writeAnswersFile(p, text)
                  // A deleted comment takes its crop with it; a crop no comment names is swept once it is old.
                  const kept = new Set(merged.comments.map((c) => c.id))
                  for (const c of stored.comments ?? [])
                    if (c.crop && !kept.has(c.id)) removeCrop(dir, id, c.id)
                  sweepCrops(dir, id, kept)
                  return { status: 200, text }
                },
                SERVER_LOCK_MS,
              )
            }
            const { log } = syncLog(
              id,
              result.status === 200 && typeof cid === 'string' ? cid : undefined,
              result.text,
            )
            send(result.status, result.text, 'application/json', {
              etag: answersEtag(result.text),
              ...logHeaders(log),
              ...(result.changed === undefined ? {} : { [CHANGED_HEADER]: String(result.changed) }),
            })
            if (result.status !== 200) return
            if (result.changed !== false) saves++
            // Announce the write now rather than when the watcher gets to it; the watcher's own
            // report of it then matches the recorded hash and is dropped.
            const file = `${id}.answers.json`
            if (hashes.get(file) !== hash(result.text)) {
              hashes.set(file, hash(result.text))
              broadcast(file)
            }
          } catch (e) {
            send(
              e instanceof LockTimeoutError ? 503 : e instanceof BrokenAnswersError ? 500 : 400,
              e instanceof LockTimeoutError
                ? e.blocker
                : String(e instanceof Error ? e.message : e),
              'text/plain',
              e instanceof BrokenAnswersError ? { 'parley-file': answersName(id) } : {},
            )
          }
        })
        return
      }
      send(404, 'not found', 'text/plain')
    } catch (e) {
      const message = String(e instanceof Error ? e.message : e)
      // A document that cannot be rendered (often one still being written) gets a page that
      // reloads once the document changes, rather than a dead end.
      if (area === 'd' && id && DOC_ID.test(id) && req.method === 'GET') {
        const nonce = randomBytes(16).toString('base64')
        return send(500, brokenDocPage(id, message, nonce, base), undefined, {
          'content-security-policy': `script-src 'nonce-${nonce}'; ${LOCKED}`,
        })
      }
      send(500, message, 'text/plain')
    }
  }
  /** Stops what the routes keep running: the watcher, the timers, the logs and the event streams. */
  function closeRoutes() {
    watcher.close()
    clearInterval(listenerPoll)
    meter.close()
    stopLan()
    for (const l of logs.values()) l.flush()
    for (const t of pending.values()) clearTimeout(t)
    for (const c of clients) c.end()
  }
  if (base !== undefined)
    return {
      handle: (req, res) => handle(req, res, false),
      base,
      dir,
      root,
      get listed() {
        return opts.root !== undefined && files.listed
      },
      token,
      close: () => Promise.resolve(closeRoutes()),
    }
  const server = createServer((req, res) => handle(req, res, false))

  server.on('connection', (s: Socket) => {
    sockets.add(s)
    s.once('close', () => sockets.delete(s))
  })

  /** The links a person on the network opens for document `doc`: one per IPv4 address. */
  function lanLinks(doc: string): string[] {
    const port = ANY_HOST ? info?.port : lanPort
    const t = ANY_HOST ? token : lanToken
    if (!port || !t) return []
    return Object.values(networkInterfaces())
      .flat()
      .filter((a) => a && a.family === 'IPv4' && !a.internal)
      .map((a) => servedLink(a!.address, port, t, `d/${doc}`))
  }
  function startLan(): Promise<void> {
    if (lanServer) return Promise.resolve()
    const s = createServer((req, res) => handle(req, res, true))
    s.on('connection', (c: Socket) => {
      lanSockets.add(c)
      c.once('close', () => lanSockets.delete(c))
    })
    return new Promise((done, fail) => {
      s.once('error', fail)
      s.listen(0, '0.0.0.0', () => {
        const addr = s.address()
        lanPort = typeof addr === 'object' && addr ? addr.port : 0
        lanToken = randomBytes(18).toString('base64url')
        lanServer = s
        done()
      })
    })
  }
  function stopLan() {
    lanServer?.close()
    lanServer?.closeAllConnections()
    for (const c of lanSockets) c.destroy()
    lanServer = undefined
    lanToken = undefined
  }
  /**
   * GET /lan?doc=<id> says whether the page is shared on the network and with which links; POST
   * turns sharing on and DELETE turns it off. Only a page on this machine may ask, through the
   * local listener: POST needs a JSON body type and DELETE is not a simple method, so a page from
   * another site cannot send either without a preflight this server never grants.
   */
  function lanRoute(
    req: IncomingMessage,
    url: URL,
    lan: boolean,
    send: (code: number, body: string, type?: string) => void,
  ) {
    const from = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
    if (lan || !isLoopback(from)) return send(403, 'forbidden', 'text/plain')
    const doc = url.searchParams.get('doc') ?? ''
    if (!DOC_ID.test(doc)) return send(400, 'no document', 'text/plain')
    const answer = () =>
      send(
        200,
        JSON.stringify({ on: ANY_HOST || !!lanServer, fixed: ANY_HOST, links: lanLinks(doc) }),
        'application/json',
      )
    if (req.method === 'GET') return answer()
    if (ANY_HOST) return send(409, 'this server was started on the network', 'text/plain')
    if (base !== undefined)
      return send(409, 'a server mounted in another does not share on the network', 'text/plain')
    if (req.method === 'DELETE') return (stopLan(), answer())
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
      return send(405, 'POST or DELETE', 'text/plain')
    startLan().then(answer, (e: unknown) =>
      send(500, String(e instanceof Error ? e.message : e), 'text/plain'),
    )
  }
  /**
   * GET /me says who the page writes as: the owner on the local listener; on the network link
   * `me` is null and the page names its guest itself. PUT {name} renames the owner, only from the
   * local listener and only as JSON, so another site's page cannot send it without a preflight.
   */
  function meRoute(
    req: IncomingMessage,
    lan: boolean,
    send: (code: number, body: string, type?: string) => void,
  ) {
    const answer = (who: { id: string; name: string }) =>
      send(
        200,
        JSON.stringify({ me: lan ? null : pick(who), owner: pick(who) }),
        'application/json',
      )
    if (req.method === 'GET') return answer(owner())
    const from = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
    if (lan || !isLoopback(from)) return send(403, 'forbidden', 'text/plain')
    if (req.method !== 'PUT' || !req.headers['content-type']?.startsWith('application/json'))
      return send(405, 'GET or PUT', 'text/plain')
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { name?: unknown }
        answer(renameIdentity(dir, typeof body.name === 'string' ? body.name : ''))
      } catch (e) {
        send(400, String(e instanceof Error ? e.message : e), 'text/plain')
      }
    })
  }
  let info: ServerInfo | undefined
  const ready = new Promise<number>((done, fail) => {
    server.once('error', fail)
    server.listen(opts.port ?? DEFAULT_PORT, host, () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : (opts.port ?? DEFAULT_PORT)
      // So the CLI sends its changes here rather than writing the file beside this server.
      const at = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host
      try {
        writeServerInfo(
          dir,
          (info = { pid: process.pid, port, host: at, token, file: mdName, build: BUILD_ID }),
        )
      } catch {
        info = undefined // a state directory it cannot write; the CLI then takes the lock
      }
      done(port)
    })
  })
  return {
    server,
    dir,
    root,
    get listed() {
      return files.listed
    },
    token,
    get lan() {
      return lanServer && lanToken ? { port: lanPort, token: lanToken } : undefined
    },
    ready,
    close: () =>
      new Promise<void>((done) => {
        if (info) removeServerInfo(dir, info)
        closeRoutes()
        server.close(() => done())
        // An open page's keep-alive connection would otherwise hold close() open.
        server.closeAllConnections()
        for (const s of sockets) s.destroy()
      }),
  }
}

/**
 * Media with byte ranges, which Safari needs to play video and any browser needs to seek. One
 * `bytes=` range gets 206, a range starting past the end 416, and anything else (no range, several,
 * malformed) the whole file.
 */
function sendMedia(
  range: string | undefined,
  res: ServerResponse,
  body: Buffer,
  headers: Record<string, string>,
): void {
  const size = body.length
  const head = { ...headers, 'accept-ranges': 'bytes' }
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
  const [, from = '', to = ''] = m ?? []
  if (!m || (from === '' && to === '') || (from !== '' && to !== '' && +to < +from)) {
    res.writeHead(200, { ...head, 'content-length': String(size) })
    return void res.end(body)
  }
  // `bytes=-n` is the last n bytes; `-0` asks for none, so it cannot be met.
  const start = from === '' ? (+to === 0 ? size : Math.max(0, size - +to)) : +from
  const end = from === '' || to === '' ? size - 1 : Math.min(+to, size - 1)
  if (start >= size) {
    res.writeHead(416, { ...head, 'content-range': `bytes */${size}` })
    return void res.end()
  }
  res.writeHead(206, {
    ...head,
    'content-range': `bytes ${start}-${end}/${size}`,
    'content-length': String(end - start + 1),
  })
  res.end(body.subarray(start, end + 1))
}

/** `rel` inside `folder` when it is a file there, through any symlink; undefined otherwise. */
function mediaFile(folder: string, rel: string): string | undefined {
  if (rel.split('/').includes('..')) return undefined
  try {
    const real = realpathSync(resolve(folder, rel))
    if (!real.startsWith(realpathSync(folder) + sep) || !statSync(real).isFile()) return undefined
    return real
  } catch {
    return undefined
  }
}

/** Every `<script>` element, its attributes and its body; `scriptHashes` skips one with a `src` or a type that is not run. */
const INLINE_SCRIPT = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi
const policies = new Map<string, string>()
const LOCKED = "object-src 'none'; base-uri 'none'"
/** For a page that runs no script: a file body fetched for the page's viewer. */
const NO_SCRIPT_CSP = `script-src 'none'; ${LOCKED}`
/** A CSP source for an inline script, by its hash. */
const sha256 = (script: string) =>
  `'sha256-${createHash('sha256').update(script).digest('base64')}'`
/** The index runs one script, which applies the theme picked in Settings. */
const INDEX_CSP = `script-src ${sha256(INDEX_SCRIPT)}; ${LOCKED}`
/** The server page runs the index's script and its own, which fetches the numbers again. */
const SERVER_CSP = `script-src ${sha256(INDEX_SCRIPT)} ${sha256(SERVER_SCRIPT)}; ${LOCKED}`

/** The sha256 sources for the inline scripts in trusted `html` (a probe render, never a served document). */
function scriptHashes(html: string): string[] {
  const hashes = new Set<string>()
  for (const [, attrs = '', body = ''] of html.matchAll(INLINE_SCRIPT)) {
    if (/\ssrc=/i.test(attrs)) continue
    const type = /\stype=["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase()
    if (type && type !== 'module' && !type.includes('javascript')) continue
    hashes.add(`'sha256-${createHash('sha256').update(body).digest('base64')}'`)
  }
  return [...hashes]
}

/**
 * The CSP for a `/f/` file page: its own script, by hash, from probe renders of a rendered
 * markdown file and of numbered source (the script differs between the two).
 */
export function fileCsp(): string {
  let policy = policies.get('/f/')
  if (policy) return policy
  const hashes = [filePage('probe.md', ''), filePage('probe.txt', '')].flatMap(scriptHashes)
  policy = `script-src ${[...new Set(hashes)].join(' ')}; ${LOCKED}`
  policies.set('/f/', policy)
  return policy
}

/**
 * The CSP for a rendered page. Only the inline scripts the page shell itself writes may run: their
 * sha256 hashes come from rendering an empty document, so a script injected by a document or a
 * answers file has no matching hash and is blocked, as is an inline event handler or a `javascript:` URL.
 * pdf.js may load from the one CDN URL the viewer uses (`PDFJS_LIB`), its worker from a blob.
 * `'wasm-unsafe-eval'` lets the worker compile its JPEG 2000 decoder; JavaScript eval stays blocked.
 * Styles, images, frames (Storybook) and fetches are not restricted.
 */
export function pageCsp(storybook?: string): string {
  const key = `/d/ ${storybook ?? ''}`
  let policy = policies.get(key)
  if (policy) return policy
  const probe = renderDoc({ id: 'probe', title: 'probe', created: '', blocks: [] }, [], {
    storybook,
  })
  policy = [
    `script-src ${scriptHashes(probe).join(' ')} 'wasm-unsafe-eval' ${PDFJS_LIB}`,
    'worker-src blob:',
    LOCKED,
  ].join('; ')
  policies.set(key, policy)
  return policy
}

/** Compare two strings without leaking, through timing, how much of a guess was right. */
function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * The page for a document that failed to render. It reloads on the next `doc` event for the
 * document, and checks every 3s in case that event was missed. Like the document page, it holds
 * no event stream and does not check while hidden.
 */
function brokenDocPage(id: string, message: string, nonce: string, base = ''): string {
  const esc = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  return `<!doctype html><meta charset="utf-8"><title>${esc(id)}: not readable</title>
<body style="font: 15px/1.5 system-ui, sans-serif; margin: 2rem; color-scheme: light dark">
<h1 style="font-size: 1.2rem">${esc(id)} cannot be shown yet</h1>
<p>${esc(message)}</p><p>This page reloads once the document is readable.</p>
<script nonce="${nonce}">
  const id = ${JSON.stringify(id)};
  const events = ${JSON.stringify(`${base}/events`)};
  let es = null;
  const open = () => { if (es || document.hidden) return; try { es = new EventSource(events); es.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.id === id && m.kind === 'doc') location.reload(); } catch {} }; } catch {} };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) return open(); if (es) es.close(); es = null; });
  open();
  setInterval(async () => { if (document.hidden) return; try { if ((await fetch(location.href, { cache: 'no-store' })).ok) location.reload(); } catch {} }, 3000);
</script>`
}

/** An identity as the page and the answers file carry it: the id and the name, not its file. */
const pick = ({ id, name }: { id: string; name: string }) => ({ id, name })

function hash(data: string | Buffer): string {
  return createHash('sha1').update(data).digest('hex')
}

/** `decodeURIComponent` that gives undefined on a malformed escape, which the caller answers with 400. */
function decodePath(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw)
  } catch {
    return undefined
  }
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

/** Another markdown file in `folder` with the same document id as `name`, which would share its answers. */
function twinOf(folder: string, name: string, id: string): string | undefined {
  const twin = readdirSync(folder).find((f) => f !== name && /\.md$/i.test(f) && mdDocId(f) === id)
  return twin && `${twin} beside ${name} has the same document id (${id}); rename one`
}

/** The link to give the reviewer: an IPv6 host in brackets, and the token when one is needed. */
export function servedLink(host: string, port: number, token?: string, path = ''): string {
  const name =
    host === '0.0.0.0' || host === '::'
      ? '<this machine>'
      : host.includes(':') && !host.startsWith('[')
        ? `[${host}]`
        : host
  return `http://${name}:${port}/${path}${token ? `?t=${token}` : ''}`
}

/** Prints where the server listens and how to listen for sends; runs until the server closes. */
export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'serve', parsed.message)
  const { values, positionals } = parsed
  const port = Number(values.port)
  if (values.port.trim() === '' || !Number.isInteger(port) || port < 0 || port > 65535)
    return usageError(ctx, argv, 'serve', `--port must be a port number, not "${values.port}"`)
  // A bad value would replace each document's own storybook and then be dropped by the page.
  if (values.storybook !== undefined && !isHttpUrl(values.storybook))
    return usageError(
      ctx,
      argv,
      'serve',
      `--storybook must be an http(s) URL, not "${values.storybook}"`,
    )
  const json = values.json === true
  const given = resolve(ctx.cwd, positionals[0] ?? 'docs/parley')
  // Document mode: a markdown file is served as a page from its folder.
  const file = /\.md$/i.test(given) ? given : undefined
  const folder = file ? dirname(file) : given
  noteConfig(startOf(positionals, ctx.cwd), ctx.env, ctx.io.stderr, ctx.cwd)
  if (file) {
    const id = mdDocId(basename(file))
    const problem = !existsSync(file)
      ? `no file ${positionals[0]}`
      : !id
        ? `${basename(file)} has no letters or digits to name its document by`
        : existsSync(join(folder, `${id}.json`))
          ? `${id}.json beside ${basename(file)} has the same document id`
          : twinOf(folder, basename(file), id)
    if (problem) return usageError(ctx, argv, 'serve', problem)
  }
  // Two `serve` commands started together would both find no server and both start, so the start
  // is taken under a lock (the second waits, then finds the first's record).
  let release = claimStart(folder)
  for (let i = 0; !release && i < 50; i++) {
    await new Promise((done) => setTimeout(done, 100))
    release = claimStart(folder)
  }
  if (!release)
    return usageError(ctx, argv, 'serve', 'another parley serve is starting for this folder')
  const unlock = release
  // A second server on a folder would replace the first one's record and leave it unstoppable, so
  // a server already running for it is reused: the link is printed and nothing starts. A server of
  // another build, or one without the markdown file, cannot stand in for this one: that stays an
  // error with the way to replace it.
  const prior = runningServer(folder)
  if (prior && (await checkServer({ ...prior, dir: realDir(folder) })) === 'yes') {
    unlock()
    const link = servedLink(
      prior.host,
      prior.port,
      prior.token,
      file ? `d/${mdDocId(basename(file))}` : '',
    )
    const why =
      prior.build !== BUILD_ID
        ? 'runs another build of parley'
        : file && prior.file !== basename(file)
          ? `runs without ${basename(file)}`
          : undefined
    if (why)
      return fail(
        ctx,
        json,
        'serve',
        {
          code: 'already-running',
          message: `a parley server already runs for ${folder} and ${why}: ${link} (pid ${prior.pid})`,
        },
        [{ run: `parley stop${folderArg(folder, ctx.cwd)}`, why: 'stop it first' }],
      )
    // What this command asked for and the running server does not follow.
    const warnings = ['--port', '--host', '--root', '--storybook']
      .filter((f) => argv.some((a) => a === f || a.startsWith(`${f}=`)))
      .map((f) => `${f} is ignored: the server already running keeps its own; stop it to change it`)
    if (json)
      printJson(ctx, {
        command: 'serve',
        reused: true,
        url: link,
        dir: folder,
        pid: prior.pid,
        warnings,
        next: [],
      })
    else {
      ctx.io.stdout(`parley: ${link}  (${folder}; already running, pid ${prior.pid})\n`)
      for (const w of warnings) ctx.io.stderr(`parley: ${w}\n`)
    }
    return EXIT.ok
  }
  const s = startServer({
    dir: folder,
    port,
    host: values.host,
    root: values.root === undefined ? undefined : resolve(ctx.cwd, values.root),
    storybook: values.storybook,
    file,
  })
  const warnings: string[] = []
  if (!s.listed)
    warnings.push(`${s.root} is not a git checkout, so no project files are served (pass --root)`)
  if (!json) for (const w of warnings) ctx.io.stderr(`parley: ${w}\n`)
  let bound: number
  try {
    bound = await s.ready
    unlock()
  } catch (err) {
    unlock()
    // The watcher and poll timers would keep the process alive after a failed listen.
    await s.close()
    const code = (err as NodeJS.ErrnoException).code
    return fail(
      ctx,
      json,
      'serve',
      code === 'EADDRINUSE'
        ? {
            code: 'port-in-use',
            message: `${values.host}:${port} is already in use (try --port)`,
          }
        : {
            code: 'cannot-listen',
            message: `cannot listen on ${values.host}:${port}: ${(err as Error).message}`,
          },
    )
  }
  announce(ctx, json, values.host, bound, s, warnings, file && mdDocId(basename(file)))
  // Close on Ctrl-C, a kill or a closed terminal, so the server's record does not outlive it.
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
    ['SIGHUP', 129],
  ] as const)
    process.once(signal, () => void s.close().finally(() => process.exit(code)))
  await new Promise<void>((done) => s.server.once('close', () => done()))
  return EXIT.ok
}

const NESTED_DEPTH = 4

/** A JSON file larger than this is not read to check it; no parley document is this big. */
const MAX_DOC_BYTES = 16 * 1024 * 1024
const BLOCKS_KEY = /"blocks"\s*:/

/**
 * Whether the file at `path` is a parley document: a plain object with a `blocks` array. Other
 * JSON (package.json, tsconfig.json) is not. A file without a `"blocks"` key is rejected before
 * it is parsed. A file that does not parse yet still counts when it has a `"blocks"` key: a
 * document being written is listed and reloads when done. That is a guess: a JSONC file with a
 * `"blocks"` key would be listed as unreadable.
 */
export function isDocPath(path: string): boolean {
  let text: string
  try {
    if (statSync(path).size > MAX_DOC_BYTES) return false
    text = readFileSync(path, 'utf8')
  } catch {
    return false
  }
  if (!text.trimStart().startsWith('{') || !BLOCKS_KEY.test(text)) return false
  try {
    const v: unknown = JSON.parse(text)
    return Array.isArray((v as { blocks?: unknown }).blocks)
  } catch {
    return true
  }
}

/** Whether the file at `path` can be read and holds JSON. */
function isJson(path: string): boolean {
  try {
    JSON.parse(readFileSync(path, 'utf8'))
    return true
  } catch {
    return false
  }
}

/**
 * Documents in subfolders, for an empty index (`serve` lists one folder). An unreadable folder is
 * skipped; `atLeast` is set when a folder at the depth cap has
 * subfolders left unread. `names` are the three folders with most documents, relative to `dir`.
 */
export function nestedDocs(dir: string): Nested {
  const out: Nested = { count: 0, atLeast: false, names: [] }
  const found: [string, number][] = []
  const walk = (from: string, rel: string, depth: number): void => {
    let entries
    try {
      entries = readdirSync(from, { withFileTypes: true })
    } catch {
      return
    }
    if (rel) {
      const n = entries.filter((e) => isDocFile(e.name) && isDocPath(join(from, e.name))).length
      out.count += n
      if (n) found.push([rel, n])
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || !e.isDirectory()) continue
      if (depth >= NESTED_DEPTH) out.atLeast = true
      else walk(join(from, e.name), rel ? `${rel}/${e.name}` : e.name, depth + 1)
    }
  }
  walk(dir, '', 0)
  out.names = found
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, 3)
    .map(([name]) => name)
  return out
}

function announce(
  ctx: CliContext,
  json: boolean,
  host: string,
  port: number,
  s: Server,
  warnings: string[],
  md?: string,
): void {
  // Document mode links to the file's page, and its listener comes first.
  const url = servedLink(host, port, s.token, md ? `d/${md}` : '')
  const ids = md
    ? [md]
    : existsSync(s.dir)
      ? readdirSync(s.dir)
          .filter((f) => isDocFile(f) && isDocPath(join(s.dir, f)))
          .map((f) => f.slice(0, -5))
          .sort()
      : []
  const nested = ids.length ? undefined : nestedDocs(s.dir)
  const nestedNote = nested?.count
    ? `no documents in ${s.dir}; ${nestedMessage(s.dir, nested, ctx.cwd)}`
    : undefined
  // The server only stores what the reviewer sends; nothing reaches the agent unless it listens.
  const next: Hint[] = ids.length
    ? [
        {
          run: `parley answers ${ids[0]}${folderArg(s.dir, ctx.cwd)} --wait`,
          why: 'listen in the background before giving the link',
        },
      ]
    : [{ run: 'parley blocks', why: 'what a document can hold' }]
  if (json) {
    printJson(ctx, {
      command: 'serve',
      url,
      dir: s.dir,
      root: s.root,
      documents: ids,
      warnings: [...warnings, ...(nestedNote ? [nestedNote] : [])],
      next,
    })
    return
  }
  ctx.io.stdout(`parley: ${url}  (${s.dir}; files from ${s.root})\n`)
  if (nestedNote) ctx.io.stdout(`parley: ${nestedNote}\n`)
  printHints(ctx, next)
}
