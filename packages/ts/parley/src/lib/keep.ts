/**
 * Keep or drop, per media item. A document with `keep: true` shows a Keep / Drop toggle on each
 * keepable item: a `figure`, a `story` block, a `steps` block, a `finding` and one evidence entry
 * of a finding.
 *
 * The choice is stored with the checklist states, in `answers.checks[<item id>]`, with the states
 * `keep`, `drop` and `unset`, so saving, merging and live sync carry it unchanged.
 */
import type { Answers } from './doc.ts'
import { entry } from './doc.ts'
import { isObject } from './guard.ts'
import { blockMedia, mediaFile, safePath, shots } from './media.ts'
import type { Media } from './doc.ts'

export const KEEP_STATES = ['keep', 'drop', 'unset'] as const
export type KeepState = (typeof KEEP_STATES)[number]
export const isKeepState = (s: unknown): s is KeepState => KEEP_STATES.includes(s as KeepState)

/**
 * One item a reviewer keeps or drops, and the media files it holds itself. A finding holds none:
 * its evidence entries do, and take the finding's state unless they have their own.
 */
export interface Keepable {
  id: string
  /** A finding's evidence entries have their finding as parent: keeping the finding covers them. */
  parent?: string
  paths: string[]
}

/** Whether the document asks for the toggles. */
export const keepOn = (doc: unknown): boolean => isObject(doc) && doc.keep === true

/** The keepable items of `doc`, in reading order; a finding comes before its evidence. */
export function keepables(doc: unknown): Keepable[] {
  if (!isObject(doc) || !Array.isArray(doc.blocks)) return []
  const byId = new Map<string, Keepable>()
  const get = (id: string, parent?: string): Keepable => {
    let k = byId.get(id)
    if (!k) byId.set(id, (k = { id, ...(parent ? { parent } : {}), paths: [] }))
    return k
  }
  for (const b of doc.blocks) {
    if (!isObject(b) || typeof b.id !== 'string') continue
    if (b.type === 'figure' || b.type === 'steps' || b.type === 'finding') get(b.id)
    else if (b.type === 'story') {
      const k = get(b.id)
      for (const s of shots(b as Media)) if (isObject(s) && safePath(s.path)) k.paths.push(s.path)
    }
  }
  for (const m of blockMedia(doc.blocks)) {
    // A block or evidence with no string id is `check`'s to report, not keepable.
    if (!m.unit || m.unit.startsWith('.') || m.unit.endsWith('.')) continue
    const k = get(m.unit, m.parent)
    if (safePath(m.src)) k.paths.push(m.src)
  }
  return [...byId.values()].map((k) => ({ ...k, paths: [...new Set(k.paths)] }))
}

/** The state set for `id`, `unset` when none. */
export function keepState(answers: Answers | undefined, id: string): KeepState {
  const s = entry(answers?.checks, id)?.state
  return isKeepState(s) ? s : 'unset'
}

/**
 * The effective state of each item: its own when set, else its finding's. An evidence entry
 * dropped under a kept finding stays dropped.
 */
export function keepStates(doc: unknown, answers: Answers | undefined): Map<string, KeepState> {
  const out = new Map<string, KeepState>()
  for (const k of keepables(doc)) {
    const own = keepState(answers, k.id)
    out.set(k.id, own !== 'unset' || !k.parent ? own : keepState(answers, k.parent))
  }
  return out
}

/**
 * The absolute media paths whose state is `set`, sorted. The CLI flags map to the states: none is
 * `keep`, `--dropped` is `drop`, `--unset` is `unset`. A file that several items cover is `keep`
 * when any of them keeps it, else `drop` when any drops it, else `unset`, so the three sets share
 * no file. `x/…` paths are relative to the document's folder; the others to `root`.
 */
export function keptPaths(
  doc: unknown,
  answers: Answers | undefined,
  docDir: string,
  root: string,
  set: KeepState = 'keep',
): string[] {
  if (!keepOn(doc)) return []
  const states = keepStates(doc, answers)
  const file = new Map<string, Set<KeepState>>()
  for (const k of keepables(doc))
    for (const p of k.paths) {
      const abs = mediaFile(p, docDir, root)
      const seen = file.get(abs) ?? new Set<KeepState>()
      seen.add(states.get(k.id) ?? 'unset')
      file.set(abs, seen)
    }
  const of = (s: Set<KeepState>): KeepState =>
    s.has('keep') ? 'keep' : s.has('drop') ? 'drop' : 'unset'
  return [...file]
    .filter(([, s]) => of(s) === set)
    .map(([p]) => p)
    .sort()
}
