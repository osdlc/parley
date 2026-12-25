/**
 * parley get — read a document by item id: with no item, the outline; with one, its fields, its
 * parent, children and siblings, and its threads.
 *
 *   parley get <doc> [<item>] [--depth n] [--around n] [--field <path>] [--threads]
 *
 * `<doc>` is a path to `<id>.json`, or an id in `docs/parley`; `<doc>#<item>` names both. An
 * `<item>` may carry a field path after a `.` (`orders.status.purpose`): the longest prefix that
 * is an item id wins. `--depth n` opens n levels of children (default 1 for the document and a
 * block, 0 for an item), `--around n` lists n siblings each side with their summaries, `--field`
 * prints one field as plain text, `--threads` adds the item's threads from the answers file.
 */
import { dirname, join } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { noteConfig, startFrom } from '../lib/extensions.ts'
import { allQuestions, itemLine, type PendingThread, sentItems } from '../lib/answers.ts'
import { parseAnswers, readAnswersText } from '../lib/answers-file.ts'
import { readText } from '../lib/store.ts'
import { docFile, shellArg } from '../lib/cli-path.ts'
import type { ParleyDoc } from '../lib/compose.ts'
import type { Answers } from '../lib/doc.ts'
import { DOC_ID, entry } from '../lib/doc.ts'
import {
  columns,
  fail,
  type Hint,
  printHints,
  printJson,
  unknownName,
  usageError,
} from '../lib/envelope.ts'
import { isObject } from '../lib/guard.ts'
import {
  childrenOf,
  fieldAt,
  indexItems,
  type Item,
  type ItemIndex,
  parseFieldPath,
  pathText,
  resolve,
  siblingsOf,
  splitAddress,
  valueAt,
} from '../lib/items.ts'
import { isClosed } from '../lib/lifecycle.ts'

const cli = defineCli({
  name: 'parley get',
  summary: 'Read a document by item id: the outline, or one item with what is around it.',
  flags: {
    depth: { kind: 'string', valueName: 'n', help: 'levels of children to open' },
    around: { kind: 'string', valueName: 'n', help: 'siblings each side, with their summaries' },
    field: { kind: 'string', valueName: 'path', help: 'print one field as plain text' },
    threads: { kind: 'boolean', help: "add the item's threads" },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [
    { name: 'doc', required: true, help: 'a path to <id>.json, or an id in docs/parley' },
    { name: 'item', help: 'an item id, with an optional .field path' },
  ],
})

/** The folder `get` searches for the repo config from: the document's (lib/extensions.ts). */
const startOf = (positionals: string[], cwd: string) => {
  const [docArg, address] = positionals as [string, string | undefined]
  const doc = address === undefined && docArg.includes('#') ? splitAddress(docArg).doc! : docArg
  return dirname(docFile(doc, cwd))
}
export const configStart = startFrom(cli, startOf)

/** Longest value shown inline; a longer one names the `--field` that prints it. */
const WIDE = 72

const count = (n: number, kind: string) =>
  `${n} ${n === 1 ? kind : kind === 'criterion' ? 'criteria' : kind.endsWith('y') ? `${kind.slice(0, -1)}ies` : `${kind}s`}`

const objectOf = (index: ItemIndex, it: Item): Record<string, unknown> => {
  const v = it.derived ? undefined : valueAt(index.doc, it.path)
  // A cell held as a bare value reads as `{ value }`.
  return isObject(v) ? v : v === undefined ? {} : { value: v }
}

function titleOf(index: ItemIndex, it: Item): string {
  const o = objectOf(index, it)
  const t = [o.title, o.prompt, o.name, o.text].find((x) => typeof x === 'string') as
    string | undefined
  return t ? oneLine(t) : ''
}

const oneLine = (s: string) => {
  const flat = s.replace(/\s+/g, ' ').trim()
  return flat.length > WIDE ? `${flat.slice(0, WIDE - 1)}…` : flat
}

/** The fields of an item that are not lists of its children: those show as children. */
function ownFields(index: ItemIndex, it: Item): Record<string, unknown> {
  const kids = new Set(
    childrenOf(index, it.id)
      .filter((c) => !c.derived && c.path.length === it.path.length + 2)
      .map((c) => c.path[it.path.length]),
  )
  return Object.fromEntries(
    Object.entries(objectOf(index, it)).filter(([k]) => k !== 'id' && !kids.has(k)),
  )
}

/** A field as one short line, or what it is and how to print it. */
function shown(key: string, v: unknown): string {
  if (typeof v === 'string')
    return v.length <= WIDE && !v.includes('\n')
      ? v
      : `(${v.length} chars; --field ${key} prints it)`
  const json = JSON.stringify(v)
  if (json.length <= WIDE) return json
  return Array.isArray(v)
    ? `(${v.length} entries; --field ${key} prints them)`
    : `(object; --field ${key} prints it)`
}

/** Counts of the items under `id`, by kind: `5 steps, 2 phases`. */
function counts(index: ItemIndex, id: string): string {
  const by = new Map<string, number>()
  const visit = (p: string) => {
    for (const c of childrenOf(index, p)) {
      by.set(c.kind, (by.get(c.kind) ?? 0) + 1)
      visit(c.id)
    }
  }
  visit(id)
  return [...by].map(([k, n]) => count(n, k)).join(', ')
}

interface Tree {
  id: string
  kind: string
  type?: string
  title: string
  /** On a block: what it holds, `5 steps, 2 phases`. */
  items?: string
  children?: Tree[]
}

/** The children of `id`, `depth` levels down. */
function tree(index: ItemIndex, id: string, depth: number): Tree[] {
  if (depth < 1) return []
  return childrenOf(index, id).map((c) => {
    const kids = tree(index, c.id, depth - 1)
    return {
      id: c.id,
      kind: c.kind,
      ...(c.type ? { type: c.type } : {}),
      title: titleOf(index, c),
      ...(c.kind === 'block' ? { items: counts(index, c.id) } : {}),
      ...(kids.length ? { children: kids } : {}),
    }
  })
}

/** A tree as rows: indented id, kind or type, and what a block holds or the title. */
const treeRows = (trees: Tree[], pad = '  '): string[][] =>
  trees.flatMap((t) => [
    [`${pad}${t.id}`, t.type ?? t.kind, t.items || t.title],
    ...treeRows(t.children ?? [], `${pad}  `),
  ])

/** The answers beside the document, or undefined when there are none or they do not read. */
function answersFor(path: string, id: string): Answers | undefined {
  try {
    const a = parseAnswers(readAnswersText(join(dirname(path), `${id}.answers.json`), id))
    return isObject(a) && Array.isArray(a.comments) && isObject(a.choices) ? a : undefined
  } catch {
    return undefined
  }
}

const intFlag = (v: string | undefined, name: string): number | string | undefined => {
  if (v === undefined) return undefined
  return /^\d+$/.test(v) ? Number(v) : `--${name} takes a whole number`
}

export function main(argv: readonly string[], ctx: CliContext): number {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'get', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  const depthFlag = intFlag(values.depth, 'depth')
  const aroundFlag = intFlag(values.around, 'around')
  for (const bad of [depthFlag, aroundFlag])
    if (typeof bad === 'string') return usageError(ctx, argv, 'get', bad)
  const depth = depthFlag as number | undefined
  const around = aroundFlag as number | undefined
  let [docArg, address] = positionals as [string, string | undefined]
  if (address === undefined && docArg.includes('#')) {
    const split = splitAddress(docArg)
    docArg = split.doc!
    address = split.address || undefined
  }
  const path = docFile(docArg, ctx.cwd)
  noteConfig(startOf(positionals, ctx.cwd), ctx.env, ctx.io.stderr, ctx.cwd)
  let doc: ParleyDoc
  try {
    doc = JSON.parse(readText(path)) as ParleyDoc
  } catch (e) {
    const missing = (e as { code?: string }).code === 'ENOENT'
    return fail(
      ctx,
      json,
      'get',
      {
        code: missing ? 'not-found' : 'unreadable',
        message: `${docArg}: ${missing ? `no document at ${path}` : e instanceof Error ? e.message : String(e)}`,
      },
      missing && DOC_ID.test(docArg) ? [{ run: `parley new ${docArg}`, why: 'start it' }] : [],
    )
  }
  if (!isObject(doc) || typeof doc.id !== 'string')
    return fail(
      ctx,
      json,
      'get',
      {
        code: 'not-a-document',
        message: `${docArg}: ${isObject(doc) ? 'has no string `id`' : 'not a JSON object'}`,
      },
      [{ run: `parley check ${shellArg(path)}`, why: 'what is wrong with it' }],
    )
  const index = indexItems(doc)
  const d = shellArg(docArg)
  const answers = answersFor(path, doc.id)
  if (address === undefined && values.field === undefined)
    return outline(ctx, json, index, d, answers, depth ?? 1)
  const found = resolve(index, address ?? doc.id)
  if (!found.ok)
    return unknownName(
      ctx,
      json,
      'get',
      { code: 'unknown-item', message: found.message, candidates: found.candidates },
      (id) => `parley get ${d} ${shellArg(id)}`,
      { run: `parley get ${d}`, why: 'the outline' },
    )
  const { item } = found
  const field = [found.field, values.field].filter((f) => f !== undefined).join('.')
  if (field) return printField(ctx, json, index, item, field, d)
  return itemView(ctx, json, index, item, d, answers, {
    depth: depth ?? (item.kind === 'block' || item.kind === 'document' ? 1 : 0),
    around,
    threads: values.threads === true,
  })
}

function outline(
  ctx: CliContext,
  json: boolean,
  index: ItemIndex,
  d: string,
  answers: Answers | undefined,
  depth: number,
): number {
  const doc = index.doc
  const blocks = tree(index, doc.id, depth).filter((t) => t.kind === 'block')
  const qs = allQuestions(doc)
  const revision = typeof doc.revision === 'number' ? doc.revision : 1
  const open = qs.filter((q) => {
    const ch = answers ? entry(answers.choices, q.id) : undefined
    return !isClosed(q, ch, revision) && !(ch && (ch.selected?.length || ch.note))
  }).length
  const next: Hint[] = blocks[0]
    ? [
        { run: `parley get ${d} ${shellArg(blocks[0].id)}`, why: 'the first block' },
        {
          run: `parley add ${d} --in ${shellArg(doc.id)} type=prose title=... text=...`,
          why: 'add a block',
        },
      ]
    : []
  if (json)
    printJson(ctx, {
      command: 'get',
      doc: { id: doc.id, title: doc.title, revision },
      blocks,
      questions: { total: qs.length, open },
      next,
    })
  else {
    const head = [
      String(doc.id),
      JSON.stringify(doc.title ?? ''),
      count(blocks.length, 'block'),
      `${count(qs.length, 'question')}${qs.length ? ` (${open} open)` : ''}`,
    ]
    const rows = treeRows(blocks)
    ctx.io.stdout(`${head.join(' · ')}\n${rows.length ? `${columns(rows).join('\n')}\n` : ''}`)
    printHints(ctx, next)
  }
  return EXIT.ok
}

function printField(
  ctx: CliContext,
  json: boolean,
  index: ItemIndex,
  item: Item,
  field: string,
  d: string,
): number {
  const steps = parseFieldPath(field)
  const got =
    typeof steps === 'string'
      ? ({ ok: false, message: steps } as const)
      : fieldAt(objectOf(index, item), steps)
  if (!got.ok)
    return fail(
      ctx,
      json,
      'get',
      { code: 'unknown-field', message: `${item.id}: ${got.message}` },
      [{ run: `parley get ${d} ${shellArg(item.id)}`, why: 'its fields' }],
    )
  const next: Hint[] = [{ run: `parley get ${d} ${shellArg(item.id)}`, why: 'the whole item' }]
  if (json)
    printJson(ctx, {
      command: 'get',
      item: item.id,
      field,
      path: pathText([...item.path, ...got.path]),
      value: got.value,
      next,
    })
  else {
    const v = got.value
    const text = typeof v === 'string' ? v : JSON.stringify(v, null, 2)
    ctx.io.stdout(text.endsWith('\n') ? text : `${text}\n`)
    // stdout is the field, for a file or a pipe, so the hint goes to stderr.
    printHints(ctx, next, 'stderr')
  }
  return EXIT.ok
}

function itemView(
  ctx: CliContext,
  json: boolean,
  index: ItemIndex,
  item: Item,
  d: string,
  answers: Answers | undefined,
  opts: { depth: number; around: number | undefined; threads: boolean },
): number {
  const fields = ownFields(index, item)
  const parent = item.parent === undefined ? undefined : index.byId.get(item.parent)
  const sib = siblingsOf(index, item)
  const near = (list: Item[]) => list.slice(0, opts.around ?? list.length)
  const before = near(sib.before).reverse()
  const after = near(sib.after)
  const threads: PendingThread[] = answers
    ? sentItems(answers, allQuestions(index.doc), index.doc.revision ?? 1).filter(
        (t) => t.item === item.id && t.kind !== 'verdict',
      )
    : []
  const waiting = threads.filter((t) => !t.replied)
  const kids = childrenOf(index, item.id)
  const id = shellArg(item.id)
  const long = Object.keys(fields).find((k) => shown(k, fields[k]).startsWith('('))
  const next: Hint[] = []
  if (waiting.length && !opts.threads)
    next.push({
      run: `parley get ${d} ${id} --threads`,
      why: `the thread${waiting.length === 1 ? '' : 's'} waiting for a reply`,
    })
  const text = ['summary', 'title', 'prompt', 'text'].find((k) => typeof fields[k] === 'string')
  if (text && !item.derived)
    next.push({ run: `parley set ${d} ${id} ${text}='...'`, why: 'change a field' })
  if (long) next.push({ run: `parley get ${d} ${id} --field ${long}`, why: 'the whole field' })
  if (kids[0] && opts.depth === 0)
    next.push({ run: `parley get ${d} ${id} --depth 1`, why: 'what it holds' })
  else if (kids[0])
    next.push({ run: `parley get ${d} ${shellArg(kids[0].id)}`, why: 'the first one inside' })
  if (sib.after[0])
    next.push({ run: `parley get ${d} ${shellArg(sib.after[0].id)}`, why: 'the next one' })
  const brief = (it: Item) => {
    const o = objectOf(index, it)
    return {
      id: it.id,
      kind: it.kind,
      title: titleOf(index, it),
      ...(typeof o.summary === 'string' ? { summary: o.summary } : {}),
    }
  }
  if (json) {
    printJson(ctx, {
      command: 'get',
      item: {
        id: item.id,
        kind: item.kind,
        ...(item.type ? { type: item.type } : {}),
        block: item.block ?? null,
        path: pathText(item.path),
        ...(item.derived ? { derived: true } : {}),
        fields,
      },
      parent: parent ? { id: parent.id, kind: parent.kind } : null,
      children: tree(index, item.id, Math.max(opts.depth, 1)),
      siblings: { before: before.map(brief), after: after.map(brief) },
      threads,
      next,
    })
    return EXIT.ok
  }
  const where =
    item.kind === 'block'
      ? `block (${item.type})`
      : `${item.kind}${parent ? ` in ${parent.id}${parent.type ? ` (${parent.type})` : ''}` : ''}`
  const lines = [`${item.id} · ${where} · ${pathText(item.path) || '(the document)'}`]
  if (item.derived) lines.push(`  derived from ${item.block}; no fields of its own`)
  const shownFields = Object.entries(fields).filter(
    ([k]) => !(item.kind === 'block' && k === 'type'),
  )
  if (shownFields.length)
    lines.push(...columns(shownFields.map(([k, v]) => [`  ${k}`, shown(k, v)])))
  const rows: string[][] = []
  if (parent) rows.push(['parent', parent.id])
  if (kids.length && opts.depth === 0) rows.push(['children', kids.map((k) => k.id).join(', ')])
  if (opts.around === undefined && (sib.before.length || sib.after.length))
    rows.push([
      'siblings',
      [
        before.length ? `before: ${before.map((s) => s.id).join(', ')}` : '',
        after.length ? `after: ${after.map((s) => s.id).join(', ')}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    ])
  if (answers)
    rows.push([
      'threads',
      threads.length ? `${waiting.length} of ${threads.length} waiting for a reply` : 'none',
    ])
  if (rows.length) lines.push(...columns(rows))
  if (kids.length && opts.depth > 0) {
    lines.push('children')
    lines.push(...columns(treeRows(tree(index, item.id, opts.depth))))
  }
  if (opts.around !== undefined)
    for (const [label, list] of [
      ['before', before],
      ['after', after],
    ] as const)
      if (list.length) {
        lines.push(label)
        lines.push(
          ...columns(
            list.map((s) => {
              const b = brief(s)
              return [`  ${s.id}`, [b.title, b.summary].filter(Boolean).join(' · ')]
            }),
          ),
        )
      }
  if (opts.threads)
    for (const t of threads)
      lines.push(`${itemLine(t, '  ')}${t.replied ? '\n    (answered)' : ''}`)
  ctx.io.stdout(`${lines.join('\n')}\n`)
  printHints(ctx, next)
  return EXIT.ok
}
