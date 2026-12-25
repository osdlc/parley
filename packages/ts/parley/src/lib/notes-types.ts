/**
 * What `notes-source.ts` and `notes-file.ts` share. The two files export the same names and the
 * bundle build swaps one for the other, so the types and the file name live here, once.
 */
import type { Notes } from './reference-notes.ts'

/** The notes file beside the bundle. */
export const NOTES_FILE = 'reference-notes.json'

/** The words of the reference: what each part and block is and what each field means. */
export interface NoteTables {
  PART_NOTES: Record<string, Pick<Notes, 'about' | 'fields'>>
  BLOCK_NOTES: Record<string, Pick<Notes, 'about' | 'fields'>>
}

/** The fixed lists a field may take, by part or block, then by field path. Data, kept in the bundle. */
export interface EnumTables {
  PART: Record<string, Record<string, readonly string[]>>
  BLOCK: Record<string, Record<string, readonly string[]>>
}

/** The notes as the file holds them: the words without the enums. */
export function proseOf(tables: {
  PART_NOTES: Record<string, Notes>
  BLOCK_NOTES: Record<string, Notes>
}): NoteTables {
  const strip = (t: Record<string, Notes>) =>
    Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { about: v.about, fields: v.fields }]))
  return { PART_NOTES: strip(tables.PART_NOTES), BLOCK_NOTES: strip(tables.BLOCK_NOTES) }
}

/** The enums of the tables, which the bundle carries. */
export function enumsIn(tables: {
  PART_NOTES: Record<string, Notes>
  BLOCK_NOTES: Record<string, Notes>
}): EnumTables {
  const pick = (t: Record<string, Notes>) =>
    Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.enums ?? {}]))
  return { PART: pick(tables.PART_NOTES), BLOCK: pick(tables.BLOCK_NOTES) }
}
