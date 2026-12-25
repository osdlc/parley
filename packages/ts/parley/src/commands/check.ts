/**
 * parley check — validate one or more documents. Prints one line per file, then one indented line
 * per error and per warning; warnings do not fail. Exits 1 when any file fails. Each file is
 * checked on its own, so one that cannot be read does not stop the rest. A shot's or a figure's
 * file must exist: `x/…` beside the document, anything else under the checkout holding it. A
 * `[[wikilink]]` that more than one file in the checkout could mean gets a warning naming the file
 * it opens and the others.
 *
 *   parley check docs/parley/*.json
 *   parley check docs/parley/review.json --export docs/parley/review.md
 *
 * `--export` compares a saved `parley render` markdown file with its document: an id comment that is
 * not in the JSON, an item missing from the export, a block or question whose JSON changed, or a
 * changed document hash each fail it.
 */
import { readFileSync } from 'node:fs'

import { readText } from '../lib/store.ts'
import { basename, dirname, relative, resolve, sep } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { CONFIG_FILE, configFor, extensionsOn, noteConfig, startFrom } from '../lib/extensions.ts'
import { folderArg, shellArg } from '../lib/cli-path.ts'
import { type Hint, printHints, printJson, usageError } from '../lib/envelope.ts'
import { BLOCK_ORDER } from '../lib/reference.ts'
import type { ParleyDoc, Report } from '../lib/compose.ts'
import { checkBlock, inspectDoc, locatedQuestions } from '../lib/compose.ts'
import type { Block } from '../blocks/types.ts'
import { gitFileAt } from '../lib/excerpt.ts'
import { indexItems } from '../lib/items.ts'
import { ProjectFiles, projectRoot } from '../lib/files.ts'
import { checkExport } from '../lib/md-sync.ts'
import { allMedia, missingFigures, missingShots } from '../lib/media.ts'
import { excerptProblems, unlinkedPaths } from '../lib/source-check.ts'

const cli = defineCli({
  name: 'parley check',
  summary: 'Validate parley documents: fields, ids, anchors, references and media.',
  flags: {
    json: { kind: 'boolean', help: 'print the result as JSON' },
    export: {
      kind: 'string',
      valueName: 'file.md',
      help: 'also check that this markdown export still matches the document (one document only)',
    },
  },
  positionals: [{ name: 'doc.json', variadic: true, required: true }],
})

/** The folder `check` searches for the repo config from: the first document's (lib/extensions.ts). */
const startOf = (files: string[], cwd: string): string | undefined => {
  const first = files.find((f) => !f.endsWith('.answers.json'))
  return first === undefined ? undefined : dirname(resolve(cwd, first))
}
export const configStart = startFrom(cli, startOf)

/** Every string in a JSON value. */
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v)
  else if (Array.isArray(v)) for (const x of v) strings(x, out)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out)
  return out
}

/** Block types whose text is code, so `[[x]]` in it is never a link. */
const CODE_BLOCKS = new Set(['diff', 'code-flow'])

/**
 * One warning per `[[name]]` in the document that several files could mean. Text of diff and
 * code-flow blocks and `code` spans are skipped; any other string field is scanned, so a `[[x]]`
 * in a field the page shows verbatim can warn without being a link.
 */
function ambiguousLinks(
  doc: ParleyDoc,
  dir: string,
  root: string,
  projects: Map<string, ProjectFiles>,
): string[] {
  const names = new Set<string>()
  const blocks = Array.isArray(doc.blocks)
    ? doc.blocks.filter((b) => !CODE_BLOCKS.has((b as { type?: string } | null)?.type ?? ''))
    : []
  for (const text of strings({ ...doc, blocks }))
    for (const m of text.replace(/`[^`]*`/g, '').matchAll(/\[\[([^\]]+)\]\]/g))
      names.add(m[1]!.split('|')[0]!.trim())
  if (!names.size) return []
  const files = projects.get(root) ?? new ProjectFiles(root)
  projects.set(root, files)
  if (!files.listed) return []
  const from = relative(root, dir).split(sep).join('/')
  const out: string[] = []
  for (const name of names) {
    const found = files.candidates(name, from)
    if (found.length < 2) continue
    const [first] = found
    const note = first!.includes('/')
      ? `it opens ${first}; write [[${uniqueTail(files, first!)}]] to say so`
      : `it opens ${first}, the repo root file`
    const others = found.slice(1).map((f) => `${f} as [[${uniqueTail(files, f)}]]`)
    out.push(
      `[[${name}]] could mean ${found.length} files: ${note}. To pick another, write ${others.join(', ')}.`,
    )
  }
  return out
}

/** The shortest path tail (two folders deep or fewer, without `.md`) that names only `rel`. */
function uniqueTail(files: ProjectFiles, rel: string): string {
  const parts = rel.replace(/\.md$/, '').split('/')
  for (let n = 2; n < parts.length; n++) {
    const tail = parts.slice(-n).join('/')
    if (files.candidates(tail).length === 1) return tail
  }
  return parts.join('/')
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

function read(path: string): { text: string } | { error: string } {
  try {
    // A document comes from the memory store when it is on; a markdown export is always on disk.
    return { text: path.endsWith('.md') ? readFileSync(path, 'utf8') : readText(path) }
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'ENOENT') return { error: 'file not found' }
    if (code === 'EISDIR') return { error: 'is a folder; name the document files' }
    return { error: `cannot be read: ${messageOf(e)}` }
  }
}

/** `projects` caches one ProjectFiles per checkout, so a run over many documents lists files once. */
export function checkFile(path: string, projects = new Map<string, ProjectFiles>()): Report {
  const file = read(path)
  if ('error' in file) return { errors: [file.error], warnings: [] }
  let doc: unknown
  try {
    doc = JSON.parse(file.text)
  } catch (e) {
    return { errors: [`not valid JSON: ${messageOf(e)}`], warnings: [] }
  }
  return checkDocAt(doc, path, projects)
}

/** `check` on a parsed document that is, or will be, at `path`: its media and sources on disk too. */
export function checkDocAt(
  doc: unknown,
  path: string,
  projects = new Map<string, ProjectFiles>(),
): Report {
  // inspectDoc never throws; the disk pass is guarded on its own, so its failure keeps the report.
  const { errors, warnings } = inspectDoc(doc, basename(path).replace(/\.json$/, ''))
  if (doc && typeof doc === 'object' && !Array.isArray(doc))
    try {
      const d = doc as ParleyDoc
      const dir = dirname(path)
      const root = projectRoot(dir)
      errors.push(...missingShots(allMedia(d, locatedQuestions(d)), dir, root))
      errors.push(...missingFigures(Array.isArray(d.blocks) ? d.blocks : [], dir, root))
      warnings.push(...ambiguousLinks(d, dir, root, projects))
      const sources = excerptProblems(d, gitFileAt(root))
      errors.push(...sources.errors)
      warnings.push(...sources.warnings)
      const files = projects.get(root) ?? new ProjectFiles(root)
      projects.set(root, files)
      if (files.listed) warnings.push(...unlinkedPaths(d, (rel) => files.has(rel)))
    } catch (e) {
      // A bug in a checker, not in the document; report it beside the rest.
      errors.push(`check failed: ${messageOf(e)}`)
    }
  return { errors, warnings }
}

/** The type of the first block of the document at `path` whose own check fails, if it is a known type. */
function failedBlockType(path: string): string | undefined {
  try {
    const doc = JSON.parse(readText(path)) as ParleyDoc
    const blocks: unknown[] = Array.isArray(doc.blocks) ? doc.blocks : []
    for (const b of blocks) {
      const type = (b as { type?: unknown } | null)?.type
      if (typeof type !== 'string' || !(BLOCK_ORDER as string[]).includes(type)) continue
      if (checkBlock(b as Block, doc, undefined, false).errors.length) return type
    }
  } catch {
    // a file that is not readable or not JSON names no block
  }
  return undefined
}

/**
 * The item the error names, when the document at `path` holds it: the last `(id x)` before the
 * message, else the block's id. A text match on the place prefix `itemAt` and `blockAt` write
 * (lib/guard.ts): change that format and this hint goes. An id holding `)` gets no hint.
 */
function failedItem(path: string, error: string): string | undefined {
  const at = error.split(': ')[0]!
  const id =
    [...at.matchAll(/\(id ([^)]+)\)/g)].at(-1)?.[1] ??
    /^blocks\[\d+\] \(\S+ ([^)]+)\)/.exec(at)?.[1]
  if (id === undefined) return undefined
  try {
    return indexItems(JSON.parse(readText(path))).byId.has(id) ? id : undefined
  } catch {
    return undefined
  }
}

/** What differs between the markdown file at `mdPath` and the document at `docPath`. */
function exportProblems(docPath: string, mdPath: string): string[] {
  const md = read(mdPath)
  if ('error' in md) return [md.error]
  try {
    return checkExport(JSON.parse(readText(docPath)) as ParleyDoc, md.text)
  } catch (e) {
    return [`the document cannot be read: ${messageOf(e)}`]
  }
}

export function main(argv: readonly string[], ctx: CliContext): number {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'check', parsed.message)
  const json = parsed.values.json === true
  const files = parsed.positionals.filter((f) => !f.endsWith('.answers.json'))
  if (!files.length) return usageError(ctx, argv, 'check', 'no documents given')
  const exported = parsed.values.export
  if (exported !== undefined && files.length !== 1)
    return usageError(ctx, argv, 'check', '--export checks one document against one markdown file')
  noteConfig(startOf(files, ctx.cwd)!, ctx.env, ctx.io.stderr, ctx.cwd)
  const results: { file: string; ok: boolean; errors: string[]; warnings: string[] }[] = []
  const projects = new Map<string, ProjectFiles>()
  for (const f of files) {
    const { errors, warnings } = checkFile(resolve(ctx.cwd, f), projects)
    results.push({ file: f, ok: !errors.length, errors, warnings })
    if (json) continue
    if (errors.length) {
      ctx.io.stdout(`${f}: ${errors.length} problem${errors.length === 1 ? '' : 's'}\n`)
      for (const e of errors) ctx.io.stdout(`  - ${e}\n`)
    } else ctx.io.stdout(`${f}: ok\n`)
    for (const w of warnings) ctx.io.stdout(`  warning: ${w}\n`)
  }
  const sync =
    exported === undefined
      ? undefined
      : exportProblems(resolve(ctx.cwd, files[0]!), resolve(ctx.cwd, exported))
  if (sync && !json) {
    ctx.io.stdout(
      sync.length
        ? `${exported}: ${sync.length} problem${sync.length === 1 ? '' : 's'}\n${sync.map((p) => `  - ${p}\n`).join('')}`
        : `${exported}: in sync with ${files[0]}\n`,
    )
  }
  const bad = results.filter((r) => !r.ok)
  const type = bad.length ? failedBlockType(resolve(ctx.cwd, bad[0]!.file)) : undefined
  const item = bad.length
    ? failedItem(resolve(ctx.cwd, bad[0]!.file), bad[0]!.errors[0]!)
    : undefined
  // With repo extensions on (experimental), a custom type with no config to load it from.
  const unknown = bad.some((r) => r.errors.some((e) => e.includes(': unknown type "')))
  const noConfig =
    unknown &&
    extensionsOn(ctx.env) &&
    !configFor(dirname(resolve(ctx.cwd, bad[0]!.file)), ctx.env, ctx.cwd)
  const next: Hint[] = bad.length
    ? [
        ...(noConfig
          ? [
              {
                run: `edit ${CONFIG_FILE}`,
                why: 'a custom block type loads from its "blocks" list: { "blocks": ["./blocks/gauge.mjs"] }',
              },
            ]
          : []),
        ...(item
          ? [
              {
                run: `parley get ${shellArg(bad[0]!.file)} ${shellArg(item)}`,
                why: 'the item it names',
              },
            ]
          : []),
        ...(type
          ? [{ run: `parley block ${type}`, why: `the fields of the ${type} that failed` }]
          : []),
      ]
    : [
        {
          run: `parley serve${folderArg(dirname(resolve(ctx.cwd, files[0]!)), ctx.cwd)}`,
          why: 'show it to the reviewer',
        },
      ]
  if (sync?.length)
    next.unshift({
      run: `parley render ${shellArg(files[0]!)} --out ${shellArg(exported!)}`,
      why: 'write the export again from the JSON',
    })
  if (json)
    printJson(
      ctx,
      {
        command: 'check',
        files: results,
        warnings: results.flatMap((r) => r.warnings.map((w) => `${r.file}: ${w}`)),
        ...(sync ? { export: { file: exported, ok: !sync.length, problems: sync } } : {}),
        next,
      },
      bad.length
        ? {
            code: 'check-failed',
            message: `${bad.length} of ${results.length} document${results.length === 1 ? '' : 's'} failed`,
          }
        : sync?.length
          ? { code: 'export-stale', message: `${exported} does not match ${files[0]}` }
          : undefined,
    )
  else printHints(ctx, next)
  return bad.length || sync?.length ? EXIT.error : EXIT.ok
}
