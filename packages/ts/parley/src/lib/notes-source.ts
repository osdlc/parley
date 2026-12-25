/**
 * Where the field notes come from. Source runs and the tests read `reference-notes.ts` directly.
 * The bundle build swaps this file for `notes-file.ts` (`scripts/bundle.ts`), so the words stay
 * out of the bundle and are read from `reference-notes.json` beside it. The enums stay in the
 * bundle. Both files export the same names. Only `block` and `schema` use them; the page and
 * `check` do not.
 */
import { enumsIn, type EnumTables, type NoteTables, proseOf } from './notes-types.ts'
import { BLOCK_NOTES, PART_NOTES } from './reference-notes.ts'

export { NOTES_FILE } from './notes-types.ts'

/** The words, or `undefined` when the notes file is missing or malformed. */
export function loadNotes(): NoteTables | undefined {
  return proseOf({ PART_NOTES, BLOCK_NOTES })
}

/** The fixed lists a field may take. */
export function enumTables(): EnumTables {
  return enumsIn({ PART_NOTES, BLOCK_NOTES })
}

/** Where the notes would be, when they could not be read; `undefined` when they are present. */
export function missingNotes(): string | undefined {
  return undefined
}
