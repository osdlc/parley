/**
 * parley block <type> — one block type: its category and tags, what it shows, its fields (one line
 * each) and a compact minimal example that passes `check`. `--field <path>` explains one field, one
 * level at a time; `--example` prints the full example;
 * `--schema` prints the type's JSON Schema. Read from the block catalogue and the field reference.
 *
 *   parley block table
 *   parley block table --field columns
 *   parley block table --schema
 */
import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { noteConfig } from '../lib/extensions.ts'
import { CATALOGUE, type BlockType, candidates, isType, typeNames } from '../lib/catalogue.ts'
import {
  columns,
  type Hint,
  printHints,
  printJson,
  unknownName,
  usageError,
} from '../lib/envelope.ts'
import { missingNotes } from '../lib/notes-source.ts'
import { blockFields, blockTypeSchema, enumsOf, type Field, note } from '../lib/reference.ts'
import { exampleOf, exampleQuestionsOf } from '../lib/reference-md.ts'

const cli = defineCli({
  name: 'parley block',
  summary:
    'Show one block type: what it is for, its fields and a minimal example. `--field <path>` explains one field; `--schema` prints its JSON Schema.',
  flags: {
    field: { kind: 'string', valueName: 'path', help: 'one field in full: type, required, values' },
    schema: { kind: 'boolean', help: 'print the type JSON Schema' },
    example: { kind: 'boolean', help: 'print the full example as JSON, to copy' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [{ name: 'type', required: true }],
})

/** The JSON key that says the notes file is missing; empty when it is there. */
const gone = (): { notesMissing?: string } => {
  const path = missingNotes()
  return path ? { notesMissing: path } : {}
}

/** The first sentence of a field's line. */
const firstSentence = (s: string): string => s.replace(/\s+/g, ' ').split(/(?<=\.)\s/)[0]!

const topLevel = (f: Field): boolean => !f.path.includes('.') && !f.path.includes('[]')

const row = (f: Field, meaning: string) => ({
  path: f.path,
  type: f.type,
  required: f.required,
  meaning,
})

/** A field's path as typed: `cells.state` means `cells[].state`. */
const normal = (p: string): string => p.replaceAll('[]', '')

function show(ctx: CliContext, json: boolean, type: BlockType): number {
  const e = CATALOGUE[type]!
  const fields = blockFields(type).filter(topLevel)
  const example = exampleOf(type)
  const questions = exampleQuestionsOf(type)
  const lead = fields.find((f) => f.type.startsWith('list')) ?? fields.find((f) => f.required)
  const next: Hint[] = [
    ...(lead
      ? [
          {
            run: `parley block ${type} --field ${lead.path}`,
            why: `the ${lead.path} field in full`,
          },
        ]
      : []),
    { run: `parley block ${type} --example`, why: 'the full example, to copy' },
    { run: `parley block ${type} --schema`, why: 'the JSON Schema' },
  ]
  if (json) {
    printJson(ctx, {
      command: 'block',
      type,
      category: e.category,
      tags: e.tags,
      summary: e.summary,
      fields: fields.map((f) => row(f, note(type, f.path, true))),
      example,
      ...(questions ? { questions } : {}),
      ...gone(),
      next,
    })
    return EXIT.ok
  }
  const table = fields.length
    ? columns(
        fields.map((f) => [
          f.path,
          f.type,
          f.required ? 'yes' : '',
          firstSentence(note(type, f.path, true)),
        ]),
      ).map((l) => `  ${l}`)
    : ['  (none beyond id, type, title and source)']
  ctx.io.stdout(
    [
      `${type} · ${e.category} · tags: ${e.tags.join(', ')}`,
      e.summary,
      'fields (every block also takes id, title and source)',
      ...table,
      'example',
      `  ${JSON.stringify(example)}`,
      ...(questions
        ? ['its question is defined in the document `questions`', `  ${JSON.stringify(questions)}`]
        : []),
    ].join('\n') + '\n',
  )
  printHints(ctx, next)
  return EXIT.ok
}

/** The fields directly under `path`: one level, not their own children. */
function childrenOf(all: Field[], path: string): Field[] {
  return all.filter((x) => {
    const rest = x.path.startsWith(`${path}[].`)
      ? x.path.slice(path.length + 3)
      : x.path.startsWith(`${path}.`)
        ? x.path.slice(path.length + 1)
        : undefined
    return rest !== undefined && !rest.includes('.') && !rest.includes('[]')
  })
}

function oneField(ctx: CliContext, json: boolean, type: BlockType, asked: string): number {
  const all = blockFields(type)
  const path = normal(asked)
  const f = all.find((x) => normal(x.path) === path)
  if (!f)
    return unknownName(
      ctx,
      json,
      'block',
      {
        code: 'unknown-field',
        message: `block "${type}" has no field "${asked}"; top-level fields: ${all
          .filter(topLevel)
          .map((x) => x.path)
          .join(', ')}`,
        candidates: candidates(
          asked,
          all.filter(topLevel).map((x) => x.path),
        ),
      },
      (c) => `parley block ${type} --field ${c}`,
      { run: `parley block ${type}`, why: 'the fields' },
    )
  const allowed = enumsOf(type, true)[f.path]
  const children = childrenOf(all, f.path)
  const names = children.map((c) => c.path.slice(c.path.lastIndexOf('.') + 1))
  // The next step down is the first child that has fields of its own.
  const deeper = children.findIndex((c) => childrenOf(all, c.path).length)
  const next: Hint[] = [
    ...(deeper >= 0
      ? [
          {
            run: `parley block ${type} --field ${normal(f.path)}.${names[deeper]}`,
            why: `the ${names[deeper]} field`,
          },
        ]
      : []),
    { run: `parley block ${type} --schema`, why: 'the JSON Schema' },
  ]
  const meaning = note(type, f.path, true)
  if (json) {
    printJson(ctx, {
      command: 'block',
      type,
      field: {
        ...row(f, meaning),
        ...(f.when ? { when: f.when } : {}),
        ...(allowed ? { allowed } : {}),
        children: names,
      },
      ...gone(),
      next,
    })
    return EXIT.ok
  }
  const lines = [
    `${type}.${f.path} · ${f.type} · ${f.when ? `required with ${f.when}` : f.required ? 'required' : 'optional'}`,
    meaning,
    ...(allowed ? [`allowed: ${allowed.join(', ')}`] : []),
    ...(names.length ? [`inside it: ${names.join(', ')}`] : []),
  ].filter((l) => l !== '')
  ctx.io.stdout(`${lines.join('\n')}\n`)
  printHints(ctx, next)
  return EXIT.ok
}

export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'block', parsed.message)
  noteConfig(ctx.cwd, ctx.env, ctx.io.stderr, ctx.cwd)
  const json = parsed.values.json === true
  const type = parsed.positionals[0] as string
  const { field, schema, example } = parsed.values
  if ([field !== undefined, schema === true, example === true].filter(Boolean).length > 1)
    return usageError(ctx, argv, 'block', 'give one of --field, --schema and --example')
  if (!isType(type))
    return unknownName(
      ctx,
      json,
      'block',
      {
        code: 'unknown-type',
        message: `no block type "${type}"; types: ${typeNames.join(', ')}`,
        candidates: candidates(type, typeNames),
      },
      (t) => `parley block ${t}`,
      { run: 'parley blocks', why: 'the categories' },
    )
  const path = missingNotes()
  if (path && example !== true)
    ctx.io.stderr(
      `parley block: the field notes are missing, so fields show without them; they belong in ${path}\n`,
    )
  if (field !== undefined) return oneField(ctx, json, type, field)
  if (schema === true || example === true) {
    const next: Hint[] = [{ run: `parley block ${type}`, why: 'purpose, fields and an example' }]
    const data = schema === true ? blockTypeSchema(type) : exampleOf(type)
    if (json)
      printJson(ctx, { command: 'block', type, [schema ? 'schema' : 'example']: data, next })
    else {
      // stdout is data for a file or a pipe, so the hint goes to stderr.
      ctx.io.stdout(`${JSON.stringify(data, null, 2)}\n`)
      printHints(ctx, next, 'stderr')
    }
    return EXIT.ok
  }
  return show(ctx, json, type)
}
