/**
 * parley render — turn one document JSON into a self-contained HTML page, or into markdown.
 *
 *   parley render <doc.json> [--out <file.html|file.md>] [--format html|markdown] [--link <href>=<label>]...
 *
 * `--link` splits on the last `=`, so `a?x=1=Docs` is href `a?x=1`, label `Docs`; with no `=` the whole
 * string is both. A URL that holds `=` needs a label. An empty URL or label is a usage error.
 *
 * Markdown is the same document as headings, lists, tables and mermaid fences, for a PR body or a
 * README. Each part carries a `<!-- parley:item <id> -->` comment with the item id `parley get` takes,
 * and the frontmatter records the JSON file and its hash (`parley check <doc> --export <file>` tells
 * when the two differ). The format follows --format, else the --out extension, else html. A document that cannot
 * be drawn prints what `check` finds in it instead of a stack trace.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { noteConfig, startFrom } from '../lib/extensions.ts'
import { folderArg } from '../lib/cli-path.ts'
import { fail, type Hint, printHints, printJson, usageError } from '../lib/envelope.ts'
import type { ParleyDoc } from '../lib/compose.ts'
import { inspectDoc, renderDoc } from '../lib/compose.ts'
import { gitFileAt } from '../lib/excerpt.ts'
import { projectRoot } from '../lib/files.ts'
import { renderMarkdown } from '../lib/markdown.ts'
import { checkExport } from '../lib/md-sync.ts'

const cli = defineCli({
  name: 'parley render',
  summary: 'Write one document as a static HTML page or as markdown.',
  flags: {
    out: {
      kind: 'string',
      short: 'o',
      valueName: 'file',
      help: 'write here instead of stdout (.md implies markdown)',
    },
    format: {
      kind: 'enum',
      short: 'f',
      choices: ['html', 'markdown', 'md'],
      help: 'html or markdown',
    },
    link: {
      kind: 'list',
      valueName: 'href=label',
      commaSeparated: false,
      help: 'a link to a sibling page in the header (repeatable)',
    },
    json: {
      kind: 'boolean',
      help: 'print the result as JSON; with no --out the page is `content`',
    },
  },
  positionals: [{ name: 'doc.json', required: true }],
})

/** The folder `render` searches for the repo config from: the document's (lib/extensions.ts). */
const startOf = (positionals: string[], cwd: string) => dirname(resolve(cwd, positionals[0]!))
export const configStart = startFrom(cli, startOf)

export function main(argv: readonly string[], ctx: CliContext): number {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'render', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  const docPath = resolve(ctx.cwd, positionals[0]!)
  noteConfig(startOf(positionals, ctx.cwd), ctx.env, ctx.io.stderr, ctx.cwd)
  let doc: ParleyDoc
  try {
    doc = JSON.parse(readFileSync(docPath, 'utf8')) as ParleyDoc
  } catch (e) {
    const code = (e as { code?: string }).code
    return fail(ctx, json, 'render', {
      code: code === 'ENOENT' ? 'not-found' : 'unreadable',
      message: `${positionals[0]}: ${code === 'ENOENT' ? 'file not found' : e instanceof Error ? e.message : String(e)}`,
    })
  }
  const links: { href: string; label: string }[] = []
  for (const l of values.link ?? []) {
    // Split on the last `=`; with none, the whole string is both the URL and the label.
    const at = l.lastIndexOf('=')
    const href = at < 0 ? l : l.slice(0, at)
    const label = at < 0 ? l : l.slice(at + 1)
    if (!href || !label)
      return usageError(
        ctx,
        argv,
        'render',
        `--link "${l}" needs a URL and a label, as --link href=label (a URL that holds \`=\` needs a label too)`,
      )
    links.push({ href, label })
  }
  const format = values.format ?? (values.out?.endsWith('.md') ? 'markdown' : 'html')
  let text: string
  try {
    text =
      format === 'html'
        ? renderDoc(doc, links, { fileAt: gitFileAt(projectRoot(dirname(docPath))) })
        : renderMarkdown(doc, { source: basename(docPath) })
  } catch (e) {
    const { errors } = inspectDoc(doc)
    const why = errors.length ? errors : [e instanceof Error ? e.message : String(e)]
    return fail(
      ctx,
      json,
      'render',
      {
        code: 'cannot-draw',
        message: `${positionals[0]} cannot be drawn:\n${why.map((w) => `  - ${w}`).join('\n')}`,
      },
      [{ run: `parley check ${positionals[0]}`, why: 'what to fix' }],
    )
  }
  const next: Hint[] = [
    {
      run: `parley serve${folderArg(dirname(docPath), ctx.cwd)}`,
      why: 'the live page, with comments',
    },
  ]
  const asMarkdown = format !== 'html'
  if (values.out) {
    const target = resolve(ctx.cwd, values.out)
    // A saved export that no longer matches its JSON is about to be replaced; say what had drifted.
    if (asMarkdown && existsSync(target)) {
      const stale = checkExport(doc, readFileSync(target, 'utf8'))
      if (stale.length)
        ctx.io.stderr(
          `parley render: ${values.out} was out of date and is replaced:\n${stale.map((s) => `  - ${s}`).join('\n')}\n`,
        )
    }
    writeFileSync(target, text)
  }
  if (json)
    printJson(ctx, {
      command: 'render',
      doc: positionals[0],
      format: asMarkdown ? 'markdown' : 'html',
      ...(values.out ? { out: values.out } : { content: text }),
      bytes: Buffer.byteLength(text),
      next,
    })
  else {
    if (!values.out) ctx.io.stdout(text)
    // With no --out stdout is the page, for a file or a pipe, so the hint goes to stderr.
    printHints(ctx, next, values.out ? 'stdout' : 'stderr')
  }
  return EXIT.ok
}
