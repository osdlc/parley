/**
 * Build what the parley plugin's `parley` skill ships: `parley.mjs`, one self-contained ESM file
 * with every dependency inlined (`@osdlc/cli-tool`, `@osdlc/command-seam`, commander), so it
 * runs under bun, node 22+ and deno with nothing installed beside it; `examples/`, copied
 * from this package so the skill's test documents have one source; the docs in `DOCS`, copied
 * from `docs/guide/` to the skill folder's top level; and the hand-written notes in `HAND`, copied from
 * `plugin/plugins/parley/skills/parley/` with a do-not-edit mark. The page, its styles and its script are strings
 * in the source, so nothing else is needed at run time. The local build also writes the field
 * reference, `docs/guide/blocks.md` and `docs/guide/schema.json` (`scripts/reference.ts`). The skill does not
 * ship them: `parley schema` prints both. A file in `plugin/plugins/parley/skills/parley/` that is not in `HAND`
 * fails the build.
 *
 * The skill folder is written to `build/skill/parley/` in this package, for the tests, `size`, the
 * gate and the plugin packs (the Skillwright build reads it). Nothing generated is committed.
 * The hand-written notes are marked as generated (`scripts/skill-notes.ts`), so a copy of the
 * folder elsewhere is not edited in place.
 *
 * The skill folder also holds `THIRD-PARTY-NOTICES` (`scripts/third-party.ts`): the packages
 * the bundle inlines, from esbuild's metafile, with their license texts. The bundles have no
 * `share` or `revoke` command (`shareOff`).
 *
 * The build stamp is `<id> <date> <commit>`: the id is a digest of the bundle, the date the day it
 * was first built and the commit this repository's HEAD then (`-dirty` with uncommitted changes
 * under the package or plugin/). An unchanged bundle keeps the date and commit of the build it
 * replaces, so a rebuild of unchanged code gives the same bytes. `PARLEY_STAMP_FROM=<file>` names
 * another earlier build to keep them from, for a copy of the folder kept elsewhere.
 * `PARLEY_BUILD_COMMIT=<sha>` names the commit as given, with no dirty check (`build-commit.ts`).
 *
 * `--dist` builds the npm package's `dist/` instead: the bin (`parley.js`), the library
 * (`index.js`) and the sidecar (`server.js`), bundled with every dependency inlined and sharing
 * chunks; the page library (`page.js`), built apart for the browser (`buildPage`); and the
 * declarations of all three libraries. The package has no runtime dependencies.
 *
 * esbuild bundles and minifies, keeping function and class names. A bundled CommonJS dependency
 * (commander) calls `require` for node builtins, which an ES module lacks, so every output file
 * starts with `REQUIRE`, a `require` made by `createRequire`.
 *
 *   pnpm run bundle                      # write the reference and build/skill/
 *   pnpm run bundle --out <dir>          # the skill folder into <dir>; build/skill/ and the reference untouched
 *   pnpm run bundle:check                # exit 1 if the reference is stale or a note is malformed
 *   pnpm run build                       # write dist/ for the npm package
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, normalize, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { spawnRunner } from '@osdlc/command-seam'
import { Git } from '@osdlc/typed-git'
import { build, type BuildOptions, type Plugin } from 'esbuild'

import { INDEX_CSS, INDEX_SCRIPT } from '../src/lib/index-page.ts'
import { SERVER_SCRIPT } from '../src/lib/server-page.ts'
import { minifyCss } from '../src/lib/page/minify.ts'
import { SHARED_CSS } from '../src/lib/page/corner.ts'
import { CLIENT } from '../src/lib/page/client.ts'
import { CSS } from '../src/lib/page/styles.ts'
import { enumsIn, NOTES_FILE, proseOf } from '../src/lib/notes-types.ts'
import { BLOCK_NOTES, PART_NOTES } from '../src/lib/reference-notes.ts'
import { BUILD_COMMIT_ENV, buildCommit } from './build-commit.ts'
import { readTree, writeExactly, type Contents } from './folder.ts'
import { referenceFiles } from './reference.ts'
import { repoRoot } from './repo-root.ts'
import { markNote as shipNote } from './skill-notes.ts'
import { NOTICES, noticesText } from './third-party.ts'

if (process.env.PARLEY_UNMINIFIED) {
  process.stderr.write('bundle: PARLEY_UNMINIFIED is for source runs; a build always minifies\n')
  process.exit(1)
}

const HERE = dirname(fileURLToPath(import.meta.url))
const PKG = join(HERE, '..')
const REPO = repoRoot(PKG)
/** The hand-written skill notes. */
const NOTES = join(REPO, 'plugin', 'plugins', 'parley', 'skills', 'parley')
/** The local build of the skill folder. */
const LOCAL = join(PKG, 'build', 'skill')
const { version } = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as {
  version: string
}

function fail(message: string): never {
  process.stderr.write(`bundle: ${message}\n`)
  process.exit(1)
}

/** What both builds share: one ESM file per entry for node, every dependency inlined. */
const REQUIRE =
  "import { createRequire as __parleyCreateRequire } from 'node:module';\nconst require = __parleyCreateRequire(import.meta.url);"
/**
 * The build stamp, `<id> <date> <commit>`, goes in after the build: the output holds a
 * placeholder, the id is a digest of the output with it in place, and then the stamp replaces it.
 * The date and commit are kept from the last build when the id is the same, so `--check` passes on
 * unchanged code.
 */
const STAMP = '@@PARLEY_BUILD@@'
function stamp(texts: string[], lastBuild = ''): (text: string) => string {
  const id = createHash('sha256').update(texts.join('\0')).digest('hex').slice(0, 12)
  const last = new RegExp(`${id} (\\d{4}-\\d{2}-\\d{2})(?: ([0-9a-f]{12}(?:-dirty)?))?`).exec(
    lastBuild,
  )
  const date = last?.[1] ?? new Date().toISOString().slice(0, 10)
  const commit = buildCommit(process.env[BUILD_COMMIT_ENV], () =>
    last ? (last[2] ?? headCommit()) : headCommit(),
  )
  const value = [id, date, commit].filter(Boolean).join(' ')
  return (text) => text.replaceAll(STAMP, value)
}

/**
 * This repository's HEAD, 12 hex digits or the whole sha with `full`, with `-dirty` when the
 * source has uncommitted changes; '' outside git.
 */
function headCommit(full = false): string {
  try {
    const git = new Git(REPO)
    const sha = git.resolveRef('HEAD')
    if (!sha) return ''
    const dirty = git.statusPorcelain({ paths: [relative(REPO, PKG), 'plugin'] }).length > 0
    return `${full ? sha : sha.slice(0, 12)}${dirty ? '-dirty' : ''}`
  } catch {
    return ''
  }
}

/**
 * The words of the field notes (`reference-notes.ts`, ~39 KB) are written to `reference-notes.json` beside each
 * output and read at run time, so they stay out of the bundle. This swaps `notes-source.ts`, which
 * imports them, for `notes-file.ts`, which reads the file. The enums (data) are baked into the
 * bundle with `__PARLEY_ENUMS__`.
 */
const NOTES_JSON = NOTES_FILE
const notesText = (): string => `${JSON.stringify(proseOf({ PART_NOTES, BLOCK_NOTES }), null, 2)}\n`
const notesFile: Plugin = {
  name: 'notes-file',
  setup(b) {
    const source = join(PKG, 'src', 'lib', 'notes-source.ts')
    b.onResolve({ filter: /notes-source\.ts$/ }, (args) =>
      join(args.resolveDir, args.path) === source
        ? { path: join(PKG, 'src', 'lib', 'notes-file.ts') }
        : undefined,
    )
  },
}
/**
 * The bundles have no `share` or `revoke` command: they build `share-off.ts`, which adds no
 * command, in place of `share.ts`.
 */
const shareOff: Plugin = {
  name: 'share-off',
  setup(b) {
    const source = join(PKG, 'src', 'commands', 'share.ts')
    b.onResolve({ filter: /share\.ts$/ }, (args) =>
      join(args.resolveDir, args.path) === source
        ? { path: join(PKG, 'src', 'commands', 'share-off.ts') }
        : undefined,
    )
  },
}
/**
 * The index stylesheet starts as the page stylesheet does (`SHARED_CSS`). The bundle bakes in only the
 * index's own rules and the length of the shared prefix (`index-page.ts` takes the prefix from the
 * page stylesheet), so that part is in the output once.
 */
const SHARED = minifyCss(SHARED_CSS)
if (!CSS.startsWith(SHARED) || !INDEX_CSS.startsWith(SHARED))
  fail('the page and index stylesheets no longer start with the rules they share')
/**
 * The browser build of the page library (`src/page.ts`, `dist/page.js` and `browser/`): each
 * Node-only import the renderer reaches resolves to a stand-in in `src/browser/`. `node:path` and
 * `node:crypto` are working posix and sha256 versions; the rest throw if called, and the render and
 * check paths never call them.
 */
const BROWSER = join(PKG, 'src', 'browser')
const browserNode: Plugin = {
  name: 'browser-node',
  setup(b) {
    const own: Record<string, string> = { 'node:path': 'path.ts', 'node:crypto': 'crypto.ts' }
    b.onResolve({ filter: /^(node:|@osdlc\/(command-seam|etag-write)$)/ }, (args) => ({
      path: join(BROWSER, own[args.path] ?? 'no-node.ts'),
    }))
  },
}
const common: BuildOptions = {
  plugins: [notesFile, shareOff],
  // The page script and the page's and index's stylesheets are minified here once
  // (src/lib/page/minify.ts) and baked in, so the shipped code holds only the minified text and no
  // esbuild call.
  define: {
    __PARLEY_VERSION__: JSON.stringify(version),
    __PARLEY_BUILD__: JSON.stringify(STAMP),
    __PARLEY_CLIENT__: JSON.stringify(CLIENT),
    __PARLEY_CSS__: JSON.stringify(CSS),
    __PARLEY_INDEX_CSS__: JSON.stringify(INDEX_CSS.slice(SHARED.length)),
    __PARLEY_SHARED_LEN__: String(SHARED.length),
    __PARLEY_INDEX_SCRIPT__: JSON.stringify(INDEX_SCRIPT),
    __PARLEY_SERVER_SCRIPT__: JSON.stringify(SERVER_SCRIPT),
    __PARLEY_ENUMS__: JSON.stringify(enumsIn({ PART_NOTES, BLOCK_NOTES })),
  },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  banner: { js: REQUIRE },
  // Minified with names kept: stack traces and error messages still show function and class names.
  // esbuild drops comments except legal ones (`@license`, `/*!`), which stay.
  minify: true,
  keepNames: true,
  logLevel: 'error',
}

if (process.argv.includes('--dist')) {
  await buildDist(join(PKG, 'dist'))
  process.exit(process.exitCode ?? 0)
}

const checking = process.argv.includes('--check')
/**
 * `--out <dir>`: the skill folder is built there, and the local build and the reference in
 * `docs/guide/` are left as they are. For a build another program wants for itself
 * (`export-dev.ts`) while the tests read the local build.
 */
const outArg = (() => {
  const i = process.argv.indexOf('--out')
  if (i < 0) return undefined
  const v = process.argv[i + 1]
  if (v === undefined || v.startsWith('--')) fail('--out needs a folder')
  if (checking) fail('--out does not go with --check')
  const dir = resolve(process.env.INIT_CWD ?? process.cwd(), v)
  // The build empties the folder first, so only an empty one or an earlier skill build is taken.
  if (existsSync(dir) && readdirSync(dir).length && !existsSync(join(dir, 'parley.mjs')))
    fail(`--out ${v} is not empty and holds no skill build; name a new folder`)
  return dir
})()

/** Files under `docs/guide/` the skill ships beside `parley.md`. */
const DOCS = [
  'glossary.md',
  'answers.md',
  ...['concepts', 'ids', 'loop', 'writing', 'json', 'trust', 'keep'].map((t) => `help-${t}.txt`),
]
/** The skill's hand-written files, from `plugin/plugins/parley/skills/parley/`. */
const HAND = ['parley.md', 'loop.md', 'writing.md']
/** The user guide folder, where the shipped docs and the generated reference live. */
const GUIDE = join(PKG, 'docs', 'guide')
/** The generated reference, by name under `docs/guide/`. */
const REFERENCE = await referenceFiles(GUIDE)

/** A hand-written note as the parley plugin ships it, marked as generated. */
function markNote(name: string, text: string): string {
  try {
    return shipNote(name, text, 'parley')
  } catch (e) {
    fail(
      `plugin/plugins/parley/skills/parley/${name}: ${e instanceof Error ? e.message : String(e)}`,
    )
  }
}

const hand = new Map(HAND.map((name) => [name, readFileSync(join(NOTES, name), 'utf8')]))
const extra = [...readTree(NOTES).keys()].filter((n) => !HAND.includes(n))
if (extra.length)
  fail(
    `plugin/plugins/parley/skills/parley/ has ${extra.join(', ')}, which the build does not ship; add it to HAND`,
  )
// Checks the notes' frontmatter before anything is built.
markNote('parley.md', hand.get('parley.md')!)

const staleDocs = [...REFERENCE]
  .filter(([name, text]) => {
    const p = join(GUIDE, name)
    return !existsSync(p) || readFileSync(p, 'utf8') !== text
  })
  .map(([name]) => join('docs', 'guide', name))

// `bundle:check` checks what is committed: the reference and the notes. The skill folder is
// build output.
if (checking) {
  if (staleDocs.length)
    fail(`stale in ${relative(REPO, PKG)}: ${staleDocs.join(', ')}; run pnpm run bundle`)
  process.stdout.write('bundle: the reference and the skill notes are current\n')
  process.exit(0)
}

const parleyDir = outArg ?? join(LOCAL, 'parley')
const OUT = join(parleyDir, 'parley.mjs')
/** The bundle the stamp reads its last build from: the local build, unless told another. */
const stampFrom = process.env.PARLEY_STAMP_FROM
  ? resolve(process.env.INIT_CWD ?? process.cwd(), process.env.PARLEY_STAMP_FROM)
  : join(LOCAL, 'parley', 'parley.mjs')

const result = await build({
  ...common,
  entryPoints: [join(HERE, 'bundle-entry.ts')],
  absWorkingDir: PKG,
  metafile: true,
  write: false,
}).catch(() => process.exit(1))
/** The bundle's first lines. Published, so they name no source path. */
const HEADER = '#!/usr/bin/env node\n// Generated by the parley build. Do not edit.\n'
const raw = result.outputFiles[0]!.text.replace(/^#!.*\n/, '')
const bundle =
  HEADER + stamp([raw], existsSync(stampFrom) ? readFileSync(stampFrom, 'utf8') : '')(raw)

const want = new Map<string, Contents>([
  ['parley.mjs', bundle],
  [NOTES_JSON, notesText()],
  [NOTICES, notices(result.metafile.inputs, 'parley.mjs')],
])
// The runnable library examples (`examples/*.ts`) import the package by name; the skill has none.
for (const [rel, text] of readTree(join(PKG, 'examples')))
  if (!rel.endsWith('.ts')) want.set(`examples/${rel}`, text)
for (const name of DOCS) want.set(name, readFileSync(join(GUIDE, name), 'utf8'))
for (const [name, text] of hand) want.set(name, markNote(name, text))

/** `parley.mjs` is executable; every other file keeps the default mode. */
const modeOf = (rel: string) => (rel === 'parley.mjs' ? 0o755 : undefined)

if (outArg === undefined)
  for (const [name, text] of REFERENCE) writeFileSync(join(GUIDE, name), text)
rmSync(parleyDir, { recursive: true, force: true })
writeExactly(parleyDir, want, modeOf)
process.stdout.write(
  `bundle: wrote ${relative(REPO, OUT).startsWith('..') ? OUT : relative(REPO, OUT)} (${Buffer.byteLength(bundle)} bytes), examples/, ${DOCS.join(', ')}, ${HAND.join(', ')}, ${NOTES_JSON} and ${NOTICES}\n`,
)
process.exit(0)

/** The notices for a bundle built with these metafile `inputs`; a failure stops the build. */
function notices(inputs: Record<string, unknown>, file: string): string {
  try {
    return noticesText(Object.keys(inputs), PKG, file)
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e))
  }
}

/**
 * The npm package's `dist/`: `parley.js` (the bin) and `index.js` (the library), bundled with
 * code splitting so they share one chunk, and the declarations `index.d.ts` reaches. `tsc` emits
 * the declarations; the one type they take from a dependency, `CliContext` from
 * `@osdlc/cli-tool`, is copied into `cli-context.d.ts` with the types it names, so a consumer
 * needs no other package.
 */
async function buildDist(out: string): Promise<void> {
  rmSync(out, { recursive: true, force: true })
  const built = await build({
    ...common,
    entryPoints: [
      join(PKG, 'src', 'index.ts'),
      join(PKG, 'src', 'server.ts'),
      join(HERE, 'bundle-entry.ts'),
    ],
    outdir: out,
    splitting: true,
    entryNames: '[name]',
    chunkNames: 'chunk-[hash]',
    absWorkingDir: PKG,
    metafile: true,
    write: false,
  }).catch(() => process.exit(1))
  const page = await buildPage(join(out, 'page.js'))
  const fill = stamp([...built.outputFiles, page].map((f) => f.text))
  for (const f of [...built.outputFiles, page]) {
    mkdirSync(dirname(f.path), { recursive: true })
    writeFileSync(f.path, fill(f.text))
  }
  writeFileSync(join(out, NOTES_JSON), notesText())
  writeFileSync(join(out, NOTICES), notices(built.metafile.inputs, 'dist/'))
  const bin = join(out, 'parley.js')
  const entry = readFileSync(join(out, 'bundle-entry.js'), 'utf8').replace(/^#!.*\n/, '')
  writeFileSync(bin, `#!/usr/bin/env node\n${entry}`)
  chmodSync(bin, 0o755)
  rmSync(join(out, 'bundle-entry.js'))

  const types = mkdtempSync(join(tmpdir(), 'parley-dts-'))
  try {
    const tsc = spawnRunner(process.execPath).run(
      [
        fileURLToPath(import.meta.resolve('typescript/lib/tsc.js')),
        '-p',
        'tsconfig.build.json',
        '--emitDeclarationOnly',
        '--declarationMap',
        'false',
        '--outDir',
        types,
      ],
      { cwd: PKG },
    )
    if (tsc.exitCode === 0) copyDeclarations(types, out)
    else {
      // tsc reports its errors on stdout; show them, not a stack. Exit after `finally` cleans up.
      process.stderr.write(`${tsc.stdout}${tsc.stderr}bundle: tsc failed to emit declarations\n`)
      process.exitCode = 1
    }
  } finally {
    rmSync(types, { recursive: true, force: true })
  }
  if (process.exitCode) return
  process.stdout.write(`bundle: wrote ${relative(REPO, out)}\n`)
}

/**
 * `page.js`: the page library for the browser, one ES module with no import, from `src/page.ts`.
 * Fails the build if any Node import is left in it.
 */
async function buildPage(outfile: string): Promise<{ path: string; text: string }> {
  const built = await build({
    ...common,
    plugins: [browserNode],
    entryPoints: [join(PKG, 'src', 'page.ts')],
    outfile,
    platform: 'browser',
    target: 'es2022',
    banner: {},
    absWorkingDir: PKG,
    write: false,
  }).catch(() => process.exit(1))
  const file = built.outputFiles[0]!
  const left = /\bimport\s*[\w{*][^;]*?from\s*["']|\brequire\(|["']node:/.exec(file.text)
  if (left) fail(`page.js still imports something: ${file.text.slice(left.index, left.index + 60)}`)
  return file
}

/** The declaration file of `CliIo` and `CliContext`, beside the installed `@osdlc/cli-tool`. */
function cliToolIo(): string {
  const dir = dirname(fileURLToPath(import.meta.resolve('@osdlc/cli-tool')))
  const found = join(dir, 'io.d.ts')
  if (!existsSync(found)) throw new Error(`bundle: no io.d.ts beside ${dir} for @osdlc/cli-tool`)
  return found
}

/** Copies `index.d.ts` and the declarations it reaches from `from` to `to`; see `buildDist`. */
function copyDeclarations(from: string, to: string): void {
  const cliTool = readFileSync(cliToolIo(), 'utf8')
  const iface = (name: string) => {
    const m = new RegExp(`^export interface ${name} \\{\\n[\\s\\S]*?^\\}$`, 'm').exec(cliTool)
    if (!m) throw new Error(`bundle: no interface ${name} in @osdlc/cli-tool io.d.ts`)
    return m[0]
  }
  writeFileSync(
    join(to, 'cli-context.d.ts'),
    `// Copied from @osdlc/cli-tool by scripts/bundle.ts.\n${['CliIo', 'CliContext', 'Terminal'].map(iface).join('\n\n')}\n`,
  )
  const seen = new Set<string>()
  const visit = (rel: string) => {
    if (seen.has(rel)) return
    seen.add(rel)
    const text = readFileSync(join(from, rel), 'utf8').replace(/^\/\/# sourceMappingURL=.*\n?/m, '')
    for (const m of text.matchAll(/(?:from |import\()(['"])([^'"]+)\1/g)) {
      const spec = m[2]!
      if (spec.startsWith('.'))
        visit(normalize(join(dirname(rel), spec.replace(/\.[jt]s$/, '.d.ts'))))
      else if (!spec.startsWith('node:') && spec !== '@osdlc/cli-tool')
        throw new Error(`bundle: ${rel} imports ${spec}, which the package does not ship`)
    }
    const back = relative(dirname(join(to, rel)), to) || '.'
    const local = `${back.startsWith('.') ? back : `./${back}`}/cli-context.js`
    const fixed = text
      .replace(
        /^import \{ type CliContext( as \w+)? \} from (['"])@osdlc\/cli-tool\2;?$/m,
        `import type { CliContext$1 } from '${local}';`,
      )
      .replace(/((?:from |import\()(['"])\.[^'"]*)\.ts\2/g, '$1.js$2')
    if (/['"]@osdlc\/cli-tool['"]/.test(fixed))
      throw new Error(`bundle: ${rel} imports more than CliContext from @osdlc/cli-tool`)
    mkdirSync(dirname(join(to, rel)), { recursive: true })
    writeFileSync(join(to, rel), fixed)
  }
  for (const entry of ['index.d.ts', 'page.d.ts', 'server.d.ts']) visit(entry)
}
