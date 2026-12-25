/**
 * The field reference cannot drift from `check`. Shapes are tied to the types by `satisfies
 * ShapeOf<T>`, so a new field in a type must reach its shape; these tests make it reach the
 * reference too. They also hold every example to `check`, and the committed files to the generator.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'
import Ajv2020 from 'ajv/dist/2020.js'

import { BLOCK_TYPES, BLOCKS } from '../src/blocks/index.ts'
import type { Block, OperationsBlock } from '../src/blocks/types.ts'
import { checkFile } from '../src/commands/check.ts'
import { main as schemaMain } from '../src/commands/schema.ts'
import {
  BLOCK_ORDER,
  blockFields,
  type BlockType,
  documentSchema,
  type Field,
  LISTS,
  note,
  type PartName,
  partFields,
  blockTypeSchema,
} from '../src/lib/reference.ts'
import { BLOCK_NOTES, type Notes, PART_NOTES } from '../src/lib/reference-notes.ts'
import {
  blocksMarkdown,
  EXAMPLE_FILES,
  exampleDoc,
  indexMarkdown,
  PART_SECTIONS,
  SECTION_NAMES,
  sectionMarkdown,
  SMALLEST,
} from '../src/lib/reference-md.ts'

const EXAMPLES: Record<string, any> = Object.fromEntries(
  Object.values(BLOCKS).map((d) => [d.type, d.example]),
)
import { referenceFiles } from '../scripts/reference.ts'

const DOCS = join(import.meta.dirname, '..', 'docs', 'guide')
const PARTS = Object.keys(PART_NOTES) as PartName[]

function coverage(fields: Field[], notes: Record<string, string>, line: (p: string) => string) {
  const paths = fields.map((f) => f.path)
  return {
    unexplained: paths.filter((p) => !line(p)),
    stale: Object.keys(notes).filter((k) => !paths.includes(k)),
  }
}

describe('every field has a line, and every line a field', () => {
  for (const part of PARTS)
    test(`part ${part}`, () => {
      const notes = PART_NOTES[part].fields
      expect(PART_NOTES[part].about).not.toBe('')
      expect(coverage(partFields(part), notes, (p) => note(part, p, false))).toEqual({
        unexplained: [],
        stale: [],
      })
    })

  test('one entry per block type', () => {
    expect(Object.keys(BLOCK_NOTES).sort()).toEqual([...BLOCK_TYPES].sort())
    expect(([...BLOCK_ORDER] as string[]).sort()).toEqual([...BLOCK_TYPES].sort())
  })

  for (const type of BLOCK_TYPES as BlockType[])
    test(`block ${type}`, () => {
      const notes = BLOCK_NOTES[type as keyof typeof BLOCK_NOTES].fields
      expect(BLOCK_NOTES[type as keyof typeof BLOCK_NOTES].about).not.toBe('')
      expect(coverage(blockFields(type), notes, (p) => note(type, p, true))).toEqual({
        unexplained: [],
        stale: [],
      })
    })
})

describe('the lists in the reference', () => {
  test('every LISTS key names a list field of its part', () => {
    for (const [key, part] of Object.entries(LISTS)) {
      const at = key.lastIndexOf(':')
      const scope = key.slice(0, at)
      const fields = scope.startsWith('block:')
        ? blockFields(scope.slice('block:'.length) as BlockType)
        : partFields(scope as PartName)
      const field = fields.find((f) => f.path === key.slice(at + 1))
      expect(field?.part, key).toBe(part)
    }
  })
})

describe('allowed values come from the lists check reads', () => {
  const all: [string, Notes, Field[]][] = [
    ...PARTS.map((p): [string, Notes, Field[]] => [p, PART_NOTES[p], partFields(p)]),
    ...(BLOCK_TYPES as BlockType[]).map((t): [string, Notes, Field[]] => [
      t,
      BLOCK_NOTES[t as keyof typeof BLOCK_NOTES],
      blockFields(t),
    ]),
  ]

  test('each enum names a field, and its line names every value', () => {
    for (const [name, notes, fields] of all)
      for (const [path, values] of Object.entries(notes.enums ?? {})) {
        expect(
          fields.map((f) => f.path),
          `${name} ${path}`,
        ).toContain(path)
        for (const v of values) expect(notes.fields[path], `${name} ${path}`).toContain(`\`${v}\``)
      }
  })

  test('schema.json has an enum at every field that has a list', () => {
    const doc = documentSchema() as { $defs: Record<string, any> }
    const at = (def: any, path: string): any => {
      let node = def
      for (const k of path.split(/\[\]\.|\./))
        node = (node.properties ?? node.items?.properties)?.[k]
      return node
    }
    // A part and a block type can share a name (`question`), so the defs are named apart.
    const defs: [string, Notes][] = [
      ...PARTS.map((p): [string, Notes] => [p, PART_NOTES[p]]),
      ...(BLOCK_TYPES as BlockType[]).map((t): [string, Notes] => [
        `${t}-block`,
        BLOCK_NOTES[t as keyof typeof BLOCK_NOTES],
      ]),
    ]
    let checked = 0
    for (const [name, notes] of defs)
      for (const [path, values] of Object.entries(notes.enums ?? {})) {
        // The document is the schema's root, not one of its defs.
        const def = name === 'document' ? doc : doc.$defs[name]
        const node = at(def, path)
        // A record's list limits its values, so the enum sits on `additionalProperties`.
        const found = node?.enum ?? node?.additionalProperties?.enum
        expect(found, `${name} ${path}`).toEqual([...values])
        checked++
      }
    expect(checked).toBeGreaterThan(8)
  })
})

describe('the examples pass check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parley-reference-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  for (const f of EXAMPLE_FILES) {
    mkdirSync(join(dir, 'x'), { recursive: true })
    writeFileSync(join(dir, f), '')
  }
  const passes = (stem: string, doc: unknown) => {
    const path = join(dir, `${stem}.json`)
    writeFileSync(path, JSON.stringify(doc))
    return checkFile(path)
  }

  test('there is one per block type', () => {
    expect(Object.keys(EXAMPLES).sort()).toEqual([...BLOCK_TYPES].sort())
  })

  for (const [type, block] of Object.entries(EXAMPLES))
    test(type, () => {
      expect(passes('example', exampleDoc(block as Block))).toEqual({ errors: [], warnings: [] })
    })

  test('the smallest document is one prose block', () => {
    expect(SMALLEST.blocks.map((b) => b.type)).toEqual(['prose'])
    expect(passes(SMALLEST.id, SMALLEST)).toEqual({ errors: [], warnings: [] })
  })
})

describe('the reference', () => {
  const md = blocksMarkdown()

  test('a single section has no in-page anchor links', () => {
    for (const name of SECTION_NAMES) expect(sectionMarkdown(name)).not.toContain('](#')
  })

  test('has a section for every block type, with its example', () => {
    for (const type of BLOCK_TYPES) {
      expect(md).toContain(`### ${type} block`)
      expect(md).toContain(`"type": "${type}"`)
    }
  })

  test('lists every field of every block type', () => {
    for (const type of BLOCK_TYPES as BlockType[])
      for (const f of blockFields(type)) expect(md).toContain(`| \`${f.path}\` |`)
  })

  test('docs/guide/blocks.md and docs/guide/schema.json are current; run npm run bundle', async () => {
    for (const [name, text] of await referenceFiles(DOCS))
      expect(readFileSync(join(DOCS, name), 'utf8')).toBe(text)
  })
})

describe('the schema', () => {
  const schema = documentSchema() as {
    required: string[]
    $defs: Record<string, { required: string[]; properties: Record<string, unknown> }>
  }

  test('names the required fields of the document and of each block type', () => {
    expect(schema.required).toEqual(['id', 'title', 'created', 'blocks'])
    expect(schema.$defs['matrix-block']!.required).toEqual(['id', 'type', 'rows', 'columns'])
    expect(schema.$defs['question']!.required).toEqual(['id', 'prompt', 'kind'])
  })

  test('each example holds every field its block type requires', () => {
    for (const [type, block] of Object.entries(EXAMPLES))
      for (const k of schema.$defs[`${type}-block`]!.required) expect(block).toHaveProperty(k)
  })
})

describe('schema.json in a JSON Schema validator', () => {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true })
  const validate = ajv.compile(documentSchema())

  test('every example document is valid', () => {
    for (const block of Object.values(EXAMPLES)) {
      expect(validate(exampleDoc(block as Block)), JSON.stringify(validate.errors)).toBe(true)
    }
    expect(validate(SMALLEST)).toBe(true)
  })

  test('each block type schema accepts its example and rejects the others', () => {
    for (const type of BLOCK_ORDER) {
      const one = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(
        blockTypeSchema(type),
      )
      expect(one(EXAMPLES[type]), type).toBe(true)
      expect(one({ ...EXAMPLES[type], id: undefined }), type).toBe(false)
    }
  })

  test('rejects a missing field, an unknown block type and a value outside its list', () => {
    const doc = exampleDoc(EXAMPLES.operations as Block)
    expect(validate({ ...doc, blocks: [] })).toBe(false)
    expect(validate({ ...doc, blocks: [{ id: 'a', type: 'nope' }] })).toBe(false)
    const ops = EXAMPLES.operations as unknown as OperationsBlock
    const huge = { ...ops, operations: [{ ...ops.operations[0], risk: 'huge' }] }
    expect(validate({ ...doc, blocks: [huge] })).toBe(false)
  })

  test('a bad field reports errors for its own block type only', () => {
    const doc = exampleDoc({ id: 'p', type: 'prose' } as Block)
    expect(validate(doc)).toBe(false)
    const where = (validate.errors ?? []).map((e) => e.instancePath)
    const messages = JSON.stringify(validate.errors)
    expect(messages).toContain("'text'")
    for (const other of ['src', 'alt', 'rows', 'steps'])
      expect(messages).not.toContain(`'${other}'`)
    // Every error sits at the bad block, not at a field of another block type.
    expect(where.length).toBeGreaterThan(0)
    for (const w of where) expect(w, w).toMatch(/^\/blocks\/0(\/|$)/)
  })

  test('a bad annotated-text anchor reports its own kind only', () => {
    const block = {
      id: 'q',
      type: 'annotated-text',
      text: 'a',
      steps: [
        { id: 's', title: 't', summary: 's', detail: 'd', anchor: { type: 'TextQuoteSelector' } },
      ],
    }
    expect(validate({ ...exampleDoc(block as unknown as Block) })).toBe(false)
    const messages = JSON.stringify(validate.errors)
    expect(messages).toContain("'exact'")
    expect(messages).not.toContain("'start'")
  })
})

describe('the source schema agrees with check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parley-source-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const at = (line: number, character = 0) => ({ line, character })
  const range = { start: at(0), end: at(1, 2) }
  const cases: [string, unknown][] = [
    ['a location', { uri: 'a.ts' }],
    ['a list', [{ uri: 'a.ts' }, { uri: 'b.ts', range }]],
    ['an empty list', []],
    ['a range', { uri: 'a.ts', range }],
    ['no uri', {}],
    ['an empty uri', { uri: '' }],
    ['a number uri', { uri: 5 }],
    ['a string', 'a.ts'],
    ['null', null],
    ['a bad item in a list', [{ uri: 'a.ts' }, {}]],
    ['a negative line', { uri: 'a.ts', range: { start: at(-1), end: at(1) } }],
    ['a negative character', { uri: 'a.ts', range: { start: at(0, -1), end: at(1) } }],
    ['a fractional line', { uri: 'a.ts', range: { start: at(0.5), end: at(1) } }],
    ['no end', { uri: 'a.ts', range: { start: at(0) } }],
    ['a range that is not an object', { uri: 'a.ts', range: 'x' }],
  ]
  const source = new Ajv2020({ strict: true, allowUnionTypes: true }).compile({
    ...(documentSchema() as { $defs: Record<string, object> }).$defs['source'],
    $schema: 'https://json-schema.org/draft/2020-12/schema',
  })
  for (const [name, value] of cases)
    test(name, () => {
      const path = join(dir, 'example.json')
      writeFileSync(
        path,
        JSON.stringify(exampleDoc({ id: 'p', type: 'prose', text: 't', source: value } as Block)),
      )
      expect(source(value)).toBe(checkFile(path).errors.length === 0)
    })
})

function cli(): { ctx: CliContext; out: () => string; err: () => string } {
  let out = ''
  let err = ''
  const ctx = {
    cwd: process.cwd(),
    env: {},
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
  } as unknown as CliContext
  return { ctx, out: () => out, err: () => err }
}

describe('parley schema', () => {
  test('prints one block type', async () => {
    const run = cli()
    expect(await schemaMain(['matrix'], run.ctx)).toBe(0)
    const s = JSON.parse(run.out()) as { title: string; properties: Record<string, unknown> }
    expect(s.title).toBe('matrix block')
    expect(Object.keys(s.properties)).toEqual(
      expect.arrayContaining(['rows', 'columns', 'cells', 'default']),
    )
  })

  test('prints the document with no argument', async () => {
    const run = cli()
    expect(await schemaMain([], run.ctx)).toBe(0)
    expect(JSON.parse(run.out())).toEqual(JSON.parse(JSON.stringify(documentSchema())))
  })

  test('names the block types for an unknown one', async () => {
    const run = cli()
    expect(await schemaMain(['nope'], run.ctx)).toBe(2)
    expect(run.err()).toContain('unknown block type "nope"; use one of: prose,')
  })
})

describe('parley schema --md', () => {
  const page = readFileSync(join(DOCS, 'blocks.md'), 'utf8')
  const md = async (args: string[]) => {
    const run = cli()
    const code = await schemaMain([...args, '--md'], run.ctx)
    return { code, out: run.out(), err: run.err() }
  }

  test('names every part and block type once', () => {
    expect(new Set(SECTION_NAMES).size).toBe(SECTION_NAMES.length)
  })

  for (const name of SECTION_NAMES)
    test(`${name} prints its section of docs/guide/blocks.md`, async () => {
      const { code, out } = await md([name])
      expect(code).toBe(0)
      expect(out.startsWith('## ') || out.startsWith('### ')).toBe(true)
      expect(page).toContain(`\n\n${sectionMarkdown(name, true)}`)
    })

  test('the sections, in order, are the whole page after its opening', () => {
    const body = [...PART_SECTIONS.slice(0, 2), ...BLOCK_ORDER, ...PART_SECTIONS.slice(2)]
      .map((n) => sectionMarkdown(n, true)!)
      .join('\n')
    expect(page.endsWith(`\n\n${body}`)).toBe(true)
  })

  test('with no name prints an index of every part and block type', async () => {
    const { code, out } = await md([])
    expect(code).toBe(0)
    expect(out).toBe(indexMarkdown())
    for (const name of SECTION_NAMES) expect(out).toContain(`\n- \`${name}\``)
    expect(out).toContain('schema <name> --md')
  })

  test('an unknown name fails with exit 2 and lists the names', async () => {
    const { code, out, err } = await md(['nope'])
    expect(code).toBe(2)
    expect(out).toBe('')
    expect(err).toContain(`unknown name "nope"; use one of: ${SECTION_NAMES.join(', ')}`)
  })

  describe('the example in each block section passes check', () => {
    const dir = mkdtempSync(join(tmpdir(), 'parley-schema-md-'))
    afterAll(() => rmSync(dir, { recursive: true, force: true }))
    mkdirSync(join(dir, 'x'), { recursive: true })
    for (const f of EXAMPLE_FILES) writeFileSync(join(dir, f), '')
    for (const type of BLOCK_ORDER)
      test(type, async () => {
        const fences = [...(await md([type])).out.matchAll(/```json\n([\s\S]*?)\n```/g)]
        const block = JSON.parse(fences[0]![1]!) as Block
        const path = join(dir, 'example.json')
        writeFileSync(path, JSON.stringify(exampleDoc(block)))
        expect(checkFile(path)).toEqual({ errors: [], warnings: [] })
      })
  })
})
