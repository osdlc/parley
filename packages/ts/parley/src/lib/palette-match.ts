/**
 * The command palette's matcher, shared by the page script (put in at build) and the tests. A
 * query is words; every word must match the label or, ranked lower, the hint. A word matches as a
 * substring, best at the start of a word and near the start, or else as its letters in order ("tq"
 * finds "Threads, Questions"). Letters in order are a fallback for a one-word query only: short
 * words in a longer query would match almost anything that way. When any entry matches every word
 * as a substring, only those are listed. A typo finds nothing.
 */

/** Something the palette lists. `hint` holds words that find it, ranked below the label's. */
export interface Entry {
  label: string
  hint?: string
}

/** Substring scores are 900 and up; letters in order score below 400. */
function wordScore(word: string, text: string, loose: boolean): number {
  const at = text.indexOf(word)
  if (at >= 0)
    return 1000 - Math.min(at, 100) + (at === 0 || /[^a-z0-9]/.test(text[at - 1]!) ? 500 : 0)
  if (!loose) return -1
  let from = 0
  let gaps = 0
  for (const ch of word) {
    const i = text.indexOf(ch, from)
    if (i < 0) return -1
    gaps += i - from
    from = i + 1
  }
  return 399 - Math.min(gaps, 399)
}

/**
 * How well `query` matches an entry: `score` is -1 when a word does not match, and 0 for an empty
 * query; `exact` says every word matched as a substring.
 */
export function score(query: string, entry: Entry): { score: number; exact: boolean } {
  const label = entry.label.toLowerCase()
  const hint = (entry.hint ?? '').toLowerCase()
  let total = 0
  let exact = true
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  for (const word of words) {
    const inLabel = wordScore(word, label, words.length === 1)
    const inHint = hint ? wordScore(word, hint, words.length === 1) - 300 : -1
    const best = Math.max(inLabel, inHint)
    if (best < 0) return { score: -1, exact: false }
    if (inLabel < 900 && inHint < 600) exact = false
    total += best
  }
  return { score: total, exact }
}

/** The entries that match, best first; equal scores keep their order. An empty query keeps all, in order. */
export function rank<T extends Entry>(entries: readonly T[], query: string): T[] {
  const all = entries
    .map((entry, i) => ({ entry, i, ...score(query, entry) }))
    .filter((r) => r.score >= 0)
  const some = all.some((r) => r.exact) ? all.filter((r) => r.exact) : all
  return some.sort((a, b) => b.score - a.score || a.i - b.i).map((r) => r.entry)
}
