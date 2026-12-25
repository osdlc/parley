/**
 * parley help — short teaching text for an agent. With no topic, the list of topics; with one, its
 * text. `glossary` lists the glossary's words and `glossary <word>` prints one entry.
 *
 * The short topics are strings here. `answers` and `glossary` are the package's own
 * `docs/guide/answers.md` and `docs/guide/glossary.md`, read from beside the bundle: the skill
 * folder holds them next to `parley.mjs`, the npm package under `docs/guide/` beside `dist/`, and a
 * source run under `docs/guide/`. A bundle with neither beside it says so and names the file.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { candidates } from '../lib/catalogue.ts'
import { columns, fail, type Hint, printHints, printJson, usageError } from '../lib/envelope.ts'

const cli = defineCli({
  name: 'parley help',
  summary: 'Teach one topic: concepts, ids, loop, writing, answers, json, trust or glossary.',
  flags: { json: { kind: 'boolean', help: 'print the result as JSON' } },
  positionals: [{ name: 'topic and word', variadic: true }],
})

interface Topic {
  about: string
  /** The text, or the file under `docs/guide/` that holds it. */
  text?: string
  file?: string
}

const TOPICS: Record<string, Topic> = {
  concepts: {
    about: 'a document holds blocks, a block holds items; the review; change over time',
    file: 'help-concepts.txt',
  },
  ids: {
    about: 'one id scheme for the page, the answers file and the CLI',
    file: 'help-ids.txt',
  },
  loop: {
    about: 'write, check, serve, listen, reply, new round or render',
    file: 'help-loop.txt',
  },
  writing: {
    about: 'how to write a document that reads well',
    file: 'help-writing.txt',
  },
  answers: {
    about: 'the page, the sends and the answers file',
    file: 'answers.md',
  },
  json: {
    about: 'the --json envelope every command prints',
    file: 'help-json.txt',
  },
  trust: {
    about: "experimental: when a repo's extension blocks load",
    file: 'help-trust.txt',
  },
  keep: {
    about: 'audit media: the reviewer keeps or drops each item; parley kept lists the kept files',
    file: 'help-keep.txt',
  },
  glossary: {
    about: 'the words parley uses; glossary <word> prints one entry',
    file: 'glossary.md',
  },
}

const names = Object.keys(TOPICS)

/**
 * Finds `file`: tries the bundle's folder (skill), `../docs/guide` (npm package, from `dist/`) and
 * `../../docs/guide` (source run, from `src/commands/`).
 */
function docFile(file: string): string | undefined {
  const here = fileURLToPath(new URL('.', import.meta.url))
  return ['', '../docs/guide', '../../docs/guide']
    .map((d) => join(here, d, file))
    .find((p) => existsSync(p))
}

/** The entries of the glossary: heading and body, by `### ` headings. */
function glossaryEntries(text: string): { word: string; body: string }[] {
  const out: { word: string; body: string }[] = []
  let cur: { word: string; lines: string[] } | undefined
  const close = () => cur && out.push({ word: cur.word, body: cur.lines.join('\n').trim() })
  for (const line of text.split('\n')) {
    const m = /^(#{2,3}) (.+)$/.exec(line)
    if (m) {
      close()
      cur = m[1] === '###' ? { word: m[2]!, lines: [] } : undefined
    } else cur?.lines.push(line)
  }
  close()
  return out
}

const slug = (s: string) => s.toLowerCase().trim().replace(/\s+/g, '-')

function read(file: string): string | undefined {
  const p = docFile(file)
  return p ? readFileSync(p, 'utf8') : undefined
}

function list(ctx: CliContext, json: boolean): number {
  const next: Hint[] = [{ run: 'parley help concepts', why: 'start here' }]
  if (json)
    printJson(ctx, {
      command: 'help',
      topics: names.map((name) => ({ name, about: TOPICS[name]!.about })),
      next,
    })
  else {
    ctx.io.stdout(columns(names.map((n) => [n, TOPICS[n]!.about])).join('\n') + '\n')
    printHints(ctx, next)
  }
  return EXIT.ok
}

function glossary(ctx: CliContext, json: boolean, word: string | undefined): number {
  const text = read('glossary.md')
  if (text === undefined)
    return fail(ctx, json, 'help', {
      code: 'no-file',
      message: 'glossary.md is not beside this parley; it is in the package under docs/guide/',
    })
  const entries = glossaryEntries(text)
  if (word === undefined) {
    const next: Hint[] = [
      { run: `parley help glossary ${slug(entries[0]!.word)}`, why: 'one entry' },
    ]
    if (json)
      printJson(ctx, {
        command: 'help',
        topic: 'glossary',
        words: entries.map((e) => e.word),
        next,
      })
    else {
      ctx.io.stdout(`${entries.map((e) => e.word).join(', ')}\n`)
      printHints(ctx, next)
    }
    return EXIT.ok
  }
  const hit = entries.find((e) => slug(e.word) === slug(word))
  if (!hit) {
    const near = candidates(
      slug(word),
      entries.map((e) => slug(e.word)),
    ).slice(0, 3)
    return fail(
      ctx,
      json,
      'help',
      {
        code: 'unknown-word',
        message: `no glossary word "${word}"${near.length ? `; did you mean: ${near.join(', ')}` : ''}`,
        candidates: near,
      },
      [
        near.length
          ? { run: `parley help glossary ${near[0]}`, why: 'did you mean' }
          : { run: 'parley help glossary', why: 'the words' },
      ],
    )
  }
  const next: Hint[] = [{ run: 'parley help glossary', why: 'the words' }]
  if (json)
    printJson(ctx, { command: 'help', topic: 'glossary', word: hit.word, text: hit.body, next })
  else {
    ctx.io.stdout(`${hit.word}\n${hit.body}\n`)
    printHints(ctx, next)
  }
  return EXIT.ok
}

export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'help', parsed.message)
  const json = parsed.values.json === true
  const [topic, ...rest] = parsed.positionals as string[]
  if (topic === undefined) return list(ctx, json)
  if (topic === 'glossary') {
    if (rest.length > 1) return usageError(ctx, argv, 'help', 'glossary takes one word')
    return glossary(ctx, json, rest[0])
  }
  if (rest.length) return usageError(ctx, argv, 'help', `${topic} takes no further words`)
  const t = TOPICS[topic]
  if (!t) {
    const near = candidates(topic, names).slice(0, 3)
    return fail(
      ctx,
      json,
      'help',
      {
        code: 'unknown-topic',
        message: `no help topic "${topic}"; topics: ${names.join(', ')}`,
        candidates: near,
      },
      [
        near.length
          ? { run: `parley help ${near[0]}`, why: 'did you mean' }
          : { run: 'parley help', why: 'the topics' },
      ],
    )
  }
  const text = t.text ?? read(t.file!)
  if (text === undefined)
    return fail(ctx, json, 'help', {
      code: 'no-file',
      message: `${t.file} is not beside this parley; it is in the package under docs/guide/`,
    })
  const next: Hint[] = [
    topic === 'concepts'
      ? { run: 'parley help ids', why: 'how to address one item' }
      : { run: 'parley help', why: 'the other topics' },
  ]
  if (json) printJson(ctx, { command: 'help', topic, text, next })
  else {
    ctx.io.stdout(text.endsWith('\n') ? text : `${text}\n`)
    printHints(ctx, next)
  }
  return EXIT.ok
}
