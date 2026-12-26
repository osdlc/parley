/**
 * parley new — write the smallest document that passes `check`: an id, a title, today's date and
 * one prose block to replace.
 *
 *   parley new <id> [--title <t>] [--model <model id>] [--harness <harness>] [dir]
 *
 * The document's `author` says which model wrote it, in which harness: `--model` or `PARLEY_MODEL`,
 * and `--harness` or the one the environment shows. With neither known there is no `author`.
 * `dir` defaults to `docs/parley`. An existing file is never overwritten.
 */
import { mkdirSync, writeFileSync } from 'node:fs'

import { storeOn, storeWrite } from '../lib/store.ts'
import { join, resolve } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { agentFrom } from '../lib/agent-env.ts'
import type { AgentId } from '../lib/agent-line.ts'
import { noteConfig, startFrom } from '../lib/extensions.ts'
import { folderArg, shortArg } from '../lib/cli-path.ts'
import { inspectDoc } from '../lib/compose.ts'
import { DOC_ID } from '../lib/doc.ts'
import { fail, type Hint, printHints, printJson, usageError } from '../lib/envelope.ts'

const cli = defineCli({
  name: 'parley new',
  summary: 'Write the smallest valid document: an id, a title and one prose block.',
  flags: {
    title: { kind: 'string', valueName: 't', help: 'the title (default: the id as words)' },
    model: { kind: 'string', help: 'the model that writes the document' },
    harness: { kind: 'string', help: 'the harness it runs in (guessed when absent)' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [
    { name: 'id', required: true, help: 'the document id: lowercase letters, digits and -' },
    { name: 'dir', help: 'folder of documents (default docs/parley)' },
  ],
})

/** The folder `new` searches for the repo config from: the one it writes in (lib/extensions.ts). */
const startOf = (positionals: string[], cwd: string) =>
  resolve(cwd, positionals[1] ?? 'docs/parley')
export const configStart = startFrom(cli, startOf)

/** The document `new` writes. */
export function skeleton(id: string, title: string, created: string, by: AgentId = {}) {
  const { model, harness } = by
  return {
    id,
    title,
    created,
    ...(model || harness
      ? { author: { ...(model ? { model } : {}), ...(harness ? { harness } : {}) } }
      : {}),
    blocks: [
      { id: 'summary', type: 'prose', text: 'Replace this with the point of the document.' },
    ],
  }
}

export function main(argv: readonly string[], ctx: CliContext): number {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'new', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  const [id, dirArg = 'docs/parley'] = positionals as [string, string | undefined]
  if (!DOC_ID.test(id))
    return usageError(
      ctx,
      argv,
      'new',
      `"${id}" is not a document id (lowercase letters, digits, -)`,
    )
  const title = values.title?.trim() || id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())
  const dir = resolve(ctx.cwd, dirArg)
  noteConfig(startOf(positionals, ctx.cwd), ctx.env, ctx.io.stderr, ctx.cwd)
  const file = join(dir, `${id}.json`)
  const now = new Date()
  // The local date: the reviewer reads `created` as the day the author started.
  const created = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
  const doc = skeleton(id, title, created, agentFrom(values, ctx.env))
  const problems = inspectDoc(doc, id).errors
  if (problems.length)
    return fail(ctx, json, 'new', {
      code: 'check-failed',
      message: `the new document fails check: ${problems.join('; ')}`,
    })
  try {
    const text = `${JSON.stringify(doc, null, 2)}\n`
    // Create only: a document is never overwritten (`wx` on disk, If-None-Match in the store).
    if (storeOn()) storeWrite(file, text, null)
    else {
      mkdirSync(dir, { recursive: true })
      writeFileSync(file, text, { flag: 'wx' })
    }
  } catch (e) {
    const exists = (e as { code?: string }).code === 'EEXIST'
    return fail(
      ctx,
      json,
      'new',
      {
        code: exists ? 'exists' : 'write-failed',
        message: exists
          ? `${shortArg(file, ctx.cwd)} already exists`
          : `cannot write ${shortArg(file, ctx.cwd)}: ${e instanceof Error ? e.message : String(e)}`,
      },
      exists ? [{ run: `parley get ${shortArg(file, ctx.cwd)}`, why: 'what it holds' }] : [],
    )
  }
  const path = shortArg(file, ctx.cwd)
  const next: Hint[] = [
    { run: 'parley blocks', why: 'what a document can hold' },
    { run: `parley check ${path}`, why: 'after each edit' },
    { run: `parley serve${folderArg(dir, ctx.cwd)}`, why: 'show it to the reviewer' },
  ]
  if (json) printJson(ctx, { command: 'new', id, file: path, doc, next })
  else {
    ctx.io.stdout(`created ${path} · check ok\n`)
    printHints(ctx, next)
  }
  return EXIT.ok
}
