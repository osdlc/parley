/**
 * The block registry: every registered block's definition, and the views of it the commands read.
 * `index.ts` registers the built-in blocks; a library caller may register more, and so does
 * `lib/extensions.ts` for a project's trusted extension blocks (experimental).
 * The objects here are shared and filled in place, so a reader sees a block as soon as it is
 * registered.
 */
import type { Question } from '../lib/doc.ts'
import type { BlockDef, BlockModule } from './define.ts'
import { CATEGORIES } from './taxonomy.ts'
import type { BlockBase } from './types.ts'

/**
 * Type to definition, in registration order.
 *
 * @experimental
 */
export const BLOCKS: Record<string, BlockDef<any>> = {}
/** A definition holds its catalogue entry (category, tags, summary), so the catalogue is the registry. */
export const CATALOGUE = BLOCKS

/** The minimal example of a type. */
export const exampleOf = (type: string): BlockBase | undefined => BLOCKS[type]?.example

/** The questions the example of a type names. */
export const exampleQuestionsOf = (type: string): Question[] | undefined =>
  BLOCKS[type]?.exampleQuestions

/**
 * Every type in the order `parley blocks` lists them: by category, then as named in
 * `CATALOGUE_ORDER`, then in registration order. Filled in place.
 */
export const typeNames: string[] = []

/** Every type in the order the field reference lists them: registration order. Filled in place. */
export const BLOCK_ORDER: string[] = []

/** The built-in types, in the order the catalogue lists them within a category. */
const CATALOGUE_ORDER = [
  'prose',
  'heading',
  'code',
  'annotated-text',
  'figure',
  'story',
  'steps',
  'question',
  'tradeoffs',
  'metrics',
  'matrix',
  'table',
  'chart',
  'workflow',
  'code-flow',
  'trace',
  'precedence',
  'diff',
  'finding',
  'operations',
  'plan',
  'checklist',
  'timeline',
  'schema',
  'tree',
]

const categories = Object.keys(CATEGORIES)
const rank = (list: string[], t: string) => {
  const i = list.indexOf(t)
  return i < 0 ? list.length : i
}

/**
 * Adds a block. Throws when the type is taken, so a second definition cannot replace a first.
 *
 * @experimental
 */
export function registerBlock(def: BlockDef<any>): void {
  if (Object.hasOwn(BLOCKS, def.type))
    throw new Error(`block type "${def.type}" is already registered`)
  BLOCKS[def.type] = def
  typeNames.push(def.type)
  typeNames.sort(
    (a, b) =>
      categories.indexOf(CATALOGUE[a]!.category) - categories.indexOf(CATALOGUE[b]!.category) ||
      rank(CATALOGUE_ORDER, a) - rank(CATALOGUE_ORDER, b),
  )
  BLOCK_ORDER.push(def.type)
}

/** Removes a block: tests remove the blocks they add, and a failed extension load rolls back. */
export function unregisterBlock(type: string): void {
  delete BLOCKS[type]
  for (const list of [typeNames, BLOCK_ORDER]) {
    const i = list.indexOf(type)
    if (i >= 0) list.splice(i, 1)
  }
}

/**
 * The definition of a type, or undefined for a type nothing registered (including `constructor`).
 *
 * @experimental
 */
export function blockModule(type: unknown): BlockModule | undefined {
  return typeof type === 'string' && Object.hasOwn(BLOCKS, type) ? BLOCKS[type] : undefined
}
