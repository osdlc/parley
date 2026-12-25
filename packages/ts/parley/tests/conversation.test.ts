/**
 * The whole document conversation as the agent reads it: a comment on the document id is marked
 * whole, its line and hint name the whole document, and a reviewer message after the agent's reply
 * waits again under the same thread id.
 */
import { describe, expect, test } from 'vitest'

import { itemLine, itemName, pendingSends, sentItems } from '../src/lib/answers.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import type { Answers } from '../src/lib/doc.ts'

const at = (m: number) => `2026-10-20T10:0${m}:00.000Z`
const answers = (replies: NonNullable<Answers['comments'][number]['replies']>): Answers => ({
  ...emptyAnswers('demo'),
  comments: [
    { id: 'c1', node: 'demo', text: 'Is this ready?', at: at(0), sent: at(0), replies },
    { id: 'c2', node: 'intro', text: 'Why?', at: at(0), sent: at(0) },
  ],
})

describe('whole document conversation', () => {
  test('a comment on the document id is whole; one on an item is not', () => {
    const [doc, item] = sentItems(answers([]), [], 1)
    expect(doc).toMatchObject({ id: 'c1', item: 'demo', whole: true })
    expect(item!.whole).toBeUndefined()
    expect(itemLine(doc!)).toContain('[comment] c1 on demo (the whole document)')
    expect(itemLine(item!)).toContain('[comment] c2 on intro\n')
    expect(itemName(doc!)).toBe('the whole document')
    expect(itemName(item!)).toBe('intro')
  })

  test('the agent replied: nothing waits; a new message waits again with its text and the root', () => {
    const replied = answers([{ id: 'm1', from: 'agent', text: 'Nearly.', at: at(1) }])
    expect(pendingSends(replied, [], 1).map((i) => i.id)).toEqual(['c2'])
    const again = answers([
      { id: 'm1', from: 'agent', text: 'Nearly.', at: at(1) },
      { id: 'm2', from: 'reviewer', text: 'What is left?', at: at(2), sent: at(2) },
    ])
    expect(pendingSends(again, [], 1)[1]).toMatchObject({
      id: 'c1',
      whole: true,
      text: 'What is left?',
      replyTo: 'Nearly.',
      sent: at(2),
    })
  })

  test('every reviewer message since the agent last wrote is listed, and the line quotes the agent', () => {
    const two = answers([
      { id: 'm1', from: 'agent', text: 'Nearly.', at: at(1) },
      { id: 'm2', from: 'reviewer', text: 'Message A', at: at(2), sent: at(2) },
      { id: 'm3', from: 'reviewer', text: 'Message B', at: at(3), sent: at(3) },
    ])
    const i = pendingSends(two, [], 1)[1]!
    expect(i).toMatchObject({ text: 'Message B', messages: ['Message A', 'Message B'] })
    expect(i.replyTo).toBe('Nearly.')
    const line = itemLine(i)
    expect(line).toContain('reply to “Nearly.”')
    expect(line).toContain('  Message A\n  Message B')
    expect(line).not.toContain('Is this ready?')
  })

  test('with no agent reply yet, the root and the replies after it are all listed', () => {
    const run = answers([
      { id: 'm2', from: 'reviewer', text: 'And the tests?', at: at(2), sent: at(2) },
    ])
    const i = pendingSends(run, [], 1).find((x) => x.id === 'c1')!
    expect(i.messages).toEqual(['Is this ready?', 'And the tests?'])
    expect(i.replyTo).toBeUndefined()
  })

  test('one message alone keeps the plain line, with no messages list', () => {
    expect(pendingSends(answers([]), [], 1)[0]!.messages).toBeUndefined()
  })

  test('a comment on the document id that quotes words is not the whole document conversation', () => {
    const a: Answers = {
      ...emptyAnswers('demo'),
      comments: [
        {
          id: 'c3',
          node: 'demo',
          text: 'This word?',
          at: at(0),
          sent: at(0),
          selector: { type: 'TextQuoteSelector', exact: 'ready' },
        },
      ],
    }
    expect(sentItems(a, [], 1)[0]!.whole).toBeUndefined()
  })
})
