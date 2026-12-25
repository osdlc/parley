/**
 * The JSON Schema of the answers file `<id>.answers.json`, and the version and `$id` scheme both
 * published schemas (this one and the document's, `reference.ts`) use. The schema mirrors the
 * checks in `answers-shape.ts`, which the server runs on every write: the same required fields,
 * the same types, unknown keys allowed. The format itself is described in `docs/guide/answers.md`.
 */
import { VERDICTS } from './doc.ts'

type Json = Record<string, unknown>

/**
 * The version of the published schemas. A change that makes a valid file invalid raises it; adding
 * an optional field does not. The document and answers schemas move together.
 */
export const SCHEMA_VERSION = '1'

/** The `$id` of a published schema: a URN, so no validator has anything to fetch. */
export const schemaId = (name: 'document' | 'answers'): string =>
  `urn:parley:schema:${name}:${SCHEMA_VERSION}`

/** Strict validators refuse an unknown `version` keyword, so the version rides in `$id` and here. */
export const schemaComment = (): string => `parley schema version ${SCHEMA_VERSION}`

const str = (description: string): Json => ({ description, type: 'string' })
const strings = (description: string): Json => ({
  description,
  type: 'array',
  items: { type: 'string' },
})
const ref = (name: string): Json => ({ $ref: `#/$defs/${name}` })

function object(properties: Record<string, Json>, required: string[], description?: string): Json {
  return { ...(description ? { description } : {}), type: 'object', properties, required }
}

const WHO = object(
  {
    id: str(
      'The person: a stable id parley keeps for them (lib/identity.ts) or their browser made.',
    ),
    name: str('Their name when it was written.'),
    agent: { description: 'Their agent wrote it for them.', type: 'boolean' },
  },
  ['id'],
  'Who wrote it. The server stamps it when the item is first stored.',
)

const MESSAGE = object(
  {
    id: { type: 'string' },
    from: { description: 'Who wrote it.', enum: ['agent', 'reviewer'] },
    text: { type: 'string' },
    at: { type: 'string' },
    sent: { type: 'string' },
    revision: { type: 'number' },
    action: str('What the agent did about the thread.'),
    who: ref('who'),
  },
  ['id', 'from', 'text', 'at'],
  'One message in a thread, in order.',
)

const REPLIES = {
  description: 'The conversation under it, in order.',
  type: 'array',
  items: ref('message'),
}

const PAST_CHOICE = object(
  {
    selected: { type: 'array', items: { type: 'string' } },
    at: { type: 'string' },
    note: { type: 'string' },
    ask: { type: 'string' },
    revision: { type: 'number' },
    who: ref('who'),
  },
  ['selected', 'at'],
  'An earlier answer to a question, kept when a later one replaced it.',
)

const CHOICE = object(
  {
    selected: { type: 'array', items: { type: 'string' } },
    at: { type: 'string' },
    note: { type: 'string' },
    hash: str('The hash of the question answered.'),
    revision: { type: 'number' },
    history: { description: 'The answers it replaced.', type: 'array', items: ref('pastChoice') },
    ask: { type: 'string' },
    sent: str('When the ask, or the note, went to the agent.'),
    tab: { type: 'string' },
    reviewerAck: { type: 'string' },
    agentAck: { type: 'string' },
    replies: REPLIES,
    reopened: object(
      {
        at: str('When the reviewer reopened the question.'),
        revision: { type: 'number' },
        closed: { type: 'boolean' },
        resolution: str('Its resolution when reopened.'),
        cleared: str('The `at` of the answer it cleared.'),
      },
      ['at'],
      'The reviewer reopened an answered or closed question.',
    ),
    who: ref('who'),
  },
  ['selected', 'at'],
  "The reviewer's answer to one question.",
)

const COMMENT = object(
  {
    id: { type: 'string' },
    node: str('The item id, or the document id for the whole document.'),
    text: { type: 'string' },
    at: { type: 'string' },
    by: { type: 'string' },
    resolved: { description: 'Whether the thread is settled.', type: 'boolean' },
    sent: { type: 'string' },
    replies: REPLIES,
    selector: {
      description:
        'Where in the node: exact words (TextQuoteSelector), or a box on an image or PDF page (FragmentSelector).',
      type: 'object',
      properties: { type: { type: 'string' } },
      required: ['type'],
    },
    crop: str('The path of the PNG of the marked region.'),
    reviewerAck: { type: 'string' },
    agentAck: { type: 'string' },
    who: ref('who'),
  },
  ['id', 'node', 'text', 'at'],
  'One reviewer comment on an item.',
)

const PAST_CHECK = object(
  {
    state: { enum: ['todo', 'doing', 'done', 'blocked', 'skip', 'keep', 'drop', 'unset'] },
    from: str('The state the document held when the reader set this one.'),
    at: { type: 'string' },
    who: ref('who'),
  },
  ['state', 'at'],
  'A state a reader set earlier.',
)

const CHECK = object(
  {
    ...(PAST_CHECK.properties as Record<string, Json>),
    history: {
      description: 'Earlier states, oldest first.',
      type: 'array',
      items: ref('pastCheck'),
    },
  },
  ['state', 'at'],
  'The state a reader set for a checklist item. It shows while the document still holds `from`. For a keep choice `from` is empty and the state is keep, drop or unset.',
)

/** The JSON Schema of an answers file. */
export function answersSchema(): Json {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: schemaId('answers'),
    $comment: schemaComment(),
    title: 'parley answers',
    ...object(
      {
        doc: str('The id of the document these answers belong to.'),
        updated: str('When the file was last written.'),
        verdict: {
          description: 'reviewing while the round is open, then changes-requested or approved.',
          enum: [...VERDICTS],
        },
        finished: str('When the verdict was given. Absent while reviewing.'),
        summary: str("The reviewer's text on the whole document, given with the verdict."),
        blocking: strings(
          'The ids of the blocking questions with no current answer when the verdict was given.',
        ),
        comments: { description: 'The reviewer comments.', type: 'array', items: ref('comment') },
        choices: {
          description: 'Question id to the reviewer answer.',
          type: 'object',
          additionalProperties: ref('choice'),
        },
        seen: {
          description: 'Question id to the hash of the version the reviewer last looked at.',
          type: 'object',
          additionalProperties: { type: 'string' },
        },
        seenReplies: {
          description: 'Agent message id to when the reviewer first saw it.',
          type: 'object',
          additionalProperties: { type: 'string' },
        },
        agentReadAt: str('When the agent last read the answers.'),
        roundStartedAt: str('When the agent last started a new round.'),
        checks: {
          description:
            'Checklist item id to the state a reader set on the page; a keepable item id (document `keep: true`) to keep, drop or unset.',
          type: 'object',
          additionalProperties: ref('check'),
        },
        settings: object({ intro: { type: 'string' } }, []),
      },
      ['doc', 'updated', 'verdict', 'comments', 'choices'],
      "The file <id>.answers.json: the reviewer's comments, answers and verdict for one document. The server writes it; the agent reads it and replies into it.",
    ),
    $defs: {
      who: WHO,
      message: MESSAGE,
      pastChoice: PAST_CHOICE,
      choice: CHOICE,
      comment: COMMENT,
      pastCheck: PAST_CHECK,
      check: CHECK,
    },
  }
}
