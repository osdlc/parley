/**
 * parley blocks — what a document can hold. With no argument, the categories and their types; with
 * a category, its types; `search <text | tag:<name>>` (or `--tag <name>`), the types that match.
 * Read from the block catalogue, so a new block shows here with no extra step.
 *
 *   parley blocks
 *   parley blocks data
 *   parley blocks search tag:sql
 */
import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { noteConfig } from '../lib/extensions.ts'
import {
  CATALOGUE,
  CATEGORIES,
  type Category,
  candidates,
  categoryNames,
  isCategory,
  isTag,
  search,
  type Tag,
  TAGS,
  typesIn,
} from '../lib/catalogue.ts'
import {
  columns,
  fail,
  type Hint,
  printHints,
  printJson,
  unknownName,
  usageError,
} from '../lib/envelope.ts'

const cli = defineCli({
  name: 'parley blocks',
  summary:
    'List the block types a document can hold. No argument: the categories. A category name: its types. `search <text>` or `search tag:<name>`: the types that match.',
  flags: {
    tag: { kind: 'string', valueName: 'name', help: 'with search: only types with this tag' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [{ name: 'category | search', variadic: true }],
})

function categories(ctx: CliContext, json: boolean): number {
  const next: Hint[] = [
    { run: `parley blocks ${categoryNames[0]}`, why: 'the types in one category' },
    { run: 'parley blocks search tag:sql', why: 'types by tag' },
  ]
  if (json) {
    printJson(ctx, {
      command: 'blocks',
      categories: categoryNames.map((name) => ({
        name,
        description: CATEGORIES[name],
        types: typesIn(name),
      })),
      tags: TAGS,
      next,
    })
    return EXIT.ok
  }
  ctx.io.stdout(columns(categoryNames.map((n) => [n, typesIn(n).join(', ')])).join('\n') + '\n')
  printHints(ctx, next)
  return EXIT.ok
}

function oneCategory(ctx: CliContext, json: boolean, category: Category): number {
  const types = typesIn(category)
  const next: Hint[] = [
    { run: `parley block ${types[0]}`, why: 'purpose, fields and a minimal example' },
  ]
  if (json) {
    printJson(ctx, {
      command: 'blocks',
      category,
      description: CATEGORIES[category],
      types: types.map((type) => ({
        type,
        summary: CATALOGUE[type]!.summary,
        tags: CATALOGUE[type]!.tags,
      })),
      next,
    })
    return EXIT.ok
  }
  ctx.io.stdout(
    `${category}: ${CATEGORIES[category]}\n` +
      columns(types.map((t) => [t, CATALOGUE[t]!.summary])).join('\n') +
      '\n',
  )
  printHints(ctx, next)
  return EXIT.ok
}

function searchTypes(ctx: CliContext, json: boolean, words: string[], flagTag?: string): number {
  // `tag:<name>` words and `--tag` both name a tag; at most one tag filters.
  const tags = [...(flagTag ? [flagTag] : []), ...words.filter((w) => w.startsWith('tag:'))]
  const text = words.filter((w) => !w.startsWith('tag:')).join(' ')
  const name = tags[0]?.replace(/^tag:/, '')
  const query = [...(text ? [text] : []), ...(name ? [`tag:${name}`] : [])].join(' ')
  if (tags.length > 1)
    return fail(ctx, json, 'blocks', {
      code: 'one-tag',
      message: 'search takes one tag; give tag:<name> or --tag <name> once',
    })
  if (name !== undefined && !isTag(name)) {
    const near = candidates(name, TAGS).slice(0, 3)
    return unknownName(
      ctx,
      json,
      'blocks',
      {
        code: 'unknown-tag',
        message: `no tag "${name}"${near.length ? `; did you mean: ${near.join(', ')}` : ''}. \`parley blocks --json\` lists every tag`,
        candidates: near,
      },
      (t) => `parley blocks search --tag ${t}`,
      { run: 'parley blocks', why: 'the categories' },
    )
  }
  const hits = search(text, name as Tag | undefined)
  const next: Hint[] = hits.length
    ? [{ run: `parley block ${hits[0]!.type}`, why: 'purpose, fields and a minimal example' }]
    : [{ run: 'parley blocks', why: 'the categories' }]
  if (json) {
    printJson(ctx, {
      command: 'blocks',
      query,
      results: hits.map(({ type }) => ({
        type,
        category: CATALOGUE[type]!.category,
        summary: CATALOGUE[type]!.summary,
        tags: CATALOGUE[type]!.tags,
      })),
      next,
    })
    return EXIT.ok
  }
  if (!hits.length) ctx.io.stdout(`no block type matches "${query}"\n`)
  else
    ctx.io.stdout(
      columns(
        hits.map(({ type }) => [type, CATALOGUE[type]!.summary, CATALOGUE[type]!.category]),
      ).join('\n') + '\n',
    )
  printHints(ctx, next)
  return EXIT.ok
}

export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'blocks', parsed.message)
  noteConfig(ctx.cwd, ctx.env, ctx.io.stderr, ctx.cwd)
  const json = parsed.values.json === true
  const tag = parsed.values.tag
  const [first, ...rest] = parsed.positionals as string[]
  if (first === 'search') {
    if (!rest.length && tag === undefined)
      return usageError(ctx, argv, 'blocks', 'search needs words or tag:<name>')
    return searchTypes(ctx, json, rest, tag)
  }
  if (tag !== undefined) return usageError(ctx, argv, 'blocks', '--tag goes with `search`')
  if (first === undefined) return categories(ctx, json)
  if (rest.length) return usageError(ctx, argv, 'blocks', 'give one category, or `search <text>`')
  if (isCategory(first)) return oneCategory(ctx, json, first)
  return unknownName(
    ctx,
    json,
    'blocks',
    {
      code: 'unknown-category',
      message: `no category "${first}"; categories: ${categoryNames.join(', ')}`,
      candidates: candidates(first, categoryNames),
    },
    (c) => `parley blocks ${c}`,
    { run: 'parley blocks', why: 'the categories' },
  )
}
