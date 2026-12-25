/**
 * Rebuilds the plugin packs in packs/ from the plugin notes and the built skill folder.
 * osdlc/marketplace copies the packs from there and lists them as `parley@osdlc`. They are not at
 * the repository root, where the manifests would make this repository a marketplace too.
 *
 *   node scripts/build-packs.ts
 *
 * Steps:
 *
 * 1. Set `version` in the plugin note, plugin/plugins/parley/parley.md, to the package's version,
 *    so the packs carry it.
 * 2. Build the skill folder: `pnpm --filter @osdlc/parley run bundle` writes
 *    packages/ts/parley/build/skill/parley/ (parley.mjs, the examples, the docs and the notes).
 *    PARLEY_BUILD_COMMIT is HEAD, so the build stamp names HEAD without a `-dirty` mark: the
 *    version bump in the working tree is the only change.
 * 3. Assemble the Skillwright vault in build/plugin-vault/: plugin/ (skillwright.md and the notes)
 *    with the skill folder in plugins/parley/skills/parley/. Run `scripts/skillwright build` on it
 *    with `--out build/packs/`.
 * 4. Replace packs/ (.claude-plugin, .agents, .cursor-plugin and .pi in it) with the output, and
 *    THIRD-PARTY-NOTICES at the root with the skill folder's, the licenses of the packages
 *    `parley.mjs` bundles. No pack file is left executable: the Version Packages pull request is
 *    committed through the GitHub API, and the commit step refuses any changed file with an
 *    executable mode. The skill runs `parley.mjs` as `node parley.mjs`.
 * 5. Check the result: every pack's manifest names the package's version, every pack's
 *    `parley.mjs` is the built one, its stamp names HEAD, and no pack file is executable.
 *
 * `pnpm run version-packages` runs this after `changeset version`, so the Version Packages pull
 * request carries the packs for the version it releases. The checked-in packs otherwise change
 * only when a maintainer runs it by hand.
 */
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const PACKAGE = join(ROOT, 'packages', 'ts', 'parley')
const PLUGIN_NOTE = join(ROOT, 'plugin', 'plugins', 'parley', 'parley.md')
const SKILL = join(PACKAGE, 'build', 'skill', 'parley')
const VAULT = join(ROOT, 'build', 'plugin-vault')
const OUT = join(ROOT, 'build', 'packs')
/** The committed packs. osdlc/marketplace's plugins.json names this folder as parley's `path`. */
const DEST = join(ROOT, 'packs')
const NOTICES = 'THIRD-PARTY-NOTICES'

/** The folders Skillwright builds, one per harness, and the manifest in each that holds the version. */
export const PACKS: readonly { root: string; manifest: string; skill: string }[] = [
  {
    root: '.claude-plugin',
    manifest: '.claude-plugin/packs/parley/.claude-plugin/plugin.json',
    skill: '.claude-plugin/packs/parley/skills/parley',
  },
  {
    root: '.agents',
    manifest: '.agents/packs/parley/.codex-plugin/plugin.json',
    skill: '.agents/packs/parley/skills/parley',
  },
  {
    root: '.cursor-plugin',
    manifest: '.cursor-plugin/packs/parley/.cursor-plugin/plugin.json',
    skill: '.cursor-plugin/packs/parley/skills/parley',
  },
  {
    root: '.pi',
    manifest: '.pi/packs/parley/package.json',
    skill: '.pi/packs/parley/skills/parley-parley',
  },
]

/** `note` with its frontmatter `version:` line set to `version`. Throws when the note has none. */
export function withNoteVersion(note: string, version: string): string {
  const line = /^version:[^\n]*$/m
  if (!line.test(note)) throw new Error('the plugin note has no version: line in its frontmatter')
  return note.replace(line, `version: ${version}`)
}

/**
 * Why the built packs in `dir` do not match `version` and the skill's `bundle`: a manifest whose
 * `version` differs, a missing pack, or a `parley.mjs` that is not the built one. Empty when all
 * is well.
 */
export function packProblems(
  dir: string,
  version: string,
  bundle: Buffer,
  read: (path: string) => Buffer | undefined,
): string[] {
  const problems: string[] = []
  for (const pack of PACKS) {
    const manifest = read(join(dir, pack.manifest))
    if (!manifest) {
      problems.push(`${pack.manifest} is missing`)
      continue
    }
    const v = (JSON.parse(manifest.toString('utf8')) as { version?: string }).version
    if (v !== version)
      problems.push(`${pack.manifest} has version ${v ?? '(none)'}, not ${version}`)
    const mjs = read(join(dir, pack.skill, 'parley.mjs'))
    if (!mjs) problems.push(`${pack.skill}/parley.mjs is missing`)
    else if (!mjs.equals(bundle)) problems.push(`${pack.skill}/parley.mjs is not the built bundle`)
  }
  return problems
}

/** The files under `dir` with an executable bit set. */
export function executableFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    if (statSync(path).mode & 0o111) found.push(path)
  }
  return found
}

/** Clears the executable bits of every file under `dir`, and returns the paths it changed. */
export function dropExecutable(dir: string): string[] {
  const changed = executableFiles(dir)
  for (const path of changed) chmodSync(path, statSync(path).mode & 0o666)
  return changed
}

/** The environment that makes the bundle's build stamp name `head` as given. */
export const bundleEnv = (head: string): Record<string, string> => ({ PARLEY_BUILD_COMMIT: head })

/** Why the bundle's build stamp (`<id> <date> <commit>`) does not name `head`: empty when it does. */
export function stampProblems(bundle: string, head: string): string[] {
  const short = head.slice(0, 12)
  const found = new RegExp(`\\d{4}-\\d{2}-\\d{2} ${short}(-dirty)?(?![0-9a-f])`).exec(bundle)
  if (!found) return [`parley.mjs has no build stamp naming ${short}`]
  return found[1] ? [`parley.mjs's build stamp names ${short} as dirty`] : []
}

const readOrUndefined = (path: string): Buffer | undefined =>
  existsSync(path) ? readFileSync(path) : undefined

function run(binary: string, args: string[], cwd: string, env: Record<string, string> = {}): void {
  process.stderr.write(`build-packs: ${binary} ${args.join(' ')}\n`)
  execFileSync(binary, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as {
    version: string
  }
  writeFileSync(PLUGIN_NOTE, withNoteVersion(readFileSync(PLUGIN_NOTE, 'utf8'), version))

  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
  run('pnpm', ['--filter', '@osdlc/parley', 'run', 'bundle'], ROOT, bundleEnv(head))
  if (!existsSync(join(SKILL, 'parley.mjs'))) throw new Error(`${SKILL} has no parley.mjs`)

  rmSync(VAULT, { recursive: true, force: true })
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(VAULT, { recursive: true })
  cpSync(join(ROOT, 'plugin'), VAULT, { recursive: true })
  cpSync(SKILL, join(VAULT, 'plugins', 'parley', 'skills', 'parley'), { recursive: true })
  run(
    join(ROOT, 'scripts', 'skillwright'),
    ['build', '--yes', '--config', join(VAULT, 'skillwright.md'), '--out', OUT],
    ROOT,
  )

  const built = readdirSync(OUT)
  const unexpected = built.filter((name) => !PACKS.some((p) => p.root === name))
  if (unexpected.length)
    throw new Error(`skillwright built ${unexpected.join(', ')}, which no pack owns`)
  rmSync(DEST, { recursive: true, force: true })
  cpSync(OUT, DEST, { recursive: true })
  dropExecutable(DEST)
  cpSync(join(SKILL, NOTICES), join(ROOT, NOTICES))

  const bundle = readFileSync(join(SKILL, 'parley.mjs'))
  const problems = [
    ...packProblems(DEST, version, bundle, readOrUndefined),
    ...stampProblems(bundle.toString('utf8'), head),
    ...executableFiles(DEST).map((path) => `${path} is executable`),
  ]
  if (problems.length) {
    process.stderr.write(`build-packs: ${problems.join('\n  ')}\n`)
    process.exit(1)
  }
  process.stdout.write(`build-packs: ${PACKS.length} packs at version ${version}, and ${NOTICES}\n`)
}
