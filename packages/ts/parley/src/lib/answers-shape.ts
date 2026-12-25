/**
 * The shape check for an answers body the server receives on `PUT /a/<id>`. It checks the fields
 * the server, the index and the CLI read, so a body that passes cannot crash them later. Fields it
 * does not know are kept as sent.
 */
import { cropPath, isCropPath } from './crop.ts'
import { fragmentBox } from './regions.ts'
import { isVerdict } from './doc.ts'

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Each check returns a problem, or undefined when the value is fine. */
type Check = (v: unknown) => string | undefined

const str: Check = (v) => (typeof v === 'string' ? undefined : 'must be a string')
const num: Check = (v) => (typeof v === 'number' ? undefined : 'must be a number')
const bool: Check = (v) => (typeof v === 'boolean' ? undefined : 'must be true or false')
const strings: Check = (v) =>
  Array.isArray(v) && v.every((s) => typeof s === 'string')
    ? undefined
    : 'must be an array of strings'

/** An object whose `required` fields are present and whose known fields have the right type; an optional field may be null. */
function shape(required: Record<string, Check>, optional: Record<string, Check> = {}): Check {
  return (v) => {
    if (!isObj(v)) return 'must be an object'
    for (const [k, check] of Object.entries(required)) {
      if (!Object.hasOwn(v, k)) return `needs "${k}"`
      const p = check(v[k])
      if (p) return `"${k}" ${p}`
    }
    for (const [k, check] of Object.entries(optional)) {
      if (v[k] === undefined || v[k] === null) continue
      const p = check(v[k])
      if (p) return `"${k}" ${p}`
    }
    return undefined
  }
}
const list =
  (item: Check): Check =>
  (v) => {
    if (!Array.isArray(v)) return 'must be an array'
    for (const [i, x] of v.entries()) {
      const p = item(x)
      if (p) return `[${i}] ${p}`
    }
    return undefined
  }
const record =
  (item: Check): Check =>
  (v) => {
    if (!isObj(v)) return 'must be an object'
    for (const [k, x] of Object.entries(v)) {
      const p = item(x)
      if (p) return `"${k}" ${p}`
    }
    return undefined
  }

const who = shape({ id: str }, { name: str, agent: bool })
const message = shape(
  {
    id: str,
    from: (v) => (v === 'agent' || v === 'reviewer' ? undefined : 'must be agent or reviewer'),
    text: str,
    at: str,
  },
  { sent: str, revision: num, action: str, who },
)
const pastChoice = shape(
  { selected: strings, at: str },
  { note: str, ask: str, revision: num, who },
)
const choice = shape(
  { selected: strings, at: str },
  {
    note: str,
    hash: str,
    revision: num,
    history: list(pastChoice),
    ask: str,
    sent: str,
    tab: str,
    reviewerAck: str,
    agentAck: str,
    replies: list(message),
    reopened: shape({ at: str }, { revision: num, closed: bool, resolution: str, cleared: str }),
    who,
  },
)
const comment = shape(
  { id: str, node: str, text: str, at: str },
  {
    by: str,
    resolved: bool,
    sent: str,
    replies: list(message),
    selector: shape({ type: str }),
    crop: str,
    reviewerAck: str,
    agentAck: str,
    who,
  },
)
const pastCheck = shape({ state: str, at: str }, { from: str, who })
const check = shape({ state: str, at: str }, { from: str, who, history: list(pastCheck) })
const answers = shape(
  {
    doc: str,
    updated: str,
    verdict: (v) => (isVerdict(v) ? undefined : 'is not a known verdict'),
    comments: list(comment),
    choices: record(choice),
  },
  {
    finished: str,
    summary: str,
    blocking: strings,
    seen: record(str),
    seenReplies: record(str),
    agentReadAt: str,
    roundStartedAt: str,
    checks: record(check),
    settings: shape({}, { intro: str }),
  },
)

/** What is wrong with `body` as an answers file, or undefined when nothing is. */
export function answersProblem(body: unknown): string | undefined {
  const problem = answers(body)
  if (problem || !isObj(body)) return problem
  // A crop is the one file the server wrote for this comment; any other path is refused.
  for (const c of body.comments as Obj[]) {
    if (c.crop != null && !isCropPath(c.crop, String(body.doc), String(c.id)))
      return `comment "${String(c.id)}": "crop" must be ${cropPath(String(body.doc), String(c.id))}`
    // A region is a box inside its image, in percent of its width and height.
    const sel = c.selector as Obj | undefined
    if (sel?.type === 'FragmentSelector') {
      if (!fragmentBox(sel.value))
        return `comment "${String(c.id)}": the region "${String(sel.value)}" must be [page=N&]xywh=percent:x,y,w,h with the box inside the image`
      if (sel.src != null && typeof sel.src !== 'string')
        return `comment "${String(c.id)}": the region's "src" must be a string`
    }
  }
  return undefined
}
