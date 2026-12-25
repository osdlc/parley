/**
 * The Claude skill bundle: the parley skill as one folder in the Agent Skills format
 * (https://agentskills.io/specification), which a person uploads to Claude as a zip
 * (claude.ai, Claude Desktop) or unzips into Claude Code's skills folder.
 *
 *   pnpm run claude-skill [--out <dir>]
 *
 * It reads the skill folder `pnpm run bundle` built, build/skill/parley/, and writes two things
 * to build/claude-skill/ (or `--out`):
 *
 * - `parley/`, the skill: every file of the built folder, with `parley.md` as `SKILL.md`. The
 *   folder is named after the skill, as the format requires. `SKILL.md` keeps the note's body
 *   and gets the frontmatter the format accepts and nothing else (`ALLOWED_KEYS`; an upload with
 *   any other key fails): the name, the description on one line, the license, a `compatibility`
 *   line on what the commands need, `metadata` with the version and the homepage, and
 *   `allowed-tools` as the spec's space-separated string. In every markdown file the skill call
 *   `/[[parley]]` becomes `/parley`, the command Claude Code gives a skill installed on its own.
 * - `parley-skill.zip`, that folder zipped with `parley/` as the zip's one top-level entry, so
 *   `unzip -d ~/.claude/skills/` lands it at `~/.claude/skills/parley/SKILL.md`.
 *
 * Then it checks what it wrote ({@link validateSkill}, {@link validateZip}): the frontmatter
 * against the format's rules, that the zip holds exactly the folder, that `parley.mjs` is still
 * executable after `unzip`, and that `parley.mjs` runs from the unpacked folder (`help`,
 * `--version` and `check` on an example). Any problem exits 1.
 *
 * The zip is made by the system `zip` and read back with `unzip`; both are on macOS and on the
 * Linux images CI uses. Its entries are sorted and carry fixed modes and times
 * ({@link pinEntries}), so the same source gives the same zip.
 */
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  failureText,
  firstLine,
  runChecked,
  spawnRunner,
  which,
  type CommandRunner,
} from '@osdlc/command-seam'
import { parse, stringify } from 'yaml'

import { readTree, staleIn } from './folder.ts'
import { CLAUDE_MARK, MARK, standaloneLinks } from './skill-notes.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const PKG = join(HERE, '..')
/** The skill's name: its folder's name, the frontmatter `name`, and the command in Claude Code. */
export const SKILL_NAME = 'parley'
/** The zip's file name. The version is inside, in `SKILL.md`'s metadata. */
export const ZIP = 'parley-skill.zip'
/** The built skill folder the bundle is made from. */
const SKILL = join(PKG, 'build', 'skill', SKILL_NAME)
/** Where the bundle goes without `--out`. */
const OUT = join(PKG, 'build', 'claude-skill')
/** The example `parley.mjs` runs `check` on from the unpacked folder. */
const EXAMPLE = 'examples/code/review-diff.json'
/** The license every parley manifest names. */
export const LICENSE = 'MIT OR Apache-2.0'
export const HOMEPAGE = 'https://osdlc.github.io/parley/'

/**
 * The frontmatter keys a claude.ai upload and the Skills API accept, the Agent Skills spec's
 * set. Claude Code ignores unknown keys; an upload fails on one.
 */
export const ALLOWED_KEYS = [
  'name',
  'description',
  'license',
  'compatibility',
  'metadata',
  'allowed-tools',
] as const
/** The spec's `name` rule: 1 to 64 lowercase letters, digits and single hyphens, not at an end. */
export const NAME_RULE = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const NAME_MAX = 64
export const DESCRIPTION_MAX = 1024
export const COMPATIBILITY_MAX = 500
/** The spec asks for a `SKILL.md` under 500 lines. */
export const LINES_MAX = 500
/** The Skills API's cap on an upload, uncompressed. */
export const UPLOAD_MAX = 30 * 1024 * 1024
/** Words the Skills API refuses in a skill's name. */
export const RESERVED_WORDS = ['anthropic', 'claude'] as const
/**
 * The mtime of every entry in the zip, so the same source gives the same zip bytes. The zip
 * format's DOS times start in 1980.
 */
export const ZIP_MTIME = new Date('2000-01-01T00:00:00Z')
/** An XML tag, which the format refuses in the name and the description. */
const TAG = /<[a-zA-Z/!?]/

/**
 * What the skill's commands need, for the `compatibility` field. The format asks for it only when
 * a skill has environment needs; this one runs a bundled program.
 */
export const COMPATIBILITY =
  'Runs its bundled parley.mjs with Node 22 or later (bun and deno work too). ' +
  'The review loop (`serve`, `open`, `answers --wait`) needs a local server the reviewer can reach, ' +
  'so in claude.ai only `check`, `render` and the editing commands work.'

/** The frontmatter `SKILL.md` carries. */
export interface SkillFrontmatter {
  name: string
  description: string
  license: string
  compatibility: string
  metadata: Record<string, string>
  'allowed-tools': string
}

/** The frontmatter block and the body of a note. Throws when the note has no frontmatter. */
export function splitNote(text: string): { frontmatter: Record<string, unknown>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (!m) throw new Error('the note has no frontmatter')
  const parsed: unknown = parse(m[1]!)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new Error('the frontmatter is not a map')
  return { frontmatter: parsed as Record<string, unknown>, body: text.slice(m[0].length) }
}

/** `text` on one line: every run of whitespace, a line break included, is one space. */
export const oneLine = (text: string): string => text.trim().replace(/\s+/g, ' ')

/**
 * `SKILL.md` from the parley skill note as the build ships it: the format's frontmatter from the
 * note's, and the body with the mark and the skill call rendered.
 */
export function skillMd(parleyMd: string, version: string): string {
  const { frontmatter, body } = splitNote(parleyMd)
  const description = frontmatter.description
  if (typeof description !== 'string') throw new Error('parley.md has no description')
  const tools = frontmatter['allowed-tools']
  const allowedTools = Array.isArray(tools)
    ? tools.map(String).join(' ')
    : typeof tools === 'string'
      ? oneLine(tools)
      : undefined
  if (!allowedTools) throw new Error('parley.md has no allowed-tools')
  const out: SkillFrontmatter = {
    name: SKILL_NAME,
    description: oneLine(description),
    license: LICENSE,
    compatibility: COMPATIBILITY,
    metadata: { version, homepage: HOMEPAGE },
    'allowed-tools': allowedTools,
  }
  // lineWidth 0: a long description stays one scalar, quoted where YAML needs it, not folded.
  const yaml = stringify(out, { lineWidth: 0 })
  return `---\n${yaml}---\n\n<!-- ${CLAUDE_MARK} -->\n${standaloneLinks(body)}`
}

/**
 * A markdown file beside `SKILL.md` as the bundle ships it: the export's mark, when the file has
 * one, becomes the bundle's, and the skill call is rendered.
 */
export const bundleNote = (text: string): string =>
  standaloneLinks(text.replace(`<!-- ${MARK} -->`, `<!-- ${CLAUDE_MARK} -->`))

/**
 * Why the folder `dir` is not a skill the format accepts, as the version `version` of parley:
 * each rule the format states that it breaks. Empty when it is.
 */
export function validateSkill(dir: string, version: string): string[] {
  const problems: string[] = []
  const files = readTree(dir)
  const md = files.get('SKILL.md')
  if (!md) return [`${dir} has no SKILL.md`]
  if (files.has('parley.md')) problems.push('parley.md is still there beside SKILL.md')
  let fm: Record<string, unknown>
  let body: string
  try {
    ;({ frontmatter: fm, body } = splitNote(md.toString('utf8')))
  } catch (e) {
    return [`SKILL.md: ${e instanceof Error ? e.message : String(e)}`]
  }
  const allowed = new Set<string>(ALLOWED_KEYS)
  for (const key of Object.keys(fm))
    if (!allowed.has(key))
      problems.push(`SKILL.md frontmatter has the key ${key}, which an upload refuses`)
  const name = fm.name
  if (typeof name !== 'string' || !NAME_RULE.test(name) || name.length > NAME_MAX)
    problems.push(
      `name ${JSON.stringify(name)} is not 1 to ${NAME_MAX} lowercase letters, digits and single hyphens`,
    )
  else if (name !== basename(dir))
    problems.push(`name ${name} is not the folder's name ${basename(dir)}`)
  else
    for (const word of RESERVED_WORDS)
      if (name.includes(word)) problems.push(`name ${name} holds the reserved word ${word}`)
  const description = fm.description
  if (
    typeof description !== 'string' ||
    !description.length ||
    description.length > DESCRIPTION_MAX
  )
    problems.push(`description is not 1 to ${DESCRIPTION_MAX} characters`)
  else if (TAG.test(description)) problems.push('description holds an XML tag')
  if (typeof name === 'string' && TAG.test(name)) problems.push('name holds an XML tag')
  const compatibility = fm.compatibility
  if (
    compatibility !== undefined &&
    (typeof compatibility !== 'string' ||
      !compatibility.length ||
      compatibility.length > COMPATIBILITY_MAX)
  )
    problems.push(`compatibility is not 1 to ${COMPATIBILITY_MAX} characters`)
  if (fm.license !== undefined && typeof fm.license !== 'string')
    problems.push('license is not a string')
  const tools = fm['allowed-tools']
  if (tools !== undefined && typeof tools !== 'string')
    problems.push('allowed-tools is not a space-separated string')
  const metadata = fm.metadata
  if (metadata !== undefined) {
    if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata))
      problems.push('metadata is not a map')
    else {
      for (const [k, v] of Object.entries(metadata))
        if (typeof v !== 'string') problems.push(`metadata.${k} is not a string`)
      if ((metadata as Record<string, unknown>).version !== version)
        problems.push(`metadata.version is not ${version}`)
    }
  }
  const lines = md.toString('utf8').split('\n').length
  if (lines > LINES_MAX)
    problems.push(`SKILL.md has ${lines} lines; the format asks for under ${LINES_MAX}`)
  if (!body.trim()) problems.push('SKILL.md has no body')
  for (const [rel, data] of files)
    if (rel.endsWith('.md') && data.toString('utf8').includes('/[['))
      problems.push(`${rel} still has an unrendered skill call /[[...]]`)
  let total = 0
  for (const data of files.values()) total += data.byteLength
  if (total >= UPLOAD_MAX)
    problems.push(`the folder is ${total} bytes; an upload must be under ${UPLOAD_MAX}`)
  return problems
}

/**
 * Why `zip` is not the folder `dir` zipped the way an upload wants it: every entry under one
 * top-level folder named as `dir` is, the same files byte for byte once `unzip` extracts it, and
 * `parley.mjs` executable. Empty when it is. `unzip` must be installed.
 */
export function validateZip(
  zip: string,
  dir: string,
  unzip: CommandRunner = spawnRunner('unzip'),
): string[] {
  const problems: string[] = []
  const name = basename(dir)
  const list = runChecked(unzip, ['-Z1', zip], { cwd: dirname(zip) })
  const entries = list.stdout.split('\n').filter(Boolean)
  if (!entries.length) problems.push('the zip is empty')
  const outside = entries.filter((e) => e !== `${name}/` && !e.startsWith(`${name}/`))
  if (outside.length) problems.push(`entries outside ${name}/: ${outside.slice(0, 5).join(', ')}`)
  const tmp = mkdtempSync(join(tmpdir(), 'parley-claude-skill-'))
  try {
    runChecked(unzip, ['-q', zip, '-d', tmp], { cwd: tmp })
    const stale = staleIn(readTree(dir), readTree(join(tmp, name)))
    if (stale.length)
      problems.push(`the zip differs from the folder at ${stale.slice(0, 5).join(', ')}`)
    const mjs = join(tmp, name, 'parley.mjs')
    if (existsSync(mjs) && !(statSync(mjs).mode & 0o111))
      problems.push('parley.mjs is not executable once unzipped')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  return problems
}

/**
 * Gives every file and folder under the skill folder `dir` the mode and mtime the zip should
 * carry: 755 for folders and `parley.mjs`, 644 for the rest, and {@link ZIP_MTIME}. Returns their
 * paths from `dir`'s parent, sorted, folders included, for `zip` to add in that order.
 */
export function pinEntries(dir: string): string[] {
  const name = basename(dir)
  const folders = new Set<string>([name])
  const entries: string[] = []
  for (const rel of readTree(dir).keys()) {
    const parts = rel.split('/')
    for (let i = 1; i < parts.length; i++) folders.add(`${name}/${parts.slice(0, i).join('/')}`)
    chmodSync(join(dir, rel), rel === 'parley.mjs' ? 0o755 : 0o644)
    entries.push(`${name}/${rel}`)
  }
  for (const folder of folders) chmodSync(join(dirname(dir), folder), 0o755)
  const all = [...folders, ...entries].sort()
  for (const rel of all) utimesSync(join(dirname(dir), rel), ZIP_MTIME, ZIP_MTIME)
  return all
}

/** What a build wrote. */
export interface Built {
  /** The skill folder. */
  dir: string
  /** The zip. */
  zip: string
  /** The folder's files, by `/`-separated path. */
  files: string[]
  /** The folder's bytes, uncompressed. */
  bytes: number
  /** The zip's bytes. */
  zipBytes: number
}

/**
 * Builds the bundle from the skill folder `skill` into `out`: `<out>/parley/` and
 * `<out>/parley-skill.zip`, then checks both and runs `parley.mjs` from the folder. Throws on a
 * problem, with every problem found in the message.
 */
export function buildClaudeSkill(skill: string, out: string, version: string): Built {
  if (!existsSync(join(skill, 'parley.md')) || !existsSync(join(skill, 'parley.mjs')))
    throw new Error(`${skill} is not the built skill folder; run pnpm run bundle first`)
  if (!which('zip') || !which('unzip')) throw new Error('zip and unzip must be installed')
  const dir = join(out, SKILL_NAME)
  const zip = join(out, ZIP)
  // Only what the build writes: `--out` may be a folder that holds other things.
  rmSync(dir, { recursive: true, force: true })
  rmSync(zip, { force: true })
  mkdirSync(out, { recursive: true })
  cpSync(skill, dir, { recursive: true })
  rmSync(join(dir, 'parley.md'))
  writeFileSync(
    join(dir, 'SKILL.md'),
    skillMd(readFileSync(join(skill, 'parley.md'), 'utf8'), version),
  )
  for (const [rel, data] of readTree(dir))
    if (rel.endsWith('.md') && rel !== 'SKILL.md')
      writeFileSync(join(dir, rel), bundleNote(data.toString('utf8')))
  runChecked(spawnRunner('zip'), ['-X', '-q', ZIP, ...pinEntries(dir)], {
    cwd: out,
    // -X leaves only the DOS time in an entry, which zip writes in local time.
    env: { TZ: 'UTC' },
  })

  const problems = [...validateSkill(dir, version), ...validateZip(zip, dir)]
  const node = spawnRunner(process.execPath)
  const runs: [string[], (stdout: string) => boolean][] = [
    [['help'], (s) => s.includes('loop')],
    [['--version'], (s) => s.startsWith(`${version} `)],
    [['check', EXAMPLE], () => true],
  ]
  for (const [args, ok] of runs) {
    const r = node.run([join(dir, 'parley.mjs'), ...args], { cwd: dir, timeoutMs: 60_000 })
    if (r.exitCode !== 0 || !ok(r.stdout))
      problems.push(
        `parley.mjs ${args.join(' ')} failed in the unpacked folder: ${firstLine(r.exitCode === 0 ? r.stdout : failureText(r), `exit ${r.exitCode}`)}`,
      )
  }
  if (problems.length) throw new Error(`the bundle has problems:\n- ${problems.join('\n- ')}`)

  const files = readTree(dir)
  let bytes = 0
  for (const data of files.values()) bytes += data.byteLength
  return { dir, zip, files: [...files.keys()].sort(), bytes, zipBytes: statSync(zip).size }
}

/** `--out <dir>`, resolved against the directory pnpm was started in, or the default. */
function outArg(argv: readonly string[]): string {
  const i = argv.indexOf('--out')
  if (i < 0) return OUT
  const v = argv[i + 1]
  if (v === undefined || v.startsWith('--')) throw new Error('--out needs a folder')
  return resolve(process.env.INIT_CWD ?? process.cwd(), v)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { version } = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as {
      version: string
    }
    const built = buildClaudeSkill(SKILL, outArg(process.argv.slice(2)), version)
    const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`
    process.stdout.write(
      `claude-skill: wrote ${relative(PKG, built.dir)}/ (${built.files.length} files, ${kb(built.bytes)}) and ${relative(PKG, built.zip)} (${kb(built.zipBytes)}); SKILL.md, the zip and parley.mjs check out\n`,
    )
  } catch (e) {
    process.stderr.write(`claude-skill: ${e instanceof Error ? e.message : String(e)}\n`)
    process.exitCode = 1
  }
}
