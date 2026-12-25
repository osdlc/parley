/** An ATX heading line: its hashes and its text. */
export const HEADING = /^(#{1,6}) (.+)$/

/**
 * GitHub-style heading anchors, for the skill files' contents lists and the test that checks them.
 * Lowercase, punctuation and backticks dropped, spaces to hyphens. A repeated heading gets `-1`,
 * `-2` and so on, so call one slugger per file, on its headings in order.
 */
export function slugger(): (heading: string) => string {
  const seen = new Map<string, number>()
  return (heading) => {
    const base = heading
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
      .replaceAll(' ', '-')
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n === 0 ? base : `${base}-${n}`
  }
}
