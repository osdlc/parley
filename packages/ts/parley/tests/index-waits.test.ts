/** Who a document waits on, as the index shows it, and the new-reply count it shares with the page. */
import { describe, expect, test } from 'vitest'

import { unreadReply } from '../src/lib/ack.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers, type Answers, type Message, type Question } from '../src/lib/doc.ts'
import { versionLine } from '../src/lib/build-info.ts'
import { indexPage, sortEntries, type IndexEntry } from '../src/lib/index-page.ts'
import { unreadReplies, waitsOn } from '../src/lib/waits.ts'

const AT = '2026-10-21T10:00:00Z'
const agent = (id: string): Message => ({ id, from: 'agent', text: 'A.', at: AT })
const reviewer = (id: string): Message => ({ id, from: 'reviewer', text: 'R.', at: AT })
const Q: Question = { id: 'q', kind: 'text', prompt: 'Q?' }
const DOC = {
  id: 'x',
  title: 'X',
  created: '2026-10-21',
  blocks: [{ id: 'p', type: 'prose', text: 'Hi.' }],
  questions: [Q],
} as ParleyDoc
const answers = (over: Partial<Answers> = {}): Answers => ({ ...emptyAnswers('x'), ...over })

describe('unreadReply', () => {
  test('an agent reply with no seen mark is new', () => {
    const t = [agent('a1')]
    expect(unreadReply(t[0], t, undefined)).toBe(true)
  })
  test('a seen mark, a reviewer message after it, or no id makes it not new', () => {
    const t = [agent('a1'), reviewer('r1')]
    expect(unreadReply(t[0], [t[0]!], { a1: AT })).toBe(false)
    expect(unreadReply(t[0], t, undefined)).toBe(false)
    expect(unreadReply({ from: 'agent' }, [], undefined)).toBe(false)
    expect(unreadReply(t[1], t, undefined)).toBe(false)
  })
  test('a seen mark named like an Object.prototype key is not inherited', () => {
    const m = agent('constructor')
    expect(unreadReply(m, [m], {})).toBe(true)
  })
})

describe('unreadReplies', () => {
  test('counts new agent replies in comments and in the questions of the document', () => {
    const a = answers({
      comments: [
        { id: 'c', node: 'p', text: 'C', at: AT, sent: AT, replies: [agent('a1'), agent('a2')] },
      ],
      choices: {
        q: { selected: [], ask: 'Ask', at: AT, sent: AT, replies: [agent('a3')] },
        gone: { selected: [], ask: 'Old', at: AT, sent: AT, replies: [agent('a4')] },
      },
      seenReplies: { a2: AT },
    })
    expect(unreadReplies(a, [Q])).toBe(2)
  })
})

describe('waitsOn', () => {
  test('counts only the threads the page shows: not a comment on a node the document lacks', () => {
    const on = (node: string) =>
      answers({
        comments: [{ id: 'c', node, text: 'C', at: AT, sent: AT, replies: [agent('a1')] }],
      })
    expect(waitsOn(DOC, on('gone-node'), false).unread).toBe(0)
    expect(waitsOn(DOC, on('p'), false).unread).toBe(1)
    expect(waitsOn(DOC, on('x'), false).unread).toBe(1)
  })
  test('counts a new reply on a table cell, whose thread shows with its row', () => {
    const doc = {
      ...DOC,
      blocks: [
        {
          id: 't',
          type: 'table',
          columns: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
          rows: [{ id: 'r', cells: { a: 'One', b: 'Two' } }],
        },
      ],
    } as unknown as ParleyDoc
    const on = (node: string) =>
      answers({
        comments: [{ id: 'c', node, text: 'C', at: AT, sent: AT, replies: [agent('a1')] }],
      })
    expect(waitsOn(doc, on('r.b'), false).unread).toBe(1)
    expect(waitsOn(doc, on('r.gone'), false).unread).toBe(0)
  })
  test('skips a malformed comment, reply list or choice, as the index did before', () => {
    const odd = {
      ...answers(),
      comments: [
        null,
        { id: 'c', node: 'p', text: 'C', at: AT, sent: AT, replies: 'nope' },
        { id: 'd', node: 'p', text: 'D', at: AT, sent: AT, replies: [null, agent('a1')] },
      ],
      choices: { q: null, r: { selected: 'x', at: AT, replies: {} } },
    } as unknown as Answers
    expect(waitsOn(DOC, odd, false)).toMatchObject({ on: 'agent', unread: 1, unreplied: 1 })
  })
  test('carries the new-reply count and reads a file with no lists', () => {
    const a = answers({
      comments: [{ id: 'c', node: 'p', text: 'C', at: AT, sent: AT, replies: [agent('a1')] }],
    })
    expect(waitsOn(DOC, a, false)).toMatchObject({ on: 'reviewer', unread: 1 })
    const bare = { doc: 'x', updated: AT, verdict: 'reviewing' } as Answers
    expect(waitsOn(DOC, bare, false)).toMatchObject({ on: 'reviewer', unread: 0, unreplied: 0 })
  })
  test('a reviewer reply after the agent waits on the agent and clears the count', () => {
    const a = answers({
      comments: [
        {
          id: 'c',
          node: 'p',
          text: 'C',
          at: AT,
          sent: AT,
          replies: [agent('a1'), { ...reviewer('r1'), sent: AT }],
        },
      ],
    })
    expect(waitsOn(DOC, a, false)).toMatchObject({ on: 'agent', unread: 0 })
  })
})

const entry = (id: string, on: IndexEntry['on'], updated: string, unread = 0): IndexEntry => ({
  id,
  title: id,
  on,
  detail: `${id} detail`,
  unread,
  updated,
  created: '2026-01-01',
})
const ENTRIES = [
  entry('done', 'finished', '2026-10-21'),
  entry('agent-old', 'agent', '2026-10-01'),
  entry('you-old', 'reviewer', '2026-10-01'),
  entry('agent-new', 'agent', '2026-10-20'),
  entry('you-new', 'reviewer', '2026-10-20', 3),
  entry('bad', 'unreadable', '2026-10-10'),
]
const ids = (html: string) => [...html.matchAll(/href="\/d\/([^"]+)"/g)].map((m) => m[1])

describe('the index page', () => {
  test('sorts waiting for you first, then the agent, then finished, newest first in each', () => {
    expect(sortEntries(ENTRIES).map((e) => e.id)).toEqual([
      'you-new',
      'bad',
      'you-old',
      'agent-new',
      'agent-old',
      'done',
    ])
  })
  test('labels each card by who it waits on and counts new replies', () => {
    const html = indexPage('/d', ENTRIES)
    expect(html).toContain('<span class="chip st-you">Waiting for you</span>')
    expect(html).toContain('<span class="chip st-agent">Waiting for the agent</span>')
    expect(html).toContain('<span class="chip st-done">Finished</span>')
    expect(html).toContain('<span class="chip st-bad">Cannot be read</span>')
    expect(html).toContain('<span class="new">3 new replies</span>')
    expect(html.match(/class="new"/g)).toHaveLength(1)
    expect(html).not.toContain('class="kind"')
  })
  test('the foot shows the version, and says when a newer build is on disk', () => {
    expect(indexPage('/d', ENTRIES)).toContain(`<p class="ver">parley ${versionLine()}</p>`)
    expect(indexPage('/d', ENTRIES, undefined, undefined, true)).toContain(
      'A newer parley is on disk',
    )
  })
  test("the foot links to the server's load", () => {
    expect(indexPage('/d', ENTRIES)).toContain('<a href="/server">Server load</a>')
  })
  test('show keeps one state; an unknown show lists everything', () => {
    expect(ids(indexPage('/d', ENTRIES, undefined, 'you'))).toEqual(['you-new', 'bad', 'you-old'])
    expect(ids(indexPage('/d', ENTRIES, undefined, 'agent'))).toEqual(['agent-new', 'agent-old'])
    expect(ids(indexPage('/d', ENTRIES, undefined, 'finished'))).toEqual(['done'])
    expect(ids(indexPage('/d', ENTRIES, undefined, 'bogus'))).toHaveLength(6)
  })
  test('the rail counts every state and marks the current filter', () => {
    const html = indexPage('/d', ENTRIES, undefined, 'agent')
    expect(html).toContain('<a href="/?show=you">Waiting for you<span class="n">3</span></a>')
    expect(html).toContain(
      '<a href="/?show=agent" aria-current="page">Waiting for the agent<span class="n">2</span></a>',
    )
    expect(html).toContain('<a href="/">All documents<span class="n">6</span></a>')
  })
  test('an empty filter says nothing is in it', () => {
    expect(indexPage('/d', [entry('a', 'agent', AT)], undefined, 'you')).toContain(
      '<p class="empty">Nothing is waiting for you.</p>',
    )
  })
})
