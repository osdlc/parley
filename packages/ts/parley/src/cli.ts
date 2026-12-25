/**
 * The `parley` CLI: one binary, command groups, each command with its own flags. Bare `parley` prints
 * the groups; `parley <command> --help` lists a command's flags.
 *
 * Exit codes: 0 ok, 1 failed, 2 usage, 10 `answers --wait --timeout` ran out.
 *
 * `scripts/bundle-entry.ts` runs it over the source, and is the entry of the npm bin
 * (`dist/parley.js`) and of the skill's single-file bundle.
 */
import { type CliContext as ToolContext, EXIT, processIo } from '@osdlc/cli-tool'

import * as answers from './commands/answers.ts'
import * as block from './commands/block.ts'
import * as blocks from './commands/blocks.ts'
import * as check from './commands/check.ts'
import * as edit from './commands/edit.ts'
import * as get from './commands/get.ts'
import * as help from './commands/help.ts'
import * as kept from './commands/kept.ts'
import * as me from './commands/me.ts'
import * as create from './commands/new.ts'
import * as render from './commands/render.ts'
import * as schema from './commands/schema.ts'
import * as serve from './commands/serve.ts'
import * as store from './commands/store.ts'
import * as servers from './commands/servers.ts'
import { SHARE_COMMANDS, SHARE_GROUPS } from './commands/share.ts'
import * as trust from './commands/trust.ts'
import { versionLine } from './lib/build-info.ts'
import { columns, fail, printHints, printJson, usageError, type Hint } from './lib/envelope.ts'
import { extensionsOn, loadExtensions, messageOf } from './lib/extensions.ts'

/**
 * What `main` runs in. `@osdlc/cli-tool` defines its shape, and the package copies it into its types.
 *
 * @experimental
 */
export type CliContext = ToolContext

const COMMANDS: Record<
  string,
  { main(argv: readonly string[], ctx: CliContext): number | Promise<number>; about: string }
> = {
  new: { main: create.main, about: 'write the smallest valid document' },
  get: { main: get.main, about: 'read the outline, or one item and what is around it' },
  set: { main: edit.set, about: 'set fields of one item' },
  add: { main: edit.add, about: 'add a block, a question or an item' },
  remove: { main: edit.remove, about: 'remove one item and what is inside it' },
  move: { main: edit.move, about: 'move one item after, before or into another' },
  apply: { main: edit.apply, about: 'apply a list of edit ops, checked once, written once' },
  check: { main: check.main, about: 'validate documents' },
  serve: { main: serve.main, about: 'serve a folder of documents and collect answers' },
  open: { main: servers.open, about: "print a document's page link on the running server" },
  status: { main: servers.status, about: 'list running servers and who each document waits on' },
  stop: { main: servers.stop, about: 'stop the server for a folder' },
  render: { main: render.main, about: 'write a static page or markdown' },
  answers: { main: answers.main, about: 'read, wait for or reply to the reviewer' },
  kept: { main: kept.main, about: 'list the media files of the items the reviewer kept' },
  me: { main: me.main, about: 'print or change the name what you write carries' },
  blocks: { main: blocks.main, about: 'list block types by category, or search them' },
  block: { main: block.main, about: 'show one block type: fields and a minimal example' },
  schema: { main: schema.main, about: 'print the JSON Schema, or with --md the field reference' },
  store: {
    main: store.main,
    about: 'experimental: hold documents and answers in memory, for an agent given only the CLI',
  },
  trust: {
    main: trust.main,
    about: "experimental: trust a repo's extension blocks, list or revoke the trust",
  },
  help: {
    main: help.main,
    about: 'teach one topic: concepts, ids, loop, writing, answers, json, trust, glossary',
  },
  // The bundles have no `share` or `revoke` command (share.ts; the bundles build share-off.ts).
  ...SHARE_COMMANDS,
}

/**
 * The jobs and the commands in each that run today. Bare `parley` prints these. An `experimental`
 * group works but may change or go (`setup`: repo extension blocks, lib/extensions.ts).
 */
const GROUPS: { name: string; commands: string[]; built: boolean; experimental?: boolean }[] = [
  { name: 'find', commands: ['blocks', 'blocks search', 'block', 'schema'], built: true },
  {
    name: 'write',
    commands: ['new', 'get', 'set', 'add', 'remove', 'move', 'apply', 'check', 'render'],
    built: true,
  },
  {
    name: 'review',
    commands: ['serve', 'open', 'status', 'stop', 'answers', 'kept', 'me'],
    built: true,
  },
  { name: 'setup', commands: ['trust'], built: true, experimental: true },
  { name: 'store', commands: ['store'], built: true, experimental: true },
  ...SHARE_GROUPS,
  { name: 'help', commands: ['help'], built: true },
]

/** A group as one text line: its commands, and a note when it is not built or experimental. */
const groupLine = (g: (typeof GROUPS)[number]): string =>
  `${g.commands.join(' · ')}${g.built ? '' : ' (not built)'}${g.experimental ? ' (experimental)' : ''}`

/**
 * The commands that read, check or draw documents or block types, each with the folder it
 * searches for `parley.config.json` from. With repo extensions on (lib/extensions.ts), the CLI
 * loads the trusted blocks from there before the command runs. The others load none.
 */
const LOADS: Record<string, (argv: readonly string[], cwd: string) => string | undefined> = {
  check: check.configStart,
  render: render.configStart,
  serve: serve.configStart,
  new: create.configStart,
  get: get.configStart,
  set: edit.configStart('set'),
  add: edit.configStart('add'),
  remove: edit.configStart('remove'),
  move: edit.configStart('move'),
  apply: edit.configStart('apply'),
  answers: answers.configStart,
  blocks: (_, cwd) => cwd,
  block: (_, cwd) => cwd,
  schema: (_, cwd) => cwd,
}

const NEXT: Hint[] = [{ run: 'parley blocks', why: 'what a document can hold' }]

/** The groups, one line each, and a next step. Exit 0: asking what parley does is not a failure. */
function groups(ctx: CliContext, json: boolean): number {
  if (json)
    printJson(ctx, {
      command: 'parley',
      groups: GROUPS,
      next: NEXT,
    })
  else {
    ctx.io.stdout(columns(GROUPS.map((g) => [g.name, groupLine(g)])).join('\n') + '\n')
    printHints(ctx, NEXT)
  }
  return EXIT.ok
}

/** Every command, one line each: for an unknown name. */
function usage(): string {
  const rows = Object.entries(COMMANDS).map(([name, c]) => [name, c.about])
  return `usage: parley <command> [args]\n\n${columns(rows).join('\n')}\n\n'parley <command> --help' lists a command's flags; 'parley --version' prints the version and build; 'parley --where', the file that runs.\n`
}

let epipeHandled = false
/**
 * A reader that closes early (`parley schema | head -1`) is not a failure: drop the write error so
 * the command ends with its own exit code and no stack trace. Only for the real stdout.
 */
function ignoreClosedPipe(ctx: CliContext): void {
  if (epipeHandled || ctx.io.stdout !== processIo.stdout) return
  epipeHandled = true
  process.stdout.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EPIPE') throw e
  })
}

/**
 * Runs the `parley` CLI with `argv` (without the program name). Output goes to `ctx.io`. Returns the
 * exit code.
 *
 * @experimental
 */
export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  ignoreClosedPipe(ctx)
  const [name, ...rest] = argv
  // A leading --json is a global flag: with a command after it, the command runs with --json.
  if (name === '--json' && rest.length) return main([...rest, '--json'], ctx)
  if (name === undefined || name === '--help' || name === '-h' || name === '--json')
    return groups(ctx, argv.includes('--json'))
  if (name === '--version' || name === '-V') {
    ctx.io.stdout(`${versionLine()}\n`)
    return EXIT.ok
  }
  const command = COMMANDS[name]
  if (!command) return usageError(ctx, argv, name, `unknown command "${name}"\n${usage()}`)
  const start = extensionsOn(ctx.env) ? LOADS[name]?.(rest, ctx.cwd) : undefined
  if (start !== undefined)
    try {
      await loadExtensions(start, ctx.env, ctx.io.stderr, ctx.cwd)
    } catch (e) {
      return fail(ctx, rest.includes('--json'), name, { code: 'extension', message: messageOf(e) })
    }
  return command.main(rest, ctx)
}
