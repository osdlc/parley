/**
 * The block catalogue: every block type's category, tags and one-line summary. `parley blocks` and
 * `parley block` read it. It is filled as blocks register (`blocks/registry.ts`), from each
 * block's `defineBlock`; the catalogue test fails on an entry with a bad category or an unknown tag,
 * or an example that does not pass `check`.
 */
import { CATALOGUE, typeNames } from '../blocks/registry.ts'
import { CATEGORIES, TAGS, type Category, type Tag } from '../blocks/taxonomy.ts'
import { didYouMean } from './guard.ts'

export { CATALOGUE, CATEGORIES, TAGS, typeNames }
export type { Category, Tag }

export type BlockType = string

export const typesIn = (category: Category): BlockType[] =>
  typeNames.filter((t) => CATALOGUE[t]!.category === category)

export const categoryNames = Object.keys(CATEGORIES) as Category[]

export const isCategory = (s: string): s is Category => Object.hasOwn(CATEGORIES, s)
export const isType = (s: string): boolean => Object.hasOwn(CATALOGUE, s)
export const isTag = (s: string): s is Tag => (TAGS as readonly string[]).includes(s)

/** Names a mistyped word could have meant: a substring match, or the closest by spelling. */
export function candidates(word: string, known: readonly string[]): string[] {
  const w = word.toLowerCase()
  const out = known.filter((k) => w.length >= 3 && (k.includes(w) || w.includes(k)))
  const close = didYouMean(word, [...known])
  if (close && !out.includes(close)) out.push(close)
  return out
}

export interface Hit {
  type: BlockType
  score: number
}

/**
 * Types matching every word of `text` (each word in the name, a tag, the category or the summary),
 * ranked by where the words hit, then in catalogue order; `tag` keeps only types with that tag.
 */
export function search(text: string, tag?: Tag): Hit[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const hits: Hit[] = []
  for (const type of typeNames) {
    const e = CATALOGUE[type]!
    if (tag && !e.tags.includes(tag)) continue
    let score = tag ? 1 : 0
    let all = true
    for (const w of words) {
      const s =
        type === w
          ? 8
          : type.includes(w)
            ? 4
            : e.tags.some((t) => t === w)
              ? 3
              : e.category.includes(w) || e.tags.some((t) => t.includes(w))
                ? 2
                : e.summary.toLowerCase().includes(w)
                  ? 1
                  : 0
      if (!s) all = false
      score += s
    }
    if (all) hits.push({ type, score })
  }
  return hits.sort((a, b) => b.score - a.score)
}
