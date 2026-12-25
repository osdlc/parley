/**
 * Extension blocks: block types a project adds without forking parley. `parley.config.json` lists
 * module paths; the CLI imports them before the commands that read or draw documents. The format,
 * the trust model and the limits are in `docs/guide/extending.md`.
 *
 * Loading is experimental and off by default. Without `PARLEY_EXPERIMENTAL_EXTENSIONS=1` no command
 * imports a module; the commands that read documents print one stderr line naming the config they
 * ignore (`noteConfig`). With it, importing a module runs its code with the user's rights, so the
 * CLI imports only a config a person trusted with `parley trust` (lib/trust.ts) and unchanged
 * since, and says what it is about to load first. Each module sits in a subfolder of the config's
 * folder; trust covers every file in that subfolder. `PARLEY_NO_EXTENSIONS=1` turns loading off
 * whatever else is set.
 */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { CliIo } from '@osdlc/cli-tool'

import { type BlockDef, defineBlock } from '../blocks/define.ts'
import { registerBlock, unregisterBlock } from '../blocks/registry.ts'
import { shellArg } from './cli-path.ts'
import { checkDoc } from './compose.ts'
import { escapeHtml } from './doc.ts'
import { exampleDoc } from './reference-md.ts'
import { openTrust, trustFile, trustState } from './trust.ts'

export const CONFIG_FILE = 'parley.config.json'

/** The variable that turns repo extension loading on. */
export const OPT_IN = 'PARLEY_EXPERIMENTAL_EXTENSIONS'

type Env = Record<string, string | undefined>
const on = (v: string | undefined) => v === '1' || v === 'true'

/** True when `PARLEY_NO_EXTENSIONS` is `1` or `true`: nothing loads and nothing is noted. */
export const disabled = (env: Env): boolean => on(env.PARLEY_NO_EXTENSIONS)

/** True when a person opted in to repo extensions and `PARLEY_NO_EXTENSIONS` does not turn them off. */
export const extensionsOn = (env: Env): boolean => on(env[OPT_IN]) && !disabled(env)

/** What an extension module may use without importing parley. */
export interface ExtensionApi {
  defineBlock: typeof defineBlock
  escapeHtml: typeof escapeHtml
}

const API: ExtensionApi = { defineBlock, escapeHtml }

export interface Loaded {
  /** The config file. */
  config: string
  /** The block types it added. */
  types: string[]
}

const loaded = new Map<string, Loaded>()

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

const real = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return resolve(p)
  }
}

/**
 * The folders from `start` up to the first that holds `.git`, inclusive, never in or above `home`,
 * and whether a `.git` was found. With no `.git` on the way, only `start` itself.
 */
function searched(start: string, home: string): { dirs: string[]; marked: boolean } {
  const h = home ? real(home) : ''
  const dirs: string[] = []
  for (let dir = real(start); dir !== h; dir = dirname(dir)) {
    dirs.push(dir)
    if (existsSync(join(dir, '.git'))) return { dirs, marked: true }
    if (dirname(dir) === dir) break
  }
  return { dirs: dirs.slice(0, 1), marked: false }
}

/** The nearest `parley.config.json` in the folders `searched` gives, and whether a `.git` was found. */
function search(start: string, home: string): { file?: string; marked: boolean } {
  const { dirs, marked } = searched(start, home)
  for (const dir of dirs) {
    const file = join(dir, CONFIG_FILE)
    if (existsSync(file)) return { file, marked }
  }
  return { marked }
}

/**
 * The nearest `parley.config.json` from `start` up to the first folder that holds `.git`. The
 * search never reads in or above `home`. With no `.git` on the way, only `start` is looked in.
 */
export function findConfig(
  start: string,
  home: string = process.env.HOME ?? '',
): string | undefined {
  return search(start, home).file
}

/**
 * The config for a command that works in `start`. When `start` is in no git checkout and has none,
 * `cwd` is searched instead, so a project without `.git` still finds its config from its root.
 */
export function configFor(start: string, env: Env, cwd: string = start): string | undefined {
  const home = env.HOME ?? ''
  const first = search(start, home)
  return first.file ?? (first.marked ? undefined : search(cwd, home).file)
}

/** The repo a config belongs to: the nearest folder above it that holds `.git`, else its own. */
export const repoOf = (config: string): string => searched(dirname(config), '').dirs.at(-1)!

const SILENT: CliIo = { stdout: () => {}, stderr: () => {} }

/** A command's own parser, as `startFrom` needs it. */
interface Parser {
  parse(argv: readonly string[], io: CliIo): { status: string; positionals?: string[] }
}

/**
 * The folder a command searches for the config from, given its arguments: `at` over the
 * positionals its own parser reads, or undefined when they do not parse (the command then prints
 * the usage error itself). The command passes the same folder to `noteConfig`.
 */
export const startFrom =
  (cli: Parser, at: (positionals: string[], cwd: string) => string | undefined) =>
  (argv: readonly string[], cwd: string): string | undefined => {
    const p = cli.parse(argv, SILENT)
    return p.status === 'ok' ? at(p.positionals ?? [], cwd) : undefined
  }

/**
 * Prints one line on stderr when the folder `start` has a `parley.config.json` (see `configFor`)
 * and extensions are off, saying it is not loaded and how a person turns them on. Prints nothing
 * when a person opted in (the CLI loaded it before the command ran) or `PARLEY_NO_EXTENSIONS` is
 * set.
 */
export function noteConfig(
  start: string,
  env: Env,
  notify: (line: string) => void,
  cwd: string = start,
): void {
  if (disabled(env) || extensionsOn(env)) return
  const config = configFor(start, env, cwd)
  if (config)
    notify(
      `parley: repo extensions are experimental and off; not loading ${config} (a person can opt in with ${OPT_IN}=1; see parley help trust)\n`,
    )
}

const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The paths the config lists, or throws with what is wrong. */
export function listed(file: string): string[] {
  let json: unknown
  try {
    json = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`${file}: not valid JSON: ${messageOf(e)}`)
  }
  if (!isMap(json))
    throw new Error(`${file}: must be an object such as { "blocks": ["./blocks/gauge.mjs"] }`)
  const blocks = json.blocks ?? []
  if (!Array.isArray(blocks) || blocks.some((b) => typeof b !== 'string' || !b))
    throw new Error(`${file}: \`blocks\` must be a list of module paths`)
  return blocks as string[]
}

const within = (dir: string, p: string): boolean => {
  const rel = relative(dir, p)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

/** The real path of a module that sits in a subfolder of the config's folder. */
function inside(file: string, entry: string): string {
  const dir = realpathSync(dirname(file))
  const path = resolve(dir, entry)
  if (!existsSync(path)) throw new Error('does not exist')
  const target = realpathSync(path)
  if (!within(dir, target)) throw new Error('is outside the folder of the config')
  if (dirname(target) === dir)
    throw new Error('must sit in a subfolder of the config folder, such as ./blocks/')
  return target
}

/** Most files, and bytes, trust hashes in one config's module folders; more is refused. */
const MAX_FILES = 1000
const MAX_BYTES = 32 << 20

/**
 * Every file under `folder`, sorted, but `node_modules`. A link must point inside `folder`, and
 * not into a `node_modules`; a linked folder is not followed, since its files are reached by their
 * own path.
 */
function walk(folder: string, dir: string = folder, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules') continue
    const p = join(dir, name)
    let st = lstatSync(p)
    if (st.isSymbolicLink()) {
      const target = existsSync(p) ? realpathSync(p) : ''
      if (!target || !within(folder, target)) throw new Error(`${p} links outside ${folder}`)
      if (relative(folder, target).split(sep).includes('node_modules'))
        throw new Error(`${p} links into node_modules`)
      st = statSync(p)
      if (st.isDirectory()) continue
    }
    if (st.isDirectory()) walk(folder, p, out)
    else if (st.isFile()) out.push(p)
  }
  return out
}

/**
 * What trust covers for a config: its module paths, their real files, and one hash over the config
 * and every file in the modules' folders, each file as its path, length and own sha256.
 */
export function configHash(config: string): { entries: string[]; files: string[]; hash: string } {
  const entries = listed(config)
  const files = entries.map((entry) => {
    try {
      return inside(config, entry)
    } catch (e) {
      throw new Error(`${config}: block module "${entry}": ${messageOf(e)}`)
    }
  })
  const root = dirname(config)
  const all = [config, ...new Set([...new Set(files.map(dirname))].sort().flatMap((f) => walk(f)))]
  if (all.length > MAX_FILES + 1)
    throw new Error(
      `${config}: the module folders hold over ${MAX_FILES} files; trust covers no more`,
    )
  let bytes = 0
  const h = createHash('sha256')
  for (const f of all) {
    const data = readFileSync(f)
    bytes += data.length
    if (bytes > MAX_BYTES) throw new Error(`${config}: the module folders hold over 32 MB`)
    // A relative path into node_modules reaches files the hash skips.
    if (/['"]\.\.?\/[^'"\n]*node_modules/.test(data.toString('latin1')))
      throw new Error(`${f} imports a relative path into node_modules, which trust does not cover`)
    h.update(
      `${relative(root, f)}\0${data.length}\0${createHash('sha256').update(data).digest('hex')}\n`,
    )
  }
  return { entries, files, hash: `sha256:${h.digest('hex')}` }
}

/** The definitions a module's default export gives: one, a list, or a function of the API. */
async function definitions(target: string): Promise<unknown[]> {
  // The one run-time import in parley: a module a person trusted (tests/no-dynamic-code.test.ts).
  const mod = (await import(pathToFileURL(target).href)) as Record<string, unknown>
  if (mod.default === undefined) throw new Error('has no default export')
  const made =
    typeof mod.default === 'function'
      ? await (mod.default as (api: ExtensionApi) => unknown)(API)
      : mod.default
  return Array.isArray(made) ? made : [made]
}

/**
 * Loads the blocks the config for `start` names (see `configFor`), once per config, when a person
 * opted in (`extensionsOn`). `notify` gets a line naming the config and its modules before the
 * first module is imported. A config that is not trusted, or changed since it was, loads nothing:
 * `notify` gets a line saying how a person trusts it, and the document's custom types stay
 * unknown, so `check` and the rest fail on them as they do with no config. The hash is taken again
 * just before the imports, and a change refuses the load; a write after that is not seen. Returns
 * undefined when nothing loaded. An error names the module. A failure rolls the registry back to
 * what it was; a module's own side effects are not undone.
 */
export async function loadExtensions(
  start: string,
  env: Env,
  notify: (line: string) => void = () => {},
  cwd: string = start,
): Promise<Loaded | undefined> {
  if (!extensionsOn(env)) return undefined
  const config = configFor(start, env, cwd)
  if (!config) return undefined
  const done = loaded.get(config)
  if (done) return done
  const { entries, files, hash } = configHash(config)
  if (!entries.length) return undefined
  const t = openTrust(trustFile(), repoOf(config))
  if (t.problem) notify(`parley: ignoring ${trustFile()}: it ${t.problem}\n`)
  const state = trustState(config, hash, t.store)
  if (state !== 'trusted') {
    notify(
      `parley: not loading the blocks in ${config}: ${state === 'changed' ? 'it changed since it was trusted' : 'it is not trusted'}; a person who has read it and its modules can run: parley trust ${shellArg(dirname(config))}\n`,
    )
    return undefined
  }
  notify(
    `parley: loading ${entries.join(', ')} from ${config} (experimental); extension code runs with your rights\n`,
  )
  if (configHash(config).hash !== hash)
    throw new Error(`${config}: changed while loading; nothing was imported`)
  const types: string[] = []
  try {
    for (const [i, entry] of entries.entries()) {
      const at = `${config}: block module "${entry}"`
      try {
        for (const raw of await definitions(files[i]!)) {
          const def = defineBlock(raw as BlockDef)
          registerBlock(def)
          types.push(def.type)
          const bad = checkDoc(exampleDoc(def.example))
          if (bad.length) throw new Error(`the example of "${def.type}" fails check: ${bad[0]}`)
        }
      } catch (e) {
        throw new Error(`${at}: ${messageOf(e)}`)
      }
    }
  } catch (e) {
    for (const t of types) unregisterBlock(t)
    throw e
  }
  const result = { config, types }
  loaded.set(config, result)
  return result
}
