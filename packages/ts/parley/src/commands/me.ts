/**
 * parley me — the name what you write carries (lib/identity.ts), and your agent's as yours.
 *
 *   parley me [--json]                  print the name, the id and the file they are in
 *   parley me --name <name> [--local]   rename; --local writes the project's .parley/identity.json,
 *                                       for a sandbox without the home folder or a project of its own
 *
 * The page's name button does the same as --name. Exit codes: 0 ok, 1 failed, 2 usage.
 */
import { relative } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { fail, printHints, printJson, usageError } from '../lib/envelope.ts'
import { loadIdentity, renameIdentity } from '../lib/identity.ts'

const meCli = defineCli({
  name: 'parley me',
  summary: 'Print or change the name your comments, answers and agent replies carry.',
  flags: {
    name: { kind: 'string', help: 'the new name' },
    local: {
      kind: 'boolean',
      help: "write it to this project's .parley/identity.json, not the user's config",
    },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [],
})

export function main(argv: readonly string[], ctx: CliContext): number {
  const parsed = meCli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'me', parsed.message)
  const { values } = parsed
  const json = values.json === true
  const name = typeof values.name === 'string' ? values.name : undefined
  if (values.local === true && name === undefined)
    return usageError(ctx, argv, 'me', '--local writes a new name; give it with --name')
  let me
  try {
    me =
      name === undefined
        ? loadIdentity(ctx.cwd)
        : renameIdentity(ctx.cwd, name, values.local === true)
  } catch (e) {
    return fail(ctx, json, 'me', {
      code: 'failed',
      message: e instanceof Error ? e.message : String(e),
    })
  }
  const file =
    me.file === undefined
      ? undefined
      : relative(ctx.cwd, me.file).startsWith('..')
        ? me.file
        : relative(ctx.cwd, me.file)
  const next =
    name === undefined ? [{ run: 'parley me --name "<name>"', why: 'change the name' }] : []
  if (json) printJson(ctx, { command: 'me', id: me.id, name: me.name, file: file ?? null, next })
  else {
    ctx.io.stdout(
      `${me.name} (${me.id})${file ? `, from ${file}` : ', not saved: no config folder could be written'}\n`,
    )
    printHints(ctx, next)
  }
  return EXIT.ok
}
