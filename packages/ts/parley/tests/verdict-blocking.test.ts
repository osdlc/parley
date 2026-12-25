/** The open blocking questions stored on the verdict: validation, the server's merge and the clearing. */
import { describe, expect, test } from 'vitest'
import { answersProblem } from '../src/lib/answers-shape.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { recordAnswers } from '../src/lib/lifecycle.ts'

const T1 = '2026-10-20T00:00:00.000Z'
const T2 = '2026-10-21T00:00:00.000Z'
const T3 = '2026-10-22T00:00:00.000Z'
const given = (over: Partial<Answers> = {}): Answers => ({
  ...emptyAnswers('demo'),
  verdict: 'changes-requested',
  finished: T1,
  blocking: ['q1', 'q2'],
  ...over,
})

describe('Answers.blocking', () => {
  test('the shape accepts a list of ids and refuses anything else', () => {
    expect(answersProblem(given())).toBeUndefined()
    expect(answersProblem(emptyAnswers('demo'))).toBeUndefined()
    expect(answersProblem({ ...given(), blocking: 'q1' })).toContain('blocking')
    expect(answersProblem({ ...given(), blocking: [1] })).toContain('blocking')
  })

  test('the server keeps the list a page saves with a verdict', () => {
    const saved = recordAnswers(emptyAnswers('demo'), given(), [], 1, new Date(T2))
    expect(saved.blocking).toEqual(['q1', 'q2'])
    const again = recordAnswers(saved, saved, [], 1, new Date(T3))
    expect(again.blocking).toEqual(['q1', 'q2'])
  })

  test('a new round since the verdict clears the list with it', () => {
    const prev = given({ roundStartedAt: T2 })
    const saved = recordAnswers(prev, given({ roundStartedAt: T2 }), [], 1, new Date(T3))
    expect(saved.verdict).toBe('reviewing')
    expect(saved.blocking).toBeUndefined()
  })
})
