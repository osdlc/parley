/**
 * parley schema — print the JSON Schema of a document or of one block type, or with `--md` the
 * field reference as markdown. Both are built from the same shapes `check` uses, with a line on
 * what each field means.
 *
 *   parley schema                # the whole document, every block type under $defs
 *   parley schema matrix         # one block type
 *   parley schema --answers      # the answers file
 *   parley schema --md           # the index: every part and block type, a line each
 *   parley schema matrix --md    # one section: fields, what the page shows, an example
 */
import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { answersSchema } from '../lib/answers-schema.ts'
import { noteConfig } from '../lib/extensions.ts'
import { hintsOn, printJson, usageError, type Hint } from '../lib/envelope.ts'
import { missingNotes } from '../lib/notes-source.ts'
import { BLOCK_ORDER, type BlockType, blockTypeSchema, documentSchema } from '../lib/reference.ts'
import { indexMarkdown, SECTION_NAMES, sectionMarkdown } from '../lib/reference-md.ts'

const cli = defineCli({
  name: 'parley schema',
  summary:
    'Print the JSON Schema of a document, of one block type, or with --answers of the answers file. With --md, print the field reference as markdown: no name prints the index of parts and block types, a name prints its section.',
  flags: {
    answers: { kind: 'boolean', help: 'print the JSON Schema of the answers file' },
    md: { kind: 'boolean', help: 'print markdown: the index, or one part or block type' },
    json: {
      kind: 'boolean',
      help: 'wrap the result in the JSON envelope, as `schema` or `markdown`',
    },
  },
  positionals: [{ name: 'block type or part' }],
})

/** `schema <type>` still works; it points to `block <type>`, which also shows fields and an example. */
function pointer(name: string | undefined): Hint | undefined {
  return name !== undefined && (BLOCK_ORDER as string[]).includes(name)
    ? { run: `parley block ${name}`, why: 'purpose, fields and a minimal example' }
    : undefined
}

export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'schema', parsed.message)
  noteConfig(ctx.cwd, ctx.env, ctx.io.stderr, ctx.cwd)
  const name = parsed.positionals[0]
  const json = parsed.values.json === true
  // stdout is data for a file or a pipe, so the pointer goes to stderr, as `also: <command>`.
  const done = (key: string, data: unknown, text: string): number => {
    const gone = missingNotes()
    if (gone)
      ctx.io.stderr(
        `parley schema: the field notes are missing, so descriptions are empty; they belong in ${gone}\n`,
      )
    const hint = pointer(name)
    const next = hint ? [hint] : []
    if (json) printJson(ctx, { command: 'schema', ...(name ? { name } : {}), [key]: data, next })
    else {
      ctx.io.stdout(text)
      if (hint && hintsOn(ctx)) ctx.io.stderr(`also: ${hint.run}\n`)
    }
    return EXIT.ok
  }
  if (parsed.values.answers) {
    if (parsed.values.md || name !== undefined)
      return usageError(ctx, argv, 'schema', '--answers takes no name and no --md')
    const schema = answersSchema()
    return done('schema', schema, `${JSON.stringify(schema, null, 2)}\n`)
  }
  if (parsed.values.md) {
    const text = name === undefined ? indexMarkdown() : sectionMarkdown(name)
    if (text === undefined)
      return usageError(
        ctx,
        argv,
        'schema',
        `unknown name "${name}"; use one of: ${SECTION_NAMES.join(', ')}`,
      )
    return done('markdown', text, text)
  }
  if (name !== undefined && !(BLOCK_ORDER as string[]).includes(name))
    return usageError(
      ctx,
      argv,
      'schema',
      `unknown block type "${name}"; use one of: ${BLOCK_ORDER.join(', ')}. Parts such as \`document\` print with --md.`,
    )
  const schema = name ? blockTypeSchema(name as BlockType) : documentSchema()
  return done('schema', schema, `${JSON.stringify(schema, null, 2)}\n`)
}
