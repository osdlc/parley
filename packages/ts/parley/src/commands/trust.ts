/**
 * parley trust — consent to load a repo's extension blocks (lib/trust.ts). Experimental: the
 * blocks load only when `PARLEY_EXPERIMENTAL_EXTENSIONS=1` is also set (lib/extensions.ts).
 *
 *   parley trust [folder]           trust the parley.config.json found from the folder (default .)
 *   parley trust --list             the trusted configs, each trusted, changed or missing
 *   parley trust --revoke [folder]  forget the consent for that config
 *
 * The folder may also be the config file. A person runs it after reading the config and its
 * modules; it never prompts.
 *
 * Exit codes: 0 ok, 1 no config, a bad config, nothing to revoke or a trust file that cannot be
 * used, 2 usage.
 */
import { existsSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { realDir } from '../lib/answers-file.ts'
import { shellArg } from '../lib/cli-path.ts'
import { columns, fail, type Hint, printHints, printJson, usageError } from '../lib/envelope.ts'
import {
  CONFIG_FILE,
  configHash,
  extensionsOn,
  findConfig,
  messageOf,
  OPT_IN,
  repoOf,
} from '../lib/extensions.ts'
import { openTrust, revoke, trust, trustFile, trustState } from '../lib/trust.ts'

const cli = defineCli({
  name: 'parley trust',
  summary:
    "Experimental. Trust a parley.config.json's extension blocks, so commands load them when PARLEY_EXPERIMENTAL_EXTENSIONS=1 is set. Read them first: they run with your rights. A person runs it, never an agent.",
  flags: {
    list: { kind: 'boolean', help: 'list the trusted configs' },
    revoke: { kind: 'boolean', help: 'forget the trust for the config' },
    json: { kind: 'boolean', help: 'print the result as JSON' },
  },
  positionals: [
    { name: 'folder', help: 'the folder to find parley.config.json from, or the file (default .)' },
  ],
})

/** The config `arg` names: the file itself, or the one found from the folder. */
function configOf(arg: string, home: string | undefined): string | undefined {
  if (basename(arg) === CONFIG_FILE && existsSync(arg) && statSync(arg).isFile())
    return join(realDir(dirname(arg)), CONFIG_FILE)
  return existsSync(arg) ? findConfig(arg, home) : undefined
}

export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'trust', parsed.message)
  const { values, positionals } = parsed
  const json = values.json === true
  if (values.list === true) {
    if (values.revoke === true || positionals[0] !== undefined)
      return usageError(ctx, argv, 'trust', '--list takes no folder and no --revoke')
    return list(ctx, json)
  }
  const arg = resolve(ctx.cwd, positionals[0] ?? '.')
  const config = configOf(arg, ctx.env.HOME)

  if (values.revoke === true) {
    // A config that is gone can still be revoked by its folder or its path.
    const key =
      config ?? join(realDir(basename(arg) === CONFIG_FILE ? dirname(arg) : arg), CONFIG_FILE)
    let done: boolean
    try {
      done = revoke(key, trustFile(), repoOf(key))
    } catch (e) {
      return fail(ctx, json, 'trust', { code: 'trust-file', message: messageOf(e) })
    }
    if (!done)
      return fail(ctx, json, 'trust', { code: 'not-trusted', message: `${key} is not trusted` }, [
        { run: 'parley trust --list', why: 'the trusted configs' },
      ])
    if (json) printJson(ctx, { command: 'trust', config: key, revoked: true })
    else ctx.io.stdout(`revoked ${key}; its blocks no longer load\n`)
    return EXIT.ok
  }

  if (!config)
    return fail(ctx, json, 'trust', {
      code: 'no-config',
      message: `no ${CONFIG_FILE} in ${arg} or above it up to the repo root`,
    })
  let hashed: ReturnType<typeof configHash>
  let record: ReturnType<typeof trust>
  try {
    hashed = configHash(config)
  } catch (e) {
    return fail(ctx, json, 'trust', { code: 'bad-config', message: messageOf(e) })
  }
  try {
    record = trust(config, hashed.hash, hashed.entries, trustFile(), repoOf(config))
  } catch (e) {
    return fail(ctx, json, 'trust', { code: 'trust-file', message: messageOf(e) })
  }
  const next: Hint[] = [
    ...(extensionsOn(ctx.env)
      ? []
      : [
          {
            run: `${OPT_IN}=1 parley check <doc>`,
            why: 'repo extensions are experimental: commands load them only with this set',
          },
        ]),
    { run: `parley trust --revoke ${shellArg(dirname(config))}`, why: 'undo it' },
  ]
  if (json) printJson(ctx, { command: 'trust', config, ...record, next })
  else {
    ctx.io.stdout(
      `trusted ${config}${hashed.entries.length ? `: ${hashed.entries.join(', ')}` : ' (it lists no modules)'}\n`,
    )
    printHints(ctx, next)
  }
  return EXIT.ok
}

/** Each trusted config, and whether it is still as it was trusted. */
function list(ctx: CliContext, json: boolean): number {
  const { store, problem } = openTrust()
  if (problem)
    return fail(ctx, json, 'trust', {
      code: 'trust-file',
      message: `${trustFile()} ${problem}; fix or remove it`,
    })
  const rows = Object.entries(store).map(([config, r]) => {
    let state: string
    if (!existsSync(config)) state = 'missing'
    else
      try {
        state = trustState(config, configHash(config).hash, store)
      } catch {
        state = 'changed'
      }
    return { config, state, modules: r.modules, at: r.at }
  })
  if (json) printJson(ctx, { command: 'trust', trusted: rows })
  else if (!rows.length) ctx.io.stdout('no config is trusted\n')
  else
    ctx.io.stdout(
      columns(rows.map((r) => [r.state, r.config, r.modules.join(', ')])).join('\n') + '\n',
    )
  return EXIT.ok
}
