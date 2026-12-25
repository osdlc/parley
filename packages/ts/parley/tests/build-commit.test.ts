/** The commit the build stamp names, with PARLEY_BUILD_COMMIT set and unset. */
import { describe, expect, test } from 'vitest'

import { buildCommit } from '../scripts/build-commit.ts'

const SHA = '0C9D882913C902A5D56D8D757AB5D065BA4F3F59'

describe('buildCommit', () => {
  test('set: the given sha, cut to 12 digits, with no dirty check', () => {
    let asked = false
    const fallback = () => {
      asked = true
      return 'aaaaaaaaaaaa-dirty'
    }
    expect(buildCommit(SHA, fallback)).toBe('0c9d882913c9')
    expect(buildCommit('0c9d882913c9', fallback)).toBe('0c9d882913c9')
    expect(asked).toBe(false)
  })

  test('unset or empty: the fallback, dirty mark and all', () => {
    expect(buildCommit(undefined, () => 'aaaaaaaaaaaa-dirty')).toBe('aaaaaaaaaaaa-dirty')
    expect(buildCommit('', () => '')).toBe('')
  })

  test('a value that is not a sha fails', () => {
    for (const bad of ['HEAD', '0c9d88', 'zzzzzzzzzzzz', `${SHA}0`, '0c9d882913c9-dirty'])
      expect(() => buildCommit(bad, () => ''), bad).toThrow('PARLEY_BUILD_COMMIT must be')
  })
})
