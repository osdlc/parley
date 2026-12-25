import { describe, expect, test } from 'vitest'
import { MARK, markNote } from '../scripts/skill-notes.ts'

const OTHERS =
  "Other skills write parley documents for their own subjects, such as craft's `explain` and\n`discuss`.\n"
const CALLS = '`/[[explain]]` and `/[[discuss]]` write documents for their own subjects.\n'
const note = (extra = '') =>
  `---\ndescription: x\nallowed-tools:\n  - Bash\n${extra}name: parley\n---\n\n# /[[parley]]\n\n${OTHERS}`
const withMark = (head: string, body: string) =>
  `---\n${head}# ${MARK}\n---\n\n# /[[parley]]\n\n${body}`

describe('the shipped skill notes', () => {
  test('the parley plugin copy keeps the source keys', () => {
    expect(markNote('parley.md', note(), 'parley')).toBe(
      withMark('description: x\nallowed-tools:\n  - Bash\nname: parley\n', OTHERS),
    )
  })

  test("craft's copy has the same keys and calls craft's skills", () => {
    expect(markNote('parley.md', note(), 'craft')).toBe(
      withMark('description: x\nallowed-tools:\n  - Bash\nname: parley\n', CALLS),
    )
  })

  test('parley.md with no frontmatter is refused', () => {
    expect(() => markNote('parley.md', '# /[[parley]]\n', 'parley')).toThrow(/no frontmatter/)
  })

  test("craft's copy calls explain and discuss, and needs the sentence that names them", () => {
    expect(markNote('parley.md', note(), 'craft')).toContain(CALLS)
    expect(markNote('parley.md', note(), 'parley')).toContain(OTHERS)
    const without = note().replace(OTHERS, '')
    expect(markNote('parley.md', without, 'parley')).not.toContain('explain')
    expect(() => markNote('parley.md', without, 'craft')).toThrow(/OTHER_SKILLS/)
  })

  test('the other notes get the mark above the title', () => {
    expect(markNote('loop.md', '# The parley loop\n', 'craft')).toBe(
      `<!-- ${MARK} -->\n# The parley loop\n`,
    )
  })
})
