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

/** When a file was last written, or undefined for one that is gone. */
const writtenAt = (file: string): number | undefined =>
  statSync(file, { throwIfNoEntry: false })?.mtimeMs

/**
 * Whether the program holds `build`, and the time each file it was read from was written. The npm
 * `dist/` entry holds no build id itself, a chunk it imports from beside it does.
 */
function readProgram(
  entry: string,
  build: string,
): { holds: boolean; files: Map<string, number | undefined> } {
  const files = new Map([[entry, writtenAt(entry)]])
  const text = readFileSync(entry, 'utf8')
  let holds = text.includes(build)
  for (const m of text.matchAll(/["']\.\/(chunk-[\w-]+\.js)["']/g)) {
    const chunk = join(dirname(entry), m[1]!)
    files.set(chunk, writtenAt(chunk))
    holds = readFileSync(chunk, 'utf8').includes(build) || holds
  }
  return { holds, files }
}

/**
 * A check of whether the file on disk now holds another build than the one running. The program is
 * read again only when a file it was read from is written, so one read in the middle of an install
 * is corrected; while it cannot be read, the last answer stands. A file that still holds the
 * running build id is the same build. A run from source is never stale.
 */
export function staleCheck(p: Program): () => boolean {
  let files = new Map<string, number | undefined>([[p.file, p.at]])
  let stale = false
  return () => {
    if (p.build === 'source') return false
    try {
      if ([...files].some(([file, at]) => writtenAt(file) !== at)) {
        const now = readProgram(p.file, p.build)
        stale = !now.holds
        files = now.files
      }
    } catch {
      // Gone, or not all there yet: the next check reads it again.
    }
    return stale
  }
}
