/**
 * parley kept — the media files of the items a reviewer kept, one path per line relative to the
 * current directory, sorted and without repeats, so an agent can `git add` exactly those and leave
 * the rest, from anywhere.
 *
 *   parley kept <doc> [--dropped | --unset] [--json]
 *
 * The reviewer sets Keep or Drop on a document with `keep: true` (lib/keep.ts). With `--dropped`
 * the files whose items were dropped are listed, with `--unset` the files nobody has chosen for.
 * The three sets share no file: a file any item keeps is kept. Always exits 0 on a readable
 * document, even when the list is empty. A document without `keep: true` lists nothing and says so
 * on stderr: any recorded choices are stale.
 */
import { dirname, join, relative, sep } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { parseAnswers, readAnswersText } from '../lib/answers-file.ts'
import { docFile, shellArg } from '../lib/cli-path.ts'
import type { Answers } from '../lib/doc.ts'
import { DOC_ID } from '../lib/doc.ts'
import { type Hint, fail, printHints, printJson, usageError } from '../lib/envelope.ts'
import { projectRoot } from '../lib/files.ts'
import { isObject } from '../lib/guard.ts'
import { keepOn, keptPaths, type KeepState } from '../lib/keep.ts'
import { readText } from '../lib/store.ts'

const cli = defineCli({
  name: 'parley kept',
  summary:
    'List the media files of the items the reviewer kept, one path per line, relative to the current directory.',
  flags: {
    dropped: { kind: 'boolean', help: 'list the files of dropped items instead' },
    unset: { kind: 'boolean', help: 'list the files nobody chose Keep or Drop for instead' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [
    { name: 'doc', required: true, help: 'a path to <id>.json, or an id in docs/parley' },
  ],
})

export function main(argv: readonly string[], ctx: CliContext): number {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'kept', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  if (values.dropped === true && values.unset === true)
    return usageError(ctx, argv, 'kept', '--dropped and --unset are two lists; ask for one')
  const set: KeepState = values.dropped === true ? 'drop' : values.unset === true ? 'unset' : 'keep'
  const docArg = positionals[0]!
  const path = docFile(docArg, ctx.cwd)
  let doc: unknown
  try {
    doc = JSON.parse(readText(path))
  } catch (e) {
    const missing = (e as { code?: string }).code === 'ENOENT'
    return fail(ctx, json, 'kept', {
      code: missing ? 'not-found' : 'unreadable',
      message: `${docArg}: ${missing ? `no document at ${path}` : e instanceof Error ? e.message : String(e)}`,
    })
  }
  if (!isObject(doc) || typeof doc.id !== 'string' || !DOC_ID.test(doc.id))
    return fail(
      ctx,
      json,
      'kept',
      { code: 'not-a-document', message: `${docArg}: has no valid string \`id\`` },
      [{ run: `parley check ${shellArg(path)}`, why: 'what is wrong with it' }],
    )
  let answers: Answers | undefined
  try {
    answers = parseAnswers(readAnswersText(join(dirname(path), `${doc.id}.answers.json`), doc.id))
  } catch (e) {
    return fail(ctx, json, 'kept', {
      code: 'answers-unreadable',
      message: `${docArg}: the answers file cannot be read: ${e instanceof Error ? e.message : String(e)}`,
    })
  }
  const dir = dirname(path)
  const absolute = keptPaths(doc, answers, dir, projectRoot(dir), set)
  const toCwd = (p: string) => relative(ctx.cwd, p).split(sep).join('/')
  const files = absolute.map(toCwd).sort()
  const on = keepOn(doc)
  if (!on)
    ctx.io.stderr(
      `${docArg}: the document has no \`keep: true\`, so any recorded keep or drop choices are stale and no files are listed\n`,
    )
  const next: Hint[] = on
    ? set === 'keep' && files.length
      ? [{ run: `git add ${files.map(shellArg).join(' ')}`, why: 'commit only the kept media' }]
      : []
    : [{ run: 'set keep=true on the document', why: 'no toggles show on its page without it' }]
  if (json) printJson(ctx, { command: 'kept', set, files, absolute, next })
  else {
    ctx.io.stdout(files.map((f) => `${f}\n`).join(''))
    printHints(ctx, next, 'stderr')
  }
  return EXIT.ok
}
