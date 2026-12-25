/**
 * The answers file has a published JSON Schema. It agrees with the server's own check
 * (`answersProblem`), carries a `$id` and a version like the document schema, and every answers
 * file shipped under `examples/` passes it.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'
import Ajv2020 from 'ajv/dist/2020.js'

import { main as schemaMain } from '../src/commands/schema.ts'
import { answersSchema, SCHEMA_VERSION } from '../src/lib/answers-schema.ts'
import { answersProblem } from '../src/lib/answers-shape.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { documentSchema } from '../src/lib/reference.ts'

const validate = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true }).compile(
  answersSchema(),
)

/** An answers file that uses every field the format has. */
const FULL: Answers & { settings: { intro: string } } = {
  doc: 'demo',
  updated: '2026-10-27T10:00:00.000Z',
  verdict: 'changes-requested',
  finished: '2026-10-27T10:05:00.000Z',
  summary: 'Fix the lock order.',
  blocking: ['q1'],
  comments: [
    {
      id: 'c1',
      node: 'demo',
      text: 'Why this order?',
      at: '2026-10-27T10:01:00.000Z',
      by: 'reviewer',
      resolved: false,
      sent: '2026-10-27T10:02:00.000Z',
      selector: { type: 'TextQuoteSelector', exact: 'order', prefix: 'the ', suffix: ' of' },
      reviewerAck: '2026-10-27T10:03:00.000Z',
      replies: [
        { id: 'm1', from: 'agent', text: 'Because.', at: '2026-10-27T10:04:00.000Z', revision: 1 },
      ],
    },
  ],
  choices: {
    q1: {
      selected: ['a'],
      at: '2026-10-27T10:01:30.000Z',
      note: 'ok',
      hash: 'abc',
      revision: 2,
      history: [{ selected: ['b'], at: '2026-10-27T09:59:00.000Z' }],
      reopened: { at: '2026-10-27T10:06:00.000Z', closed: true, resolution: 'done' },
    },
  },
  seen: { q1: 'abc' },
  seenReplies: { m1: '2026-10-27T10:04:30.000Z' },
  agentReadAt: '2026-10-27T10:05:30.000Z',
  roundStartedAt: '2026-10-27T09:00:00.000Z',
  checks: {
    a1: {
      state: 'done',
      from: 'todo',
      at: '2026-10-27T10:07:00.000Z',
      who: { id: 'u-1', name: 'Kim' },
      history: [{ state: 'doing', from: 'todo', at: '2026-10-27T10:06:30.000Z' }],
    },
  },
  settings: { intro: 'closed' },
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : e.name.endsWith('.answers.json')
        ? [join(dir, e.name)]
        : [],
  )
}

describe('the answers schema', () => {
  test('is JSON Schema 2020-12 with a $id and a version, as the document schema is', () => {
    const a = answersSchema()
    const d = documentSchema()
    expect(a['$schema']).toBe('https://json-schema.org/draft/2020-12/schema')
    expect(a['$id']).toBe(`urn:parley:schema:answers:${SCHEMA_VERSION}`)
    expect(a['$comment']).toBe(`parley schema version ${SCHEMA_VERSION}`)
    expect(d['$id']).toBe(`urn:parley:schema:document:${SCHEMA_VERSION}`)
    expect(d['$comment']).toBe(`parley schema version ${SCHEMA_VERSION}`)
  })

  test('`parley schema --answers` prints it', async () => {
    let out = ''
    const ctx = {
      cwd: process.cwd(),
      env: {},
      io: { stdout: (s: string) => (out += s), stderr: () => {} },
    } as unknown as CliContext
    expect(await schemaMain(['--answers'], ctx)).toBe(0)
    expect(JSON.parse(out)).toEqual(JSON.parse(JSON.stringify(answersSchema())))
  })

  test('accepts an empty file and one that uses every field', () => {
    expect(validate(emptyAnswers('demo')), JSON.stringify(validate.errors)).toBe(true)
    expect(validate(FULL), JSON.stringify(validate.errors)).toBe(true)
    expect(answersProblem(FULL)).toBeUndefined()
  })

  test('refuses what the server refuses', () => {
    const bad: unknown[] = [
      {},
      { ...FULL, verdict: 'maybe' },
      { ...FULL, comments: [{ id: 'c1' }] },
      { ...FULL, choices: { q1: { selected: 'a', at: 'x' } } },
      {
        ...FULL,
        comments: [
          { ...FULL.comments[0], replies: [{ id: 'm', from: 'bot', text: 't', at: 'x' }] },
        ],
      },
      { ...FULL, seen: { q1: 1 } },
    ]
    for (const body of bad) {
      expect(validate(body), JSON.stringify(body)).toBe(false)
      expect(answersProblem(body), JSON.stringify(body)).toBeDefined()
    }
  })

  test('every answers file under examples/ passes', () => {
    for (const path of files(new URL('../examples', import.meta.url).pathname)) {
      const body: unknown = JSON.parse(readFileSync(path, 'utf8'))
      expect(validate(body), `${path}: ${JSON.stringify(validate.errors)}`).toBe(true)
    }
  })
})
