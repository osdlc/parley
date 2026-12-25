/**
 * The change log of one document: an append-only list of ops that lets a page fetch only what
 * changed since its cursor. An op is `{seq, cid, v, lane, at, op}`, with `op` in plaintext because
 * the log is local.
 *
 *   seq   1, 2, 3, ... with no gaps, kept across restarts
 *   cid   the client's op id; an op sent again with a stored cid appends nothing
 *   lane  `doc` for the document file, `ans` for its answers
 *
 * The answers file stays the truth. The log is derived from it: the server appends an op when a
 * file's content changed, and `op.h` is the content hash as of that op. After a restart the server
 * compares each file with the last `h` it logged and appends one op for what changed while it was
 * down. The log is JSONL in the user's state directory, never the docs folder, which can be
 * committed. Line one is the header `{log, base, h}`: the log's random id, the seq before the first
 * op in the file, and the last hash per lane when the file was written. Every other line is an op.
 *
 * Retention: the last KEEP ops, and at most MAX_BYTES of them. The file is rewritten, after the
 * request that filled it, when it holds twice KEEP or goes over the byte cap. A client whose cursor
 * is ahead of the head, older than `base`, from another log id, or before an op too big to keep
 * (stored as `{h, reset}`) gets `undefined` from `after`: a reset, answered with the current state.
 *
 * Writes are not swallowed. A failed write, or a file deleted under the server, marks the log
 * broken and says so once on stderr. The next write that works rewrites the whole file under a new
 * log id, so a seq is never reused under one id and every open page resets. A torn last line is cut
 * when the log is opened, also under a new id.
 */
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { atomicWrite } from '@osdlc/etag-write'

export type Lane = 'doc' | 'ans'
export interface LogOp {
  seq: number
  cid: string
  v: 1
  lane: Lane
  at: string
  /** `h` is the hash of the file's content after this op; the rest is the lane's change. */
  op: { h: string; reset?: true } & Record<string, unknown>
}
type Hashes = Partial<Record<Lane, string>>
interface Header {
  log: string
  base: number
  h: Hashes
}

/** Ops kept per document. */
export const KEEP = 500
/** Bytes of ops kept per document (a host may cap a document at 1 MB to 10 MB). */
export const MAX_BYTES = 2 * 1024 * 1024
/** An op over this is stored as a reset marker: a client behind it resyncs from the state. */
export const MAX_OP_BYTES = 256 * 1024

const newId = () => randomBytes(9).toString('base64url')
const size = (o: LogOp) => JSON.stringify(o).length

export class EventLog {
  private broken: boolean
  private rewrite: NodeJS.Immediate | undefined
  private bytes: number

  private constructor(
    private readonly file: string,
    private readonly keep: number,
    private readonly maxBytes: number,
    private header: Header,
    private ops: LogOp[],
    torn: boolean,
  ) {
    this.bytes = ops.reduce((n, o) => n + size(o), 0)
    this.broken = torn
  }

  /** Open the log at `file`, created if missing. */
  static open(file: string, keep = KEEP, maxBytes = MAX_BYTES): EventLog {
    let text = ''
    try {
      text = readFileSync(file, 'utf8')
    } catch {}
    let header: Header | undefined
    const ops: LogOp[] = []
    let torn = text !== '' && !text.endsWith('\n')
    for (const line of text.split('\n')) {
      if (!line) continue
      try {
        const v = JSON.parse(line) as Header & LogOp
        if (!header) header = v
        else if (v.seq === (ops.at(-1)?.seq ?? header.base) + 1) ops.push(v)
        else torn = true
        if (header !== v) header.h[v.lane] = v.op.h
      } catch {
        torn = true // a torn line; what follows it cannot be trusted
        break
      }
    }
    const log = new EventLog(
      file,
      keep,
      maxBytes,
      header ?? { log: newId(), base: 0, h: {} },
      ops,
      torn && !!header,
    )
    if (!header || torn) log.writeAll()
    return log
  }

  /** The log's id: a cursor from another log is a reset. */
  get id(): string {
    return this.header.log
  }
  get head(): number {
    return this.ops.at(-1)?.seq ?? this.header.base
  }
  /** The content hash after the last op on `lane`. */
  last(lane: Lane): string | undefined {
    return this.header.h[lane]
  }
  find(cid: string): LogOp | undefined {
    return this.ops.find((o) => o.cid === cid)
  }

  /** Append an op. A `cid` already stored returns that op and appends nothing. */
  append(lane: Lane, op: LogOp['op'], cid?: string): LogOp {
    const seen = cid && this.find(cid)
    if (seen) return seen
    const o: LogOp = {
      seq: this.head + 1,
      cid: cid ?? randomBytes(12).toString('base64url'),
      v: 1,
      lane,
      at: new Date().toISOString(),
      op,
    }
    if (size(o) > MAX_OP_BYTES) o.op = { h: op.h, reset: true }
    this.ops.push(o)
    this.bytes += size(o)
    this.header.h[lane] = op.h
    // Over twice the count: back to KEEP. Over the byte cap: down to the newest ops that fit.
    const over = this.ops.length > 2 * this.keep ? this.ops.length - this.keep : 0
    for (let n = 0; this.ops.length > 1 && (n < over || this.bytes > this.maxBytes); n++) {
      const d = this.ops.shift()!
      this.bytes -= size(d)
      this.header.base = d.seq
      this.later()
    }
    if (!this.rewrite) this.persist(o)
    return o
  }

  /**
   * The ops after `cursor` (at most `limit`) and whether more follow, or undefined when the client
   * must resync from the current state.
   */
  after(
    cursor: number,
    log?: string | null,
    limit = 1000,
  ): { ops: LogOp[]; more: boolean } | undefined {
    if ((log && log !== this.id) || !(cursor >= this.header.base) || cursor > this.head)
      return undefined
    const ops = this.ops.filter((o) => o.seq > cursor)
    if (ops.some((o) => o.op.reset)) return undefined
    return { ops: ops.slice(0, limit), more: ops.length > limit }
  }

  /** Write a pending rewrite now. */
  flush(): void {
    if (!this.rewrite) return
    clearImmediate(this.rewrite)
    this.rewrite = undefined
    this.writeAll()
  }

  /** Rewrite the file after the current request, so a big file never holds one up. */
  private later(): void {
    this.rewrite ??= setImmediate(() => {
      this.rewrite = undefined
      this.writeAll()
    })
  }

  /** Append one op's line; a missing file or an earlier failure rewrites the whole file instead. */
  private persist(o: LogOp): void {
    if (!this.broken && existsSync(this.file)) {
      try {
        appendFileSync(this.file, JSON.stringify(o) + '\n', { mode: 0o600 })
        return
      } catch (e) {
        this.fail(e)
        return
      }
    }
    this.broken = true
    this.writeAll()
  }

  private writeAll(): void {
    const id = this.header.log
    if (this.broken) this.header.log = newId()
    try {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
      atomicWrite(
        this.file,
        [this.header, ...this.ops].map((x) => JSON.stringify(x)).join('\n') + '\n',
        { mode: 0o600 },
      )
      this.broken = false
    } catch (e) {
      this.header.log = id
      this.fail(e)
    }
  }

  private fail(e: unknown): void {
    if (!this.broken)
      process.stderr.write(`parley: cannot write the change log ${this.file}: ${String(e)}\n`)
    this.broken = true
  }
}
