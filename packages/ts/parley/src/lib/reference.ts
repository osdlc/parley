/**
 * The field reference: a plain line for every field a document can hold, read against the shapes
 * `check` uses. `parley schema`, its `--md` sections (`reference-md.ts`) and the generated
 * `docs/guide/blocks.md` and `docs/guide/schema.json` are built from it. A test fails when a shape has a field
 * with no line here, or a line names a field no shape has, so the field list cannot drift from
 * `check`. Allowed values come from the lists `check` reads.
 */
import { schemaComment, schemaId } from './answers-schema.ts'
import { BLOCK_ORDER, BLOCKS } from '../blocks/registry.ts'
import { BLOCK, DOC } from './compose.ts'
import type { Shape, Spec } from './guard.ts'
import { SHOT, STORY_REF } from './media.ts'
import { OPTION, QUESTION } from './question.ts'
import { enumTables, loadNotes } from './notes-source.ts'
import type { PartName } from './reference-notes.ts'

export type { PartName }
export { BLOCK_ORDER }
export type BlockType = string

/** One field of a part or a block, flattened: `cells[].state`. */
export interface Field {
  path: string
  type: string
  required: boolean
  /** The case of a tagged object this field belongs to; it is required only for that case. */
  when?: string | undefined
  /** The shared part the field holds, when it holds one. */
  part?: PartName | undefined
}

/** The shared parts, by the shape that declares them. */
const SHARED: Record<PartName, Shape> = {
  document: DOC,
  block: BLOCK,
  question: QUESTION,
  option: OPTION,
  story: STORY_REF,
  shot: SHOT,
}

/** Lists the shapes leave as plain objects, because `check` reads their items on its own. */
export const LISTS: Record<string, PartName> = {
  'document:questions': 'question',
  'question:options': 'option',
  'document:blocks': 'block',
  'block:question:questions': 'question',
}

/** Block fields the shapes call `number` that `check` takes only as whole numbers from 1, by `type:field`. */
const COUNTS = new Set(['diff:pr'])

/** How each part is named in running text: one, many, and as a heading. */
export const PART_TITLES: Record<PartName, [one: string, many: string, heading: string]> = {
  document: ['document', 'documents', 'Document'],
  block: ['block', 'blocks', 'Block'],
  question: ['question', 'questions', 'Question'],
  option: ['option', 'options', 'Option'],
  story: ['story', 'stories', 'Story'],
  shot: ['shot', 'shots', 'Shot'],
}

function sharedPart(spec: Spec): PartName | undefined {
  if (typeof spec !== 'object' || !('shape' in spec)) return undefined
  return (Object.keys(SHARED) as PartName[]).find((p) => SHARED[p] === spec.shape)
}

function typeText(spec: Spec, many = false): string {
  if (typeof spec === 'string') {
    const one = {
      string: 'string',
      number: 'number',
      boolean: 'boolean',
      scalar: 'string, number or boolean',
      object: 'object',
      any: 'any',
    }[spec]
    return many ? (spec === 'scalar' ? 'strings, numbers or booleans' : `${one}s`) : one
  }
  if ('list' in spec) return `list of ${typeText(spec.list, true)}`
  if ('either' in spec)
    return `${typeText(spec.either[0], many)} or ${typeText(spec.either[1], many)}`
  if ('record' in spec) return `object of ${typeText(spec.record, true)}`
  const part = sharedPart(spec)
  if (part) return PART_TITLES[part][many ? 1 : 0]
  return many ? 'objects' : 'object'
}

/** The object shapes a spec holds, to list their fields under it. Shared parts are not walked. */
function inner(spec: Spec): Shape[] {
  if (typeof spec === 'string' || 'record' in spec || sharedPart(spec)) return []
  if ('shape' in spec) return [spec.shape]
  if ('list' in spec) return inner(spec.list)
  if ('either' in spec) return [...inner(spec.either[0]), ...inner(spec.either[1])]
  return []
}

function walk(shape: Shape, base: string, scope: string, out: Field[]) {
  for (const [key, spec] of Object.entries(shape)) {
    const path = `${base}${key.replace(/\?$/, '')}`
    const listed = LISTS[`${scope}:${path}`]
    const part = listed ?? sharedPart(spec) ?? fromEither(spec)
    out.push({
      path,
      type: listed
        ? `list of ${PART_TITLES[listed][1]}`
        : (path === 'source' || path.endsWith('.source')) && spec === 'any'
          ? 'source or list of sources'
          : typeText(spec),
      required: !key.endsWith('?'),
      part,
    })
    if (typeof spec === 'object' && 'tagged' in spec) {
      const cases = Object.keys(spec.cases)
      out.push({
        path: `${path}.${spec.tagged}`,
        type: cases.map((c) => `\`${c}\``).join(' or '),
        required: true,
      })
      const seen = new Set(out.map((f) => f.path))
      for (const c of cases) {
        const fields: Field[] = []
        walk(spec.cases[c]!, `${path}.`, scope, fields)
        for (const f of fields) {
          if (seen.has(f.path)) continue
          seen.add(f.path)
          // A case field is required only with its case; the table says so.
          out.push(f.required ? { ...f, required: false, when: c } : f)
        }
      }
      continue
    }
    const sep = typeof spec === 'object' && 'list' in spec ? '[].' : '.'
    for (const s of inner(spec)) walk(s, `${path}${sep}`, scope, out)
  }
}

function fromEither(spec: Spec): PartName | undefined {
  if (typeof spec !== 'object') return undefined
  if ('list' in spec) return fromEither(spec.list)
  if ('either' in spec) return sharedPart(spec.either[0]) ?? sharedPart(spec.either[1])
  return undefined
}

/** A shared part's fields. */
export function partFields(part: PartName): Field[] {
  const out: Field[] = []
  walk(SHARED[part], '', part, out)
  return out
}

/** A block type's own fields: everything beside `id`, `type`, `title` and `source`. */
export function blockFields(type: BlockType): Field[] {
  const out: Field[] = []
  walk(BLOCKS[type]!.shape, '', `block:${type}`, out)
  return out
}

/** The default line for an `id` or `source` deeper than the top of a part. */
function fallback(path: string): string | undefined {
  if (path.endsWith('.id')) return 'Unique id across the document. Keep it when you revise.'
  if (path.endsWith('.source')) return 'Where this lives in code. See {source}.'
  return undefined
}

/** The notes a block carries in its definition (one registered from outside). */
const ownNotes = (type: string) => (Object.hasOwn(BLOCKS, type) ? BLOCKS[type]!.notes : undefined)

/**
 * The notes of a part or a block; empty when the notes file is missing (`notes-source.ts`). A
 * block that carries its own `notes` (one registered from outside) uses them.
 */
function notesOf(
  scope: PartName | BlockType,
  isBlock: boolean,
): { about: string; fields: Record<string, string> } {
  const own = isBlock ? ownNotes(scope) : undefined
  if (own) return own
  const tables = loadNotes()
  return (
    (isBlock ? tables?.BLOCK_NOTES[scope] : tables?.PART_NOTES[scope]) ?? { about: '', fields: {} }
  )
}

/** The line for one field, or `''` when the reference has none. */
export function note(scope: PartName | BlockType, path: string, isBlock: boolean): string {
  const notes = notesOf(scope, isBlock).fields
  return (Object.hasOwn(notes, path) ? notes[path] : fallback(path)) ?? ''
}

/** The values a part's or block's fields may take, by path. */
export function enumsOf(
  scope: PartName | BlockType,
  isBlock: boolean,
): Record<string, readonly string[]> {
  const own = isBlock ? ownNotes(scope) : undefined
  if (own) return own.enums ?? {}
  const tables = enumTables()
  return (isBlock ? tables.BLOCK[scope] : tables.PART[scope]) ?? {}
}

/** What a part or a block is, in a line. */
export function about(scope: PartName | BlockType, isBlock: boolean): string {
  return notesOf(scope, isBlock).about
}

// ---------------------------------------------------------------- JSON Schema

type Json = Record<string, unknown>

/** What a schema needs besides the shape: the line for a path, and the values a path may take. */
interface Ctx {
  describe: (path: string) => string
  enums: Record<string, readonly string[]>
}

const ref = (name: string): Json => ({ $ref: `#/$defs/${name}` })
const blockDef = (type: BlockType) => `${type}-block`

/** A line as plain text: links to the reference's own sections and backticks dropped. */
const plain = (s: string) =>
  s
    .replace(/ See \[[^\]]+\]\(#[^)]*\)\./g, '')
    .replace(/ See \{source\}\./g, '')
    .replaceAll('`', '')

/**
 * One schema per case of a value tagged by `tag`. Each case applies on its own `if`, so a bad field
 * is reported against its own case only. An unknown tag fails the `enum`.
 */
function byTag(tag: string, cases: Record<string, Json>): Json {
  return {
    properties: { [tag]: { enum: Object.keys(cases) } },
    required: [tag],
    allOf: Object.entries(cases).map(([name, schema]) => ({
      if: { properties: { [tag]: { const: name } }, required: [tag] },
      // JSON Schema's own keyword, not a promise.
      // oxlint-disable-next-line unicorn/no-thenable
      then: schema,
    })),
  }
}

/** The list schemas `LISTS` names for one scope, by field. */
function listed(scope: string): Record<string, Json> {
  const out: Record<string, Json> = {}
  for (const [key, part] of Object.entries(LISTS)) {
    if (!key.startsWith(`${scope}:`)) continue
    const items =
      part === 'block'
        ? {
            type: 'object',
            ...byTag('type', Object.fromEntries(BLOCK_ORDER.map((t) => [t, ref(blockDef(t))]))),
          }
        : ref(part)
    out[key.slice(scope.length + 1)] = { type: 'array', minItems: part === 'block' ? 1 : 0, items }
  }
  return out
}

/** `base` is the path prefix of the fields inside `spec`: `cells[].` for a list of objects. */
function specSchema(spec: Spec, required: boolean, ctx: Ctx, base: string): Json {
  if (spec === 'string') return required ? { type: 'string', minLength: 1 } : { type: 'string' }
  if (spec === 'number' || spec === 'boolean') return { type: spec }
  if (spec === 'scalar') return { type: ['string', 'number', 'boolean'] }
  if (spec === 'object') return { type: 'object' }
  if (spec === 'any') return {}
  if ('list' in spec) return { type: 'array', items: specSchema(spec.list, true, ctx, base) }
  if ('either' in spec) return { anyOf: spec.either.map((s) => specSchema(s, required, ctx, base)) }
  if ('record' in spec)
    return { type: 'object', additionalProperties: specSchema(spec.record, true, ctx, base) }
  if ('tagged' in spec)
    return {
      type: 'object',
      ...byTag(
        spec.tagged,
        Object.fromEntries(
          Object.entries(spec.cases).map(([tag, shape]) => [
            tag,
            objectSchema({ [spec.tagged]: 'string', ...shape }, ctx, base, {
              [spec.tagged]: { const: tag },
            }),
          ]),
        ),
      ),
    }
  const part = sharedPart(spec)
  return part ? ref(part) : objectSchema(spec.shape, ctx, base)
}

/**
 * An object schema for `shape`. Unknown keys are allowed: `check` warns on them, it does not fail.
 * `ctx.describe` gives the line for a path and `ctx.enums` the values it takes; `fixed` replaces a
 * property's schema.
 */
function objectSchema(
  shape: Shape,
  ctx: Ctx,
  base: string,
  fixed: Record<string, Json> = {},
): Json {
  const properties: Record<string, Json> = {}
  const required: string[] = []
  for (const [key, spec] of Object.entries(shape)) {
    const name = key.replace(/\?$/, '')
    const path = `${base}${name}`
    const req = !key.endsWith('?')
    if (req) required.push(name)
    const sep = typeof spec === 'object' && 'list' in spec ? '[].' : '.'
    const values = Object.hasOwn(ctx.enums, path) ? { enum: [...ctx.enums[path]!] } : {}
    // On a record the list limits the values, not the object.
    const isRecord = typeof spec === 'object' && 'record' in spec
    const s =
      fixed[name] ??
      (name === 'source' && spec === 'any'
        ? ref('source')
        : isRecord && values.enum
          ? {
              type: 'object',
              additionalProperties: { type: 'string', ...values },
            }
          : { ...specSchema(spec, req, ctx, `${path}${sep}`), ...values })
    const text = ctx.describe(path)
    properties[name] = text ? { description: plain(text), ...s } : s
  }
  return { type: 'object', properties, required }
}

function partSchema(part: PartName): Json {
  const ctx: Ctx = { describe: (p) => note(part, p, false), enums: enumsOf(part, false) }
  const s = objectSchema(SHARED[part], ctx, '', listed(part))
  return { description: plain(about(part, false)), ...s }
}

/** The schema of one block type: the fields every block has, then its own. */
function blockSchema(type: BlockType): Json {
  const ctx: Ctx = {
    describe: (p) => note(type, p, true) || note('block', p, false),
    enums: enumsOf(type, true),
  }
  const counts = [...COUNTS].filter((k) => k.startsWith(`${type}:`))
  const s = objectSchema({ ...BLOCK, ...BLOCKS[type]!.shape }, ctx, '', {
    ...listed(`block:${type}`),
    ...Object.fromEntries(
      counts.map((k) => [k.slice(type.length + 1), { type: 'integer', minimum: 1 }]),
    ),
    type: { const: type },
  })
  return { title: `${type} block`, description: plain(about(type, true)), ...s }
}

/** Where a thing lives in code: an LSP Location, zero-based, end exclusive. */
const POSITION: Json = {
  type: 'object',
  properties: { line: { type: 'integer', minimum: 0 }, character: { type: 'integer', minimum: 0 } },
  required: ['line', 'character'],
}
const LOCATION: Json = {
  type: 'object',
  properties: {
    uri: {
      description: 'A path from the repository root, or a file:// URI.',
      type: 'string',
      minLength: 1,
    },
    range: {
      description: 'Zero-based lines and characters, end exclusive.',
      type: 'object',
      properties: { start: POSITION, end: POSITION },
      required: ['start', 'end'],
    },
  },
  required: ['uri'],
}

function defs(): Json {
  return {
    question: partSchema('question'),
    option: partSchema('option'),
    story: partSchema('story'),
    shot: partSchema('shot'),
    source: {
      description: 'Where a thing lives in code: one location or a list of them.',
      anyOf: [LOCATION, { type: 'array', items: LOCATION }],
    },
  }
}

const DIALECT = 'https://json-schema.org/draft/2020-12/schema'

/** The JSON Schema of a whole document, every block type under `$defs`. */
export function documentSchema(): Json {
  return {
    $schema: DIALECT,
    $id: schemaId('document'),
    $comment: schemaComment(),
    title: 'parley document',
    ...partSchema('document'),
    $defs: {
      ...defs(),
      ...Object.fromEntries(BLOCK_ORDER.map((t) => [blockDef(t), blockSchema(t)])),
    },
  }
}

/** The JSON Schema of one block type, with the shared parts it may hold under `$defs`. */
export function blockTypeSchema(type: BlockType): Json {
  return { $schema: DIALECT, ...blockSchema(type), $defs: defs() }
}
