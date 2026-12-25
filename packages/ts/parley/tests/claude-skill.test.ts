/**
 * The Claude skill bundle (scripts/claude-skill.ts): `SKILL.md` from the skill note, the rules of
 * the Agent Skills format on the folder, the zip's shape, and a build from the real skill folder
 * that `pnpm run bundle` wrote, with `parley.mjs` run from the unpacked folder.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { runChecked, spawnRunner } from '@osdlc/command-seam'
import { afterAll, describe, expect, test } from 'vitest'

import {
  ALLOWED_KEYS,
  buildClaudeSkill,
  bundleNote,
  COMPATIBILITY,
  COMPATIBILITY_MAX,
  LICENSE,
  skillMd,
  splitNote,
  validateSkill,
  validateZip,
  ZIP,
  ZIP_MTIME,
} from '../scripts/claude-skill.ts'
import { readTree } from '../scripts/folder.ts'
import { CLAUDE_MARK, MARK } from '../scripts/skill-notes.ts'

const PKG = join(import.meta.dirname, '..')
/** The skill folder `pnpm run bundle` builds. */
const SKILL = join(PKG, 'build', 'skill', 'parley')
const { version } = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as {
  version: string
}

const roots: string[] = []
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true })
})
const tempDir = (name: string) => {
  const d = mkdtempSync(join(tmpdir(), `parley-claude-skill-${name}-`))
  roots.push(d)
  return d
}
const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const NOTE = `---
description: |
  Check a parley document.
  Then serve it.
allowed-tools:
  - Bash
  - Read
name: parley
# ${MARK}
---

# /[[parley]]

Read /[[parley]] and \`[[loop]]\`.
`

/** A folder that passes `validateSkill`: `SKILL.md` with the fields the format wants. */
function goodSkill(dir: string, extra: Record<string, string> = {}): string {
  const skill = join(dir, 'parley')
  write(join(skill, 'SKILL.md'), skillMd(NOTE, version))
  for (const [rel, text] of Object.entries(extra)) write(join(skill, rel), text)
  return skill
}

describe('SKILL.md from the skill note', () => {
  const md = skillMd(NOTE, version)
  const { frontmatter, body } = splitNote(md)

  test('carries exactly the keys an upload accepts, in the spec order', () => {
    expect(Object.keys(frontmatter)).toEqual([...ALLOWED_KEYS])
  })

  test('folds the description to one line and keeps the name', () => {
    expect(frontmatter.name).toBe('parley')
    expect(frontmatter.description).toBe('Check a parley document. Then serve it.')
  })

  test('adds the license, the compatibility line and the version', () => {
    expect(frontmatter.license).toBe(LICENSE)
    expect(frontmatter.compatibility).toBe(COMPATIBILITY)
    expect(COMPATIBILITY.length).toBeLessThanOrEqual(COMPATIBILITY_MAX)
    expect(frontmatter.metadata).toEqual({
      version,
      homepage: 'https://osdlc.github.io/parley/',
    })
  })

  test('writes allowed-tools as the space-separated string the spec wants', () => {
    expect(frontmatter['allowed-tools']).toBe('Bash Read')
  })

  test('marks the body and renders the skill call, leaving document wikilinks alone', () => {
    expect(body).toBe(
      `\n<!-- ${CLAUDE_MARK} -->\n\n# \`/parley\`\n\nRead \`/parley\` and \`[[loop]]\`.\n`,
    )
    expect(md).not.toContain(MARK)
  })

  test('refuses a note without frontmatter, a description or allowed-tools', () => {
    expect(() => skillMd('# parley\n', version)).toThrow(/no frontmatter/)
    expect(() => skillMd('---\nname: parley\n---\n# p\n', version)).toThrow(/no description/)
    expect(() => skillMd('---\ndescription: x\n---\n# p\n', version)).toThrow(/no allowed-tools/)
  })
})

describe('the notes beside SKILL.md', () => {
  test("the export's mark becomes the bundle's, and the skill call is rendered", () => {
    expect(bundleNote(`<!-- ${MARK} -->\n# The loop\n\nSee /[[parley]].\n`)).toBe(
      `<!-- ${CLAUDE_MARK} -->\n# The loop\n\nSee \`/parley\`.\n`,
    )
  })

  test('a file with no mark is left as it is but for the call', () => {
    expect(bundleNote('A `[[name]]` wikilink opens `name.md`.\n')).toBe(
      'A `[[name]]` wikilink opens `name.md`.\n',
    )
  })
})

describe('the format rules on the folder', () => {
  test('a folder built from the note passes', () => {
    expect(validateSkill(goodSkill(tempDir('good')), version)).toEqual([])
  })

  test('a key the spec does not list fails', () => {
    const skill = goodSkill(tempDir('key'))
    const md = readFileSync(join(skill, 'SKILL.md'), 'utf8').replace(
      '---\n\n',
      'argument-hint: x\n---\n\n',
    )
    writeFileSync(join(skill, 'SKILL.md'), md)
    expect(validateSkill(skill, version)).toEqual([
      'SKILL.md frontmatter has the key argument-hint, which an upload refuses',
    ])
  })

  test('the name must follow the rule and be the folder name', () => {
    const skill = goodSkill(tempDir('name'))
    const md = readFileSync(join(skill, 'SKILL.md'), 'utf8')
    writeFileSync(join(skill, 'SKILL.md'), md.replace('name: parley', 'name: Parley--x'))
    expect(validateSkill(skill, version)).toEqual([
      'name "Parley--x" is not 1 to 64 lowercase letters, digits and single hyphens',
    ])
    writeFileSync(join(skill, 'SKILL.md'), md.replace('name: parley', 'name: parley-skill'))
    expect(validateSkill(skill, version)).toEqual([
      "name parley-skill is not the folder's name parley",
    ])
  })

  test('the name must not hold a word the Skills API reserves', () => {
    const skill = join(tempDir('reserved'), 'claude-parley')
    write(
      join(skill, 'SKILL.md'),
      skillMd(NOTE, version).replace('name: parley', 'name: claude-parley'),
    )
    expect(validateSkill(skill, version)).toEqual([
      'name claude-parley holds the reserved word claude',
    ])
  })

  test('a long description, an XML tag and a stale version fail', () => {
    const skill = goodSkill(tempDir('desc'))
    const md = readFileSync(join(skill, 'SKILL.md'), 'utf8')
    writeFileSync(
      join(skill, 'SKILL.md'),
      md.replace(/^description: .*$/m, `description: ${'x'.repeat(1025)}`),
    )
    expect(validateSkill(skill, version)).toEqual(['description is not 1 to 1024 characters'])
    writeFileSync(
      join(skill, 'SKILL.md'),
      md.replace(/^description: .*$/m, 'description: a <b>tag</b>'),
    )
    expect(validateSkill(skill, version)).toEqual(['description holds an XML tag'])
    expect(validateSkill(skill, '9.9.9')).toContain('metadata.version is not 9.9.9')
  })

  test('a leftover parley.md and an unrendered call fail', () => {
    const skill = goodSkill(tempDir('files'), {
      'parley.md': '# parley\n',
      'loop.md': 'See /[[parley]].\n',
    })
    expect(validateSkill(skill, version)).toEqual([
      'parley.md is still there beside SKILL.md',
      'loop.md still has an unrendered skill call /[[...]]',
    ])
  })

  test('a folder with no SKILL.md fails at once', () => {
    const dir = tempDir('none')
    expect(validateSkill(dir, version)).toEqual([`${dir} has no SKILL.md`])
  })
})

describe('the zip', () => {
  const zip = spawnRunner('zip')
  test('the folder zipped under its own name passes', () => {
    const out = tempDir('zip')
    const skill = goodSkill(out, { 'parley.mjs': '#!/usr/bin/env node\n' })
    chmodSync(join(skill, 'parley.mjs'), 0o755)
    runChecked(zip, ['-r', '-X', '-q', ZIP, 'parley'], { cwd: out })
    expect(validateZip(join(out, ZIP), skill)).toEqual([])
  })

  test('a parley.mjs that is not executable fails', () => {
    const out = tempDir('mode')
    const skill = goodSkill(out, { 'parley.mjs': '#!/usr/bin/env node\n' })
    chmodSync(join(skill, 'parley.mjs'), 0o644)
    runChecked(zip, ['-r', '-X', '-q', ZIP, 'parley'], { cwd: out })
    expect(validateZip(join(out, ZIP), skill)).toEqual([
      'parley.mjs is not executable once unzipped',
    ])
  })

  test('files at the root of the zip, or a file that differs, fail', () => {
    const out = tempDir('flat')
    const skill = goodSkill(out, { 'loop.md': 'one\n' })
    runChecked(zip, ['-r', '-X', '-q', join(out, ZIP), '.'], { cwd: skill })
    expect(validateZip(join(out, ZIP), skill)).toEqual([
      expect.stringMatching(/^entries outside parley\/: /),
      expect.stringMatching(/^the zip differs from the folder at /),
    ])
    rmSync(join(out, ZIP))
    runChecked(zip, ['-r', '-X', '-q', ZIP, 'parley'], { cwd: out })
    writeFileSync(join(skill, 'loop.md'), 'two\n')
    expect(validateZip(join(out, ZIP), skill)).toEqual([
      'the zip differs from the folder at loop.md',
    ])
  })
})

describe('the bundle built from the skill folder', () => {
  const out = tempDir('build')
  const built = buildClaudeSkill(SKILL, out, version)
  const dir = join(out, 'parley')
  const md = readFileSync(join(dir, 'SKILL.md'), 'utf8')

  test('holds every file of the skill folder, with parley.md as SKILL.md', () => {
    const want = [...readTree(SKILL).keys()].map((f) => (f === 'parley.md' ? 'SKILL.md' : f)).sort()
    expect(built.files).toEqual(want)
    expect(built.zipBytes).toBeGreaterThan(0)
    expect(built.zipBytes).toBeLessThan(built.bytes)
  })

  test('SKILL.md names the version and renders the skill call', () => {
    expect(splitNote(md).frontmatter.metadata).toMatchObject({ version })
    expect(md).toContain('# `/parley`')
    expect(md).not.toContain('[[parley]]')
  })

  test("SKILL.md's Reference list names every file beside it", () => {
    const reference = md.slice(md.indexOf('## Reference'))
    for (const rel of built.files) {
      if (rel === 'SKILL.md' || rel === 'parley.mjs' || /^help-.*\.txt$/.test(rel)) continue
      const top = rel.includes('/') ? `${rel.split('/')[0]}/` : rel
      expect(reference).toContain(`\`${top}\``)
    }
  })

  test('the zip holds the folder alone and parley.mjs runs help from the unpacked folder', () => {
    const where = tempDir('unpacked')
    runChecked(spawnRunner('unzip'), ['-q', built.zip, '-d', where], { cwd: where })
    expect(readdirSync(where)).toEqual(['parley'])
    expect(existsSync(join(where, 'parley', 'SKILL.md'))).toBe(true)
    const help = spawnRunner(process.execPath).run([join(where, 'parley', 'parley.mjs'), 'help'], {
      cwd: where,
    })
    expect(help.exitCode).toBe(0)
    expect(help.stdout).toContain('loop')
  })

  test('the zip lists its entries sorted, each with the fixed time', () => {
    const info = runChecked(spawnRunner('unzip'), ['-Z', '-T', built.zip], {
      cwd: out,
      env: { TZ: 'UTC' },
    })
    const rows = info.stdout.split('\n').filter((l) => / parley\//.test(l))
    const names = rows.map((l) => l.slice(l.indexOf(' parley/') + 1).replace(/\/$/, ''))
    expect(names).toEqual([...names].sort())
    const stamp = ZIP_MTIME.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '.')
    for (const row of rows) expect(row).toContain(` ${stamp} `)
  })

  test('two builds of the same files give the same zip bytes', () => {
    const again = buildClaudeSkill(SKILL, tempDir('again'), version)
    expect(readFileSync(again.zip)).toEqual(readFileSync(built.zip))
  })

  test('a build into a folder keeps the other files there', () => {
    const shared = tempDir('shared')
    write(join(shared, 'other', 'SKILL.md'), 'another skill\n')
    buildClaudeSkill(SKILL, shared, version)
    expect(readFileSync(join(shared, 'other', 'SKILL.md'), 'utf8')).toBe('another skill\n')
    expect(readdirSync(shared).sort()).toEqual(['other', 'parley', ZIP])
  })

  test('a folder that is not the built skill fails before anything is written', () => {
    const shared = tempDir('empty')
    expect(() => buildClaudeSkill(tempDir('noskill'), shared, version)).toThrow(
      /run pnpm run bundle first/,
    )
    expect(readdirSync(shared)).toEqual([])
  })
}, 120_000)
