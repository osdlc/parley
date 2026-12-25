/**
 * Copies parley's plugin packs into a checkout of osdlc/marketplace, where it installs as
 * `parley@osdlc`.
 *
 *   node scripts/publish-marketplace.ts <parley checkout> <marketplace checkout>
 *
 * For each harness:
 *
 * - `packs/parley/` in the marketplace is replaced with the pack in the parley checkout, plus
 *   LICENSE-MIT and LICENSE-APACHE. The marketplace's own LICENSE has other terms, so parley's
 *   pack carries its own.
 * - The `parley` entry in the harness's marketplace manifest is replaced, or added in name order,
 *   with the pack's version where the other entries carry one. Pi has no marketplace manifest.
 *
 * Nothing else in the marketplace changes: its other plugins, `sdlc` and `craft`, are published
 * there by their own repositories (sksizer/dev and osdlc/skills), which leave parley alone in the
 * same way. osdlc/skills' scripts/publish-marketplace.mjs does the same for craft.
 */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const PLUGIN = 'parley'

const LICENSES = ['LICENSE-MIT', 'LICENSE-APACHE']

/** Where each harness keeps its packs, its marketplace manifest and a pack's own manifest. */
export const HARNESSES: readonly {
  packs: string
  marketplace: string | undefined
  manifest: string
}[] = [
  {
    packs: '.claude-plugin/packs',
    marketplace: '.claude-plugin/marketplace.json',
    manifest: '.claude-plugin/plugin.json',
  },
  {
    packs: '.agents/packs',
    marketplace: '.agents/plugins/marketplace.json',
    manifest: '.codex-plugin/plugin.json',
  },
  {
    packs: '.cursor-plugin/packs',
    marketplace: '.cursor-plugin/marketplace.json',
    manifest: '.cursor-plugin/plugin.json',
  },
  { packs: '.pi/packs', marketplace: undefined, manifest: 'package.json' },
]

export interface Entry {
  name: string
  version?: string
  [key: string]: unknown
}
export interface Marketplace {
  plugins?: Entry[]
  [key: string]: unknown
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

/**
 * `target` with parley's entry from `source`. An entry that is there keeps its place; a new one
 * goes in name order. Every other entry and field of `target` stays as it is.
 */
export function mergeEntry(target: Marketplace, source: Marketplace, version: string): Marketplace {
  const built = source.plugins?.find((e) => e.name === PLUGIN)
  if (!built) throw new Error(`the parley checkout's marketplace manifest has no ${PLUGIN} entry`)
  const plugins = [...(target.plugins ?? [])]
  const entry: Entry = plugins.some((e) => typeof e.version === 'string')
    ? { ...built, version }
    : built
  const at = plugins.findIndex((e) => e.name === PLUGIN)
  if (at >= 0) plugins[at] = entry
  else {
    const next = plugins.findIndex((e) => e.name > PLUGIN)
    plugins.splice(next < 0 ? plugins.length : next, 0, entry)
  }
  return { ...target, plugins }
}

/** Publish the packs in `parley` into `marketplace`. Returns the version they carry. */
export function publish(parley: string, marketplace: string): string {
  // Read and check everything first, so a bad checkout changes nothing.
  const packs = HARNESSES.map((h) => {
    const dir = join(parley, h.packs, PLUGIN)
    const { version } = readJson(join(dir, h.manifest)) as { version?: string }
    if (!version) throw new Error(`${join(h.packs, PLUGIN, h.manifest)} has no version`)
    return { ...h, dir, version }
  })
  const versions = [...new Set(packs.map((p) => p.version))]
  if (versions.length !== 1) throw new Error(`the packs differ in version: ${versions.join(', ')}`)
  const version = versions[0]!
  const manifests = packs.flatMap((p) => {
    if (!p.marketplace) return []
    const path = join(marketplace, p.marketplace)
    if (!existsSync(path)) throw new Error(`${path} is missing: is this osdlc/marketplace?`)
    const source = readJson(join(parley, p.marketplace)) as Marketplace
    return [{ path, merged: mergeEntry(readJson(path) as Marketplace, source, version) }]
  })
  for (const license of LICENSES)
    if (!existsSync(join(parley, license))) throw new Error(`${license} is missing`)

  for (const p of packs) {
    const dest = join(marketplace, p.packs, PLUGIN)
    rmSync(dest, { recursive: true, force: true })
    cpSync(p.dir, dest, { recursive: true })
    for (const license of LICENSES) cpSync(join(parley, license), join(dest, license))
  }
  for (const { path, merged } of manifests)
    writeFileSync(path, `${JSON.stringify(merged, undefined, 2)}\n`)
  return version
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [parley, marketplace] = process.argv.slice(2)
  if (!parley || !marketplace) {
    process.stderr.write('usage: publish-marketplace.ts <parley checkout> <marketplace checkout>\n')
    process.exit(2)
  }
  // The version alone, so the workflow can read it.
  process.stdout.write(`${publish(resolve(parley), resolve(marketplace))}\n`)
}
