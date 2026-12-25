/**
 * The change between two answers as one log op (lib/event-log.ts), and the page's rule for laying
 * it over its copy (the page script's `applyOp` in lib/page/sync.ts does the same).
 *
 *   {s: {field: value | null}}            a top-level field set, or removed with null
 *   {m: {map: {key: value | null}}}       entries of `choices`, `seen`, `seenReplies`, `checks` and
 *                                         `comments` (keyed by id) set or removed
 *   {full: answers}                       the whole answers, when no small change says it
 */
const MAPS = ['choices', 'seen', 'seenReplies', 'checks']
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const dict = (): Obj => Object.create(null) as Obj

/** The op that turns `prev` into `next`, or undefined when nothing changed. */
export function answersOp(prev: unknown, next: unknown): Obj | undefined {
  if (!isObj(prev) || !isObj(next)) return { full: next }
  const s = dict()
  const m = dict()
  const entries = (v: unknown, comments: boolean): [string, unknown][] =>
    comments
      ? (Array.isArray(v) ? v : []).map((c: unknown) => [String((c as Obj)?.id), c])
      : Object.entries(isObj(v) ? v : {})
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    const comments = k === 'comments'
    if (comments || MAPS.includes(k)) {
      const a = new Map(entries(prev[k], comments))
      const b = new Map(entries(next[k], comments))
      const d = dict()
      for (const [id, v] of b) if (!same(a.get(id), v)) d[id] = v
      for (const id of a.keys()) if (!b.has(id)) d[id] = null
      if (Object.keys(d).length) m[k] = d
      // Comments that moved are beyond a keyed change.
      const kept = (x: Map<string, unknown>, y: Map<string, unknown>) =>
        [...x.keys()].filter((i) => y.has(i)).join()
      // Comments that moved, or a new one that is not last, would land in the wrong place.
      const fresh = [...b.keys()].filter((i) => !a.has(i))
      if (
        comments &&
        (kept(a, b) !== kept(b, a) ||
          [...b.keys()].slice(b.size - fresh.length).join() !== fresh.join())
      )
        return { full: next }
    } else if (!same(prev[k], next[k])) {
      if (next[k] === null) return { full: next }
      s[k] = k in next ? next[k] : null
    }
  }
  const op = { ...(Object.keys(s).length && { s }), ...(Object.keys(m).length && { m }) }
  return Object.keys(op).length ? op : undefined
}
