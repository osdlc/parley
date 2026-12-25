/**
 * The gallery's cases (`scripts/gallery-cases.ts`) are derived from the catalogue and the
 * examples, so a new block type needs no change there.
 */
import { describe, expect, test } from 'vitest'

import { BLOCK_TYPES } from '../src/blocks/index.ts'
import { galleryCases, FROM_EXAMPLES, MANY, problemsOf } from '../scripts/gallery-cases.ts'

const cases = galleryCases()

describe('gallery cases', () => {
  test('every block type has the catalogue example and a review case', () => {
    for (const type of BLOCK_TYPES) {
      const mine = cases.filter((c) => c.type === type)
      expect(mine.map((c) => c.id)).toEqual(
        expect.arrayContaining([`${type}--example`, `${type}--reviewed`]),
      )
      expect(mine.find((c) => c.id === `${type}--example`)!.problems).toEqual([])
    }
  })
  test('case ids are unique and valid document ids', () => {
    const ids = cases.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9][a-z0-9-]*$/)
  })
  test('problems are what check reports; only empty and invalid cases may have any', () => {
    for (const c of cases) {
      expect(c.problems).toEqual(problemsOf(c.doc))
      if (c.problems.length) expect(c.id).toMatch(/--(empty|invalid)$/)
    }
  })
  test('the invalid case is rejected', () => {
    for (const c of cases.filter((c) => c.id.endsWith('--invalid')))
      expect(c.problems.length).toBeGreaterThan(0)
  })
  test('the review case carries a comment, and a choice when the page has a question', () => {
    for (const c of cases.filter((c) => c.id.endsWith('--reviewed'))) {
      expect(c.answers!.comments.length).toBeGreaterThan(0)
      if (c.doc.questions?.length)
        expect(Object.keys(c.answers!.choices)).toEqual([c.doc.questions[0]!.id])
    }
  })
  test('a many case has that many items; example documents add at most a few', () => {
    const t = cases.find((c) => c.id === 'table--many')!
    expect(Object.values(t.doc.blocks[0]!).some((v) => Array.isArray(v) && v.length === MANY)).toBe(
      true,
    )
    for (const type of BLOCK_TYPES)
      expect(
        cases.filter(
          (c) => c.type === type && !/--(example|reviewed|many|long|empty|invalid)$/.test(c.id),
        ).length,
      ).toBeLessThanOrEqual(FROM_EXAMPLES)
  })
})
