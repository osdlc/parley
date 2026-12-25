/**
 * parley set, add, remove, move and apply — edit a document by item id. Each command is one or
 * more `DocOp`s (lib/items.ts), applied by lib/edit.ts, checked once and written once.
 *
 *   parley set <doc> <item> <path>=<text> | <path>:=<json> ...
 *   parley add <doc> --in <item> [--list <field>] [--after <item> | --before <item>] <path>=<v> ... | --from <file|->
 *   parley remove <doc> <item> [--force]
 *   parley move <doc> <item> --after <item> | --before <item> | --in <item>
 *   parley apply <doc> <ops.json | -> [--force]
 *
 * The result must pass `check`, media and sources on disk included, or nothing is written. A field
 * `check` does not know is refused unless `--force`. Edit commands take a lock on the document
 * (`<doc>.json.lock`, the answers file's lock), read it, apply, check and write it under the lock,
 * so two at once run one after the other and neither edit is lost. The write is a temp file and a
 * rename, so a running `parley serve` sees the old document or the new one. A hand edit made while
 * a command runs is caught when it lands before the compare at the write; nothing is written then.
 * `remove` refuses an item, or one inside it, that has comments or answers, and `add` refuses an id
 * the answers file still holds, unless `--force`; an answers file that does not read refuses both.
 */
import { readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'
import { etag, WriteConflictError } from '@osdlc/etag-write'

import { noteConfig, startFrom } from '../lib/extensions.ts'
import { parseAnswers, readAnswersText, runningServer } from '../lib/answers-file.ts'
import { LockTimeoutError, withFileLock } from '../lib/file-lock.ts'
import { readText, storeOn, writeTextCas } from '../lib/store.ts'
import { docFile, folderArg, shellArg, shortArg } from '../lib/cli-path.ts'
import type { ParleyDoc } from '../lib/compose.ts'
import { DOC_ID } from '../lib/doc.ts'
import { applyOps, newId, type OpResult } from '../lib/edit.ts'
import {
  fail,
  type Failure,
  type Hint,
  printHints,
  printJson,
  usageError,
} from '../lib/envelope.ts'
import { isObject } from '../lib/guard.ts'
import { type DocOp, indexItems, type ItemIndex, parseFieldPath } from '../lib/items.ts'
import type { ProjectFiles } from '../lib/files.ts'
import { checkDocAt } from './check.ts'

const json = { kind: 'boolean', help: 'print the result as JSON' } as const
const force = (help: string) => ({ kind: 'boolean', help }) as const
const DOC = { name: 'doc', required: true, help: 'a path to <id>.json, or an id in docs/parley' }
const ITEM = { name: 'item', required: true, help: 'an item id' }

const CLIS = {
  set: defineCli({
    name: 'parley set',
    summary: 'Set fields of one item: <path>=<text>, or <path>:=<json>.',
    flags: { force: force('write a field check does not know'), json },
    positionals: [DOC, ITEM, { name: 'path=value', variadic: true, required: true }],
  }),
  add: defineCli({
    name: 'parley add',
    summary: 'Add a block, a question or an item, from <path>=<value> pairs or --from a JSON file.',
    flags: {
      in: { kind: 'string', valueName: 'item', help: 'the document id for a block, else the item' },
      list: {
        kind: 'string',
        valueName: 'field',
        help: 'the list it goes in, when there are several',
      },
      after: { kind: 'string', valueName: 'item', help: 'put it after this item' },
      before: { kind: 'string', valueName: 'item', help: 'put it before this item' },
      from: {
        kind: 'string',
        valueName: 'file',
        help: 'the new entry as a JSON object; - is stdin',
      },
      force: force('reuse an id the answers file holds; write fields check does not know'),
      json,
    },
    positionals: [DOC, { name: 'path=value', variadic: true }],
  }),
  remove: defineCli({
    name: 'parley remove',
    summary: 'Remove one item and everything inside it.',
    flags: { force: force('remove items that have comments or answers'), json },
    positionals: [DOC, ITEM],
  }),
  move: defineCli({
    name: 'parley move',
    summary: 'Move one item after or before another, or to the end of a list in another item.',
    flags: {
      after: { kind: 'string', valueName: 'item', help: 'put it after this item' },
      before: { kind: 'string', valueName: 'item', help: 'put it before this item' },
      in: { kind: 'string', valueName: 'item', help: 'put it last in this item' },
      json,
    },
    positionals: [DOC, ITEM],
  }),
  apply: defineCli({
    name: 'parley apply',
    summary:
      'Apply a JSON list of ops (doc.set, doc.add, doc.move, doc.del), checked once, written once.',
    flags: { force: force('as remove, add and set --force'), json },
    positionals: [DOC, { name: 'ops.json', required: true, help: 'a file, or - for stdin' }],
  }),
}

type Verb = keyof typeof CLIS

/** The folder an edit command searches for the repo config from: the document's (lib/extensions.ts). */
const startOf = (positionals: string[], cwd: string) => dirname(docFile(positionals[0]!, cwd))
export const configStart = (verb: Verb) => startFrom(CLIS[verb], startOf)

/** A file argument, or stdin for `-`. */
const readInput = (arg: string, cwd: string) =>
  readFileSync(arg === '-' ? 0 : resolve(cwd, arg), 'utf8')

/** `path=text` or `path:=json` as a path and a value, or what is wrong with it. */
export function parsePair(pair: string): { path: string; value: unknown } | string {
  const at = pair.indexOf('=')
  if (at < 1) return `"${pair}" is not <path>=<text> or <path>:=<json>`
  if (pair[at - 1] !== ':') return { path: pair.slice(0, at), value: pair.slice(at + 1) }
  try {
    return { path: pair.slice(0, at - 1), value: JSON.parse(pair.slice(at + 1)) }
  } catch {
    return `"${pair}": the value after := is not JSON; use = for text`
  }
}

/** Pairs as one object: `anchor.exact=x` nests. */
function objectOf(pairs: readonly string[]): Record<string, unknown> | string {
  const out: Record<string, unknown> = {}
  for (const pair of pairs) {
    const p = parsePair(pair)
    if (typeof p === 'string') return p
    const steps = parseFieldPath(p.path)
    if (typeof steps === 'string') return steps
    if (steps.some((s) => s.picks.length)) return `"${p.path}": [x] picks an entry; add takes keys`
    let o = out
    for (const s of steps.slice(0, -1)) {
      if (!isObject(o[s.key])) o[s.key] = {}
      o = o[s.key] as Record<string, unknown>
    }
    o[steps.at(-1)!.key] = p.value
  }
  return out
}

/**
 * Ids that have comments, or a question with an answer or a note; undefined when the answers file
 * exists but does not read. A missing file holds nothing.
 */
function heldIds(file: string, docId: string): Set<string> | undefined {
  const held = new Set<string>()
  try {
    const a = parseAnswers(readAnswersText(join(dirname(file), `${docId}.answers.json`), docId))
    if (!isObject(a)) return undefined
    for (const c of Array.isArray(a.comments) ? a.comments : [])
      if (isObject(c) && typeof c.node === 'string') held.add(c.node)
    for (const [id, ch] of Object.entries(isObject(a.choices) ? a.choices : {}))
      if (ch?.selected?.length || ch?.note) held.add(id)
  } catch {
    return undefined
  }
  return held
}

interface Plan {
  ops: DocOp[]
  /** The item the first hint reads back. */
  focus: string
}

function plan(
  verb: Verb,
  values: Record<string, unknown>,
  positionals: string[],
  index: ItemIndex,
  cwd: string,
  held: Set<string>,
): Plan | Failure {
  const item = positionals[1]!
  if (verb === 'set') {
    const ops: DocOp[] = []
    for (const pair of positionals.slice(2)) {
      const p = parsePair(pair)
      if (typeof p === 'string') return { code: 'usage', message: p }
      ops.push({ kind: 'doc.set', item, path: p.path, value: p.value })
    }
    return { ops, focus: item }
  }
  if (verb === 'remove') return { ops: [{ kind: 'doc.del', item }], focus: index.doc.id }
  if (verb === 'move') {
    const { after, before, in: parent } = values as Record<string, string | undefined>
    return {
      ops: [
        {
          kind: 'doc.move',
          item,
          ...(after !== undefined ? { after } : {}),
          ...(before !== undefined ? { before } : {}),
          ...(parent !== undefined ? { parent } : {}),
        },
      ],
      focus: item,
    }
  }
  if (verb === 'apply') {
    let ops: unknown
    try {
      ops = JSON.parse(readInput(item, cwd))
    } catch (e) {
      return {
        code: 'unreadable',
        message: `${item}: ${e instanceof Error ? e.message : String(e)}`,
      }
    }
    if (!Array.isArray(ops) || !ops.length)
      return { code: 'usage', message: `${item}: must be a non-empty JSON list of ops` }
    const first = ops[0] as { item?: unknown }
    return {
      ops: ops as DocOp[],
      focus: typeof first?.item === 'string' ? first.item : index.doc.id,
    }
  }
  // add
  const { list, after, before, from } = values as Record<string, string | undefined>
  const parent = values.in as string
  let value: Record<string, unknown> | string
  if (from !== undefined) {
    if (positionals.length > 1) return { code: 'usage', message: 'give --from or pairs, not both' }
    try {
      const v = JSON.parse(readInput(from, cwd)) as unknown
      value = isObject(v) ? v : `${from}: must be one JSON object`
    } catch (e) {
      return {
        code: 'unreadable',
        message: `${from}: ${e instanceof Error ? e.message : String(e)}`,
      }
    }
  } else value = objectOf(positionals.slice(1))
  if (typeof value === 'string') return { code: 'usage', message: value }
  const named = [value.title, value.prompt, value.name].find((x) => typeof x === 'string')
  const id = typeof value.id === 'string' ? value.id : named ? newId(index, named, held) : undefined
  if (!id)
    return { code: 'needs-id', message: 'the new entry needs an id, or a title to make one from' }
  const op: DocOp = { kind: 'doc.add', item: id, parent, value: { ...value, id } }
  if (list !== undefined) op.list = list
  if (after !== undefined) op.after = after
  if (before !== undefined) op.before = before
  return { ops: [op], focus: id }
}

/** One line per op: what it did. */
function said(r: OpResult, index: ItemIndex, op: DocOp): string {
  if (r.kind === 'doc.set') return `set ${r.item} ${(op as { path: string }).path}`
  if (r.kind === 'doc.del')
    return `removed ${r.item}${r.removed!.length > 1 ? ` and ${r.removed!.length - 1} inside it` : ''}`
  const it = index.byId.get(r.item)
  const o = op as { after?: string; before?: string; parent?: string }
  const where =
    o.after !== undefined
      ? `after ${o.after}`
      : o.before !== undefined
        ? `before ${o.before}`
        : `in ${o.parent}`
  const kind = it?.type ?? it?.kind
  return `${r.kind === 'doc.add' ? 'added' : 'moved'} ${r.item}${kind ? ` (${kind})` : ''} ${where}`
}

/** How long a command waits for another edit command's lock; `PARLEY_LOCK_MS` sets it, for tests. */
const LOCK_MS = 10_000

function run(verb: Verb, argv: readonly string[], ctx: CliContext): number {
  const parsed = CLIS[verb].parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, verb, parsed.message)
  const values = parsed.values as Record<string, unknown>
  const positionals = parsed.positionals as string[]
  const asJson = values.json === true
  if (
    verb === 'move' &&
    [values.after, values.before, values.in].filter((x) => x !== undefined).length !== 1
  )
    return usageError(ctx, argv, verb, 'give one of --after, --before or --in')
  if (verb === 'add') {
    if (typeof values.in !== 'string') return usageError(ctx, argv, verb, '--in <item> is required')
    if (values.after !== undefined && values.before !== undefined)
      return usageError(ctx, argv, verb, 'give --after or --before, not both')
    if (values.from === undefined && positionals.length < 2)
      return usageError(ctx, argv, verb, 'give <path>=<value> pairs or --from <file>')
  }
  const docArg = positionals[0]!
  const file = docFile(docArg, ctx.cwd)
  noteConfig(startOf(positionals, ctx.cwd), ctx.env, ctx.io.stderr, ctx.cwd)
  const wait = Number(ctx.env.PARLEY_LOCK_MS ?? LOCK_MS)
  try {
    // The store's writes are compare-and-swap, so it needs no lock file (and has no folder for one).
    if (storeOn()) return edit(verb, argv, ctx, values, positionals, file)
    return withFileLock(file, () => edit(verb, argv, ctx, values, positionals, file), wait)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (e instanceof LockTimeoutError)
      return fail(ctx, asJson, verb, {
        code: 'locked',
        message: `another edit holds ${docArg}: ${e.blocker}`,
      })
    if (code !== 'ENOENT') throw e
    return fail(
      ctx,
      asJson,
      verb,
      { code: 'not-found', message: `${docArg}: no document at ${file}` },
      DOC_ID.test(docArg) ? [{ run: `parley new ${docArg}`, why: 'start it' }] : [],
    )
  }
}

/** Read, apply, check and write, under the document's lock. */
function edit(
  verb: Verb,
  argv: readonly string[],
  ctx: CliContext,
  values: Record<string, unknown>,
  positionals: string[],
  file: string,
): number {
  const asJson = values.json === true
  const forced = values.force === true
  const docArg = positionals[0]!
  const d = shellArg(docArg)
  let text: string
  let doc: ParleyDoc
  try {
    text = readText(file)
    doc = JSON.parse(text) as ParleyDoc
  } catch (e) {
    const missing = (e as { code?: string }).code === 'ENOENT'
    return fail(
      ctx,
      asJson,
      verb,
      {
        code: missing ? 'not-found' : 'unreadable',
        message: `${docArg}: ${missing ? `no document at ${file}` : e instanceof Error ? e.message : String(e)}`,
      },
      missing && DOC_ID.test(docArg) ? [{ run: `parley new ${docArg}`, why: 'start it' }] : [],
    )
  }
  if (!isObject(doc) || typeof doc.id !== 'string')
    return fail(
      ctx,
      asJson,
      verb,
      { code: 'not-a-document', message: `${docArg}: not a document` },
      [{ run: `parley check ${shellArg(file)}`, why: 'what is wrong with it' }],
    )
  const index = indexItems(doc)
  const held = heldIds(file, doc.id)
  const p = plan(verb, values, positionals, index, ctx.cwd, held ?? new Set())
  if (!('ops' in p))
    return p.code === 'usage' ? usageError(ctx, argv, verb, p.message) : fail(ctx, asJson, verb, p)
  // An id `known` does not hold, or the document's own, reads back as the outline.
  const getHint = (id: string, why: string, known = index): Hint =>
    id !== doc.id && known.byId.has(id)
      ? { run: `parley get ${d} ${shellArg(id)}`, why }
      : { run: `parley get ${d}`, why: 'the outline' }
  const add = p.ops.find((o) => o.kind === 'doc.add')?.value
  const type = add && (typeof add.prompt === 'string' ? 'question' : add.type)
  const blockHint: Hint[] =
    typeof type === 'string' ? [{ run: `parley block ${shellArg(type)}`, why: 'its fields' }] : []
  const r = applyOps(doc, p.ops, basename(file).replace(/\.json$/, ''), { unknownFields: forced })
  if (!r.ok) {
    const failed = r.op === undefined ? undefined : p.ops[r.op]
    const close = r.candidates?.[0]
    const { ok: _, ...error } = r
    if (r.op !== undefined && p.ops.length > 1)
      error.message = `ops[${r.op}] (${failed?.kind} ${failed?.item}): ${error.message}`
    if (r.code === 'unknown-field' && r.op === undefined)
      error.message += '; --force writes it anyway'
    return fail(ctx, asJson, verb, error, [
      close
        ? getHint(close, 'did you mean')
        : getHint(failed?.item ?? p.focus, 'the item as it is'),
      ...blockHint,
    ])
  }
  const before = new Set(index.items.map((it) => it.id))
  const after = indexItems(r.doc)
  const removed = r.results.flatMap((x) => x.removed ?? [])
  const added = after.items.map((it) => it.id).filter((id) => !before.has(id))
  if ((removed.length || added.length) && !forced) {
    if (!held)
      return fail(ctx, asJson, verb, {
        code: 'answers-unreadable',
        message: `the answers file beside ${docArg} does not read, so its threads cannot be kept; fix it, or --force`,
      })
    const gone = removed.filter((id) => held.has(id))
    if (gone.length)
      return fail(
        ctx,
        asJson,
        verb,
        {
          code: 'has-threads',
          message: `${gone.join(', ')} ${gone.length === 1 ? 'has' : 'have'} comments or answers; --force removes ${gone.length === 1 ? 'it' : 'them'} anyway`,
          candidates: gone,
        },
        [{ run: `parley get ${d} ${shellArg(gone[0]!)} --threads`, why: 'its threads' }],
      )
    const reused = added.filter((id) => held.has(id))
    if (reused.length)
      return fail(ctx, asJson, verb, {
        code: 'id-held',
        message: `the answers file still holds comments or answers on ${reused.join(', ')}, a removed item; pick a new id, or --force to reuse it`,
        candidates: reused,
      })
  }
  const projects = new Map<string, ProjectFiles>()
  const report = checkDocAt(r.doc, file, projects)
  if (report.errors.length)
    return fail(
      ctx,
      asJson,
      verb,
      {
        code: 'check-failed',
        message: `the result fails check: ${report.errors[0]}`,
        errors: report.errors,
      } as Failure,
      [getHint(p.focus, 'the item as it is'), ...blockHint],
    )
  // Only the warnings this edit brought: one the document already had is not news.
  const had = new Set(checkDocAt(doc, file, projects).warnings)
  const warnings = report.warnings.filter((w) => !had.has(w))
  try {
    writeTextCas(file, `${JSON.stringify(r.doc, null, 2)}\n`, etag(text))
  } catch (e) {
    return fail(ctx, asJson, verb, {
      code: e instanceof WriteConflictError ? 'changed' : 'write-failed',
      message:
        e instanceof WriteConflictError
          ? `${docArg} changed while this ran; nothing written, run it again`
          : `cannot write ${shortArg(file, ctx.cwd)}: ${e instanceof Error ? e.message : String(e)}`,
    })
  }
  const dir = dirname(file)
  const next: Hint[] = [
    getHint(p.focus, 'read it back', after),
    runningServer(dir)
      ? { run: `parley open ${d}`, why: 'the link to the page, which updates by itself' }
      : { run: `parley serve${folderArg(dir, ctx.cwd)}`, why: 'show it to the reviewer' },
  ]
  const path = shortArg(file, ctx.cwd)
  if (asJson) printJson(ctx, { command: verb, file: path, results: r.results, warnings, next })
  else {
    const lines = r.results.map((x, i) => said(x, after, p.ops[i]!))
    lines.push(`check ok · ${path} written`, ...warnings.map((w) => `  warning: ${w}`))
    ctx.io.stdout(`${lines.join('\n')}\n`)
    printHints(ctx, next)
  }
  return EXIT.ok
}

export const set = (argv: readonly string[], ctx: CliContext) => run('set', argv, ctx)
export const add = (argv: readonly string[], ctx: CliContext) => run('add', argv, ctx)
export const remove = (argv: readonly string[], ctx: CliContext) => run('remove', argv, ctx)
export const move = (argv: readonly string[], ctx: CliContext) => run('move', argv, ctx)
export const apply = (argv: readonly string[], ctx: CliContext) => run('apply', argv, ctx)
