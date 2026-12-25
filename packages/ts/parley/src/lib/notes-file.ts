/**
 * The bundle's stand-in for `notes-source.ts`: the words of the field notes are read at run time
 * from `reference-notes.json` beside the bundle (`scripts/bundle.ts` writes it). The enums are
 * data and are baked in at build time. Without the file, or with one of the wrong shape, the
 * commands still run with empty words and say where the file should be.
 */
import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { type EnumTables, NOTES_FILE, type NoteTables } from './notes-types.ts'

export { NOTES_FILE } from './notes-types.ts'

declare const __PARLEY_ENUMS__: EnumTables

let path = NOTES_FILE
let cached: NoteTables | null | undefined

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Every part and block holds `about` (a string) and `fields` (an object of strings). */
function wellFormed(v: unknown): v is NoteTables {
  if (!isObject(v)) return false
  return [v.PART_NOTES, v.BLOCK_NOTES].every(
    (t) =>
      isObject(t) &&
      Object.values(t).every(
        (n) =>
          isObject(n) &&
          typeof n.about === 'string' &&
          isObject(n.fields) &&
          Object.values(n.fields).every((s) => typeof s === 'string'),
      ),
  )
}

/** The folder of the bundle, with symlinks resolved; the unresolved one when that fails. */
function bundleDir(): string {
  const file = fileURLToPath(import.meta.url)
  try {
    return dirname(realpathSync(file))
  } catch {
    return dirname(file)
  }
}

/** The words, or `undefined` when the notes file is missing or malformed. */
export function loadNotes(): NoteTables | undefined {
  if (cached === undefined) {
    // Resolve a symlink to the bundle first: Deno keeps the link's path in `import.meta.url`.
    path = join(bundleDir(), NOTES_FILE)
    try {
      const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
      cached = wellFormed(parsed) ? parsed : null
    } catch {
      cached = null
    }
  }
  return cached ?? undefined
}

/** The fixed lists a field may take. */
export function enumTables(): EnumTables {
  return __PARLEY_ENUMS__
}

/** Where the notes would be, when they could not be read; `undefined` when they are present. */
export function missingNotes(): string | undefined {
  return loadNotes() ? undefined : path
}
