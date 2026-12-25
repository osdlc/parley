/**
 * Checklist states a reader sets on the page. The page saves `answers.checks[item] = {state, at}`
 * through `PUT /a/<id>` with the rest of its answers; `recordChecks` stamps the entry, fills in
 * `from` (the state the document held) and keeps the one it replaces in `history`. `overlayChecks`
 * lays the entries over the document before it renders, so every reader sees the same states. An
 * entry gives way once the document holds anything but `from`: the agent's later write wins.
 * `pendingChecks` lists the entries the document does not hold yet, for the agent to write in with
 * `parley set <doc> <item> state=<state>`.
 */
import { changedBy, STATES, stateOf } from '../blocks/checklist.ts'
import type { ChecklistItem, ChecklistState } from '../blocks/types.ts'
import type { Answers, StateCheck } from './doc.ts'
import { entry } from './doc.ts'
import { isObject } from './guard.ts'
import { isKeepState, keepables, keepOn } from './keep.ts'
import { whoLabel } from './who.ts'

const dict = <T>(): Record<string, T> => Object.create(null) as Record<string, T>
const isState = (s: unknown): s is ChecklistState => STATES.includes(s as ChecklistState)

/** Every checklist item in `doc`, by id. Anything that is not an object is skipped. */
export function checklistItems(doc: unknown): Map<string, ChecklistItem> {
  const out = new Map<string, ChecklistItem>()
  const list = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => isObject(x)) : []
  if (!isObject(doc)) return out
  for (const b of list(doc.blocks)) {
    if (b.type !== 'checklist') continue
    const items = [...list(b.items), ...list(b.groups).flatMap((g) => list(g.items))]
    for (const i of items)
      if (typeof i.id === 'string') out.set(i.id, i as unknown as ChecklistItem)
  }
  return out
}

/**
 * The checks `next` (a save from the page) leaves, over the stored `prev`. A check the page set
 * has a new `at`; it must name a checklist item and a state, and is stamped now with the state the
 * document holds as `from`. A check the page carried over, or one it dropped, keeps the stored one.
 */
export function recordChecks(
  prev: Answers,
  next: Answers,
  doc: unknown,
  now = new Date(),
): Record<string, StateCheck> | undefined {
  const items = checklistItems(doc)
  // A document with `keep: true` also takes keep, drop or unset on its keepable items (lib/keep.ts).
  const keeps = new Set(keepOn(doc) ? keepables(doc).map((k) => k.id) : [])
  const out = dict<StateCheck>()
  for (const [id, p] of Object.entries(prev.checks ?? {})) out[id] = p
  for (const [id, n] of Object.entries(next.checks ?? {})) {
    const p = entry(prev.checks, id)
    const item = items.get(id)
    const keep = !item && keeps.has(id)
    if (!isObject(n) || (p && n.at === p.at)) continue
    if (!(keep ? isKeepState(n.state) : item && isState(n.state))) continue
    const history = p
      ? [
          ...(p.history ?? []),
          { state: p.state, from: p.from, at: p.at, ...(p.who ? { who: p.who } : {}) },
        ]
      : []
    out[id] = {
      state: n.state,
      from: item ? stateOf(item) : '',
      at: now.toISOString(),
      ...(history.length ? { history } : {}),
    }
  }
  return Object.keys(out).length ? out : undefined
}

/** Whether `c` shows over `item`: the document still holds the state the reader saw. */
const holds = (item: ChecklistItem, c: StateCheck | undefined): c is StateCheck =>
  !!c && isState(c.state) && stateOf(item) === c.from

/**
 * `doc` with each check that holds laid over its item, and who set it noted for the page
 * (`changedBy`). `doc` is not changed; with no checks it is returned as it is.
 */
export function overlayChecks<D>(doc: D, checks: Answers['checks'] | undefined): D {
  if (!checks || !Object.keys(checks).length) return doc
  const out = structuredClone(doc)
  for (const [id, item] of checklistItems(out)) {
    const c = entry(checks, id)
    if (!holds(item, c)) continue
    item.state = c.state as ChecklistState
    changedBy.set(item, `Set to ${c.state} by ${whoLabel(c.who, 'a reader')}`)
  }
  return out
}

/** A check the document does not hold yet, as the agent's digest lists it. */
export interface PendingCheck {
  item: string
  state: string
  from: string
  at: string
  by?: string | undefined
}

/** The checks that show over the document and differ from it, oldest first. */
export function pendingChecks(doc: unknown, answers: Answers | undefined): PendingCheck[] {
  const out: PendingCheck[] = []
  for (const [id, item] of checklistItems(doc)) {
    const c = entry(answers?.checks, id)
    if (!holds(item, c) || c.state === c.from) continue
    const by = whoLabel(c.who, '')
    out.push({ item: id, state: c.state, from: c.from, at: c.at, ...(by ? { by } : {}) })
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}
