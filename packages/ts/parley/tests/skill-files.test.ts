/**
 * The skill folder's prose stays readable in parts. A harness may read only the start of a file,
 * so every long file opens with a contents list that matches its headings, every link to a
 * section reaches one, every `schema <name> --md` names a section, and `parley.md`'s Reference
 * list names every file beside it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { describe, expect, test } from 'vitest'

import { contents, SECTION_NAMES } from '../src/lib/reference-md.ts'
import { HEADING, slugger } from '../src/lib/slug.ts'

/** The skill folder `pnpm run bundle` builds. */
const SKILL = join(import.meta.dirname, '../build/skill/parley')
const read = (name: string) => readFileSync(join(SKILL, name), 'utf8')

/** Lines outside code fences. */
function prose(md: string): string[] {
  let fenced = false
  return md.split('\n').filter((line) => {
    if (line.startsWith('```')) fenced = !fenced
    return !fenced && !line.startsWith('```')
  })
}

/** Every heading's anchor, and the `##` ones in order. */
function headings(md: string): { top: string[]; all: Set<string> } {
  const slug = slugger()
  const top: string[] = []
  const all = new Set<string>()
  for (const line of prose(md)) {
    const m = HEADING.exec(line)
    if (!m) continue
    const anchor = slug(m[2]!)
    all.add(anchor)
    if (m[1] === '##') top.push(anchor)
  }
  return { top, all }
}

/** The anchors of the list right after the title. */
function contentsList(md: string): string[] {
  const lines = md.split('\n')
  const out: string[] = []
  for (const line of lines.slice(lines.findIndex((l) => l.startsWith('# ')) + 2)) {
    if (line === '') break
    const m = /^ *- \[[^\]]+\]\(#([^)]+)\)/.exec(line)
    if (m) out.push(m[1]!)
  }
  return out
}

const markdown = readdirSync(SKILL).filter((f) => f.endsWith('.md'))

describe('skill files', () => {
  for (const name of markdown) {
    const md = read(name)
    if (md.split('\n').length > 200)
      test(`${name} opens with a contents list of its sections`, () => {
        const { top, all } = headings(md)
        const listed = contentsList(md)
        expect(listed.filter((a) => top.includes(a))).toEqual(top)
        for (const a of listed) expect(all).toContain(a)
      })

    test(`${name}: every link to a file or section beside it resolves`, () => {
      for (const line of prose(md))
        for (const [, file, anchor] of line.matchAll(/\]\(([\w-]*\.md)?(?:#([^)]+))?\)/g)) {
          if (file === undefined && anchor === undefined) continue
          const target = file ?? name
          expect(existsSync(join(SKILL, target))).toBe(true)
          if (anchor) expect(headings(read(target)).all).toContain(anchor)
        }
    })
  }

  test('every `schema <name> --md` names a section', () => {
    for (const name of markdown)
      for (const [, arg] of read(name).matchAll(/schema ([\w<>-]+) --md/g))
        if (arg !== '<type>' && arg !== '<name>') expect(SECTION_NAMES, name).toContain(arg!)
  })

  test('the built parley.mjs prints a block section and the index', () => {
    const run = (...args: string[]) =>
      spawnRunner(process.execPath).run([join(SKILL, 'parley.mjs'), ...args], { cwd: SKILL })
    const figure = run('schema', 'figure', '--md')
    expect(figure.exitCode).toBe(0)
    expect(figure.stdout).toMatch(/^### figure block/)
    const index = run('schema', '--md')
    expect(index.exitCode).toBe(0)
    expect(index.stdout).toMatch(/^# Parley field reference/)
  })

  // The `help-<topic>.txt` files are the text of `parley help <topic>`; the command reads them and
  // the skill note does not send an agent to them.
  test("parley.md's Reference list names every file beside it", () => {
    const md = read('parley.md')
    const reference = md.slice(md.indexOf('## Reference'))
    for (const e of readdirSync(SKILL, { withFileTypes: true })) {
      if (e.name === 'parley.md' || e.name === 'parley.mjs' || /^help-.*\.txt$/.test(e.name))
        continue
      expect(reference).toContain(`\`${e.isDirectory() ? `${e.name}/` : e.name}\``)
    }
  })
})

describe('the generated contents list', () => {
  test('throws on a heading with no paragraph under it', () => {
    expect(() => contents(['## A', '## B', 'Text.'])).toThrow('needs a paragraph')
    expect(() => contents(['## A', '| x |'])).toThrow('needs a paragraph')
    expect(() => contents(['## A', '```json\n{}\n```'])).toThrow('needs a paragraph')
    for (const item of ['- x', '* x', '1. x'])
      expect(() => contents(['## A', item])).toThrow('needs a paragraph')
  })

  test('numbers a repeated heading across every level', () => {
    expect(contents(['## A b', 'One.', '## A b', 'Two.'])).toBe(
      '- [A b](#a-b): One.\n- [A b](#a-b-1): Two.',
    )
    expect(contents(['# A', '#### B', 'Text.', '## A', 'One.', '## B', 'Two.'])).toBe(
      '- [A](#a-1): One.\n- [B](#b-1): Two.',
    )
  })
})
