/**
 * Which parley this is: the package version, a build id and the build date, baked in by
 * `scripts/bundle.ts` (`__PARLEY_BUILD__`). The id is a digest of the built bundle, so two builds
 * of different code differ and two builds of the same code match. A run from source has the id
 * `source` and no date.
 * The page's About section, `--version` and the stale-server check read them.
 */
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

declare const __PARLEY_VERSION__: string | undefined
/** `<id> <YYYY-MM-DD>`. */
declare const __PARLEY_BUILD__: string | undefined

const STAMP = (typeof __PARLEY_BUILD__ === 'string' ? __PARLEY_BUILD__ : 'source ').split(' ')
export const BUILD_ID: string = STAMP[0]!
/** The build date, or '' from source. */
export const BUILT: string = STAMP[1] ?? ''

/** The package version: baked into the bundle, else read from package.json beside the source. */
export function version(): string {
  if (typeof __PARLEY_VERSION__ === 'string') return __PARLEY_VERSION__
  // Read once: every page render shows it.
  sourceVersion ??= (
    JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      version: string
    }
  ).version
  return sourceVersion
}
let sourceVersion: string | undefined

/** `0.1.0 (build 1a2b3c4d5e6f)`, as `parley --version` prints it. */
export function versionLine(): string {
  return `${version()} (build ${BUILD_ID})`
}

/** The program file a server runs, its mtime when the server started, and the build it holds. */
export interface Program {
  file: string
  at: number
  build: string
}

/** The program file this process started from, or undefined when it cannot be read. */
export function startedProgram(): Program | undefined {
  try {
    const file = realpathSync(process.argv[1]!)
    return { file, at: statSync(file).mtimeMs, build: BUILD_ID }
  } catch {
    return undefined
  }
}

/**
 * The program's text with the chunks it imports beside it: the npm `dist/` entry holds no build id
 * itself, its shared chunk does.
 */
function programText(file: string): string {
  const text = readFileSync(file, 'utf8')
  const chunks = [...text.matchAll(/["']\.\/(chunk-[\w-]+\.js)["']/g)].map((m) => m[1]!)
  return [text, ...chunks.map((c) => readFileSync(join(dirname(file), c), 'utf8'))].join('\n')
}

/**
 * A check of whether the file on disk now holds another build than the one running. The file is
 * read only after it is rewritten, once per rewrite; one that still holds the running build id is
 * the same build. A run from source is never stale.
 */
export function staleCheck(p: Program): () => boolean {
  let seen = p.at
  let stale = false
  return () => {
    if (p.build === 'source') return false
    try {
      const at = statSync(p.file).mtimeMs
      if (at !== seen) {
        stale = !programText(p.file).includes(p.build)
        // Only once read: an install under way may not have written every chunk yet.
        seen = at
      }
    } catch {
      return false
    }
    return stale
  }
}
