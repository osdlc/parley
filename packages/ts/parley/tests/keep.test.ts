/**
 * Keep or drop: the keepable items of a document, the states stored beside the checklist states,
 * the answers schema that accepts them, the page data, and `parley kept`, which lists the media
 * files of the kept items (a finding's evidence and a steps block's frames included).
 */
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

import { describe, expect, test } from 'vitest'
import type { CliContext } from '@osdlc/cli-tool'
import Ajv2020 from 'ajv/dist/2020.js'

import { main as keptMain } from '../src/commands/kept.ts'
import { answersSchema } from '../src/lib/answers-schema.ts'
import { answersProblem } from '../src/lib/answers-shape.ts'
import { recordChecks } from '../src/lib/checks.ts'
import { checkDoc, compose, type ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { keepables, keepStates, keptPaths } from '../src/lib/keep.ts'

const frame = (id: string) => ({ id, src: `x/${id}.png`, alt: id })
const doc = (over: Record<string, unknown> = {}): ParleyDoc =>
  ({
    id: 'audit',
    title: 'Audit',
    created: '2026-11-21',
    keep: true,
    blocks: [
      { id: 'logo', type: 'figure', src: 'x/logo.png', alt: 'Logo' },
      { id: 'tour', type: 'steps', frames: [frame('s1'), frame('s2')] },
      {
        id: 'ux-1',
        type: 'finding',
        ref: 'UX-1',
        summary: 'Hidden button',
        severity: 'blocker',
        evidence: [
          { id: 'cart', src: 'x/cart.png', alt: 'Cart' },
          { id: 'flow', frames: [frame('f1'), frame('f2')] },
        ],
      },
      { id: 'sb', type: 'story', shots: ['x/sb.png', { path: 'docs/ref.png' }] },
    ],
    ...over,
  }) as unknown as ParleyDoc

const answers = (checks: Record<string, string>): Answers => ({
  ...emptyAnswers('audit'),
  checks: Object.fromEntries(
    Object.entries(checks).map(([id, state]) => [
      id,
      { state, from: '', at: '2026-11-21T10:00:00Z' },
    ]),
  ),
})

describe('keepables', () => {
  test('lists figure, steps, finding, evidence and story with the files each covers', () => {
    const k = Object.fromEntries(keepables(doc()).map((x) => [x.id, x]))
    expect(Object.keys(k)).toEqual(['logo', 'tour', 'ux-1', 'sb', 'ux-1.cart', 'ux-1.flow'])
    expect(k['tour']!.paths).toEqual(['x/s1.png', 'x/s2.png'])
    expect(k['ux-1']!.paths).toEqual([])
    expect(k['ux-1.flow']).toMatchObject({ parent: 'ux-1', paths: ['x/f1.png', 'x/f2.png'] })
    expect(k['sb']!.paths).toEqual(['x/sb.png', 'docs/ref.png'])
  })

  test('a frame is not keepable on its own', () => {
    expect(keepables(doc()).map((k) => k.id)).not.toContain('tour.s1')
  })

  test('an evidence entry follows its finding unless it has its own state', () => {
    const s = keepStates(doc(), answers({ 'ux-1': 'keep', 'ux-1.flow': 'drop' }))
    expect(s.get('ux-1.cart')).toBe('keep')
    expect(s.get('ux-1.flow')).toBe('drop')
    expect(s.get('logo')).toBe('unset')
  })
})

describe('keptPaths', () => {
  const dir = '/r/docs/parley'
  const a = answers({ logo: 'keep', 'ux-1': 'keep', 'ux-1.flow': 'drop', tour: 'drop' })
  test('kept, dropped and unset share no file and are sorted', () => {
    expect(keptPaths(doc(), a, dir, '/r')).toEqual([
      '/r/docs/parley/x/cart.png',
      '/r/docs/parley/x/logo.png',
    ])
    expect(keptPaths(doc(), a, dir, '/r', 'drop')).toEqual([
      '/r/docs/parley/x/f1.png',
      '/r/docs/parley/x/f2.png',
      '/r/docs/parley/x/s1.png',
      '/r/docs/parley/x/s2.png',
    ])
    expect(keptPaths(doc(), a, dir, '/r', 'unset')).toEqual([
      '/r/docs/parley/x/sb.png',
      '/r/docs/ref.png',
    ])
  })
  test('a file any item keeps is kept', () => {
    const d = doc({
      blocks: [
        { id: 'a', type: 'figure', src: 'x/same.png', alt: 'a' },
        { id: 'b', type: 'figure', src: 'x/same.png', alt: 'b' },
      ],
    })
    const both = answers({ a: 'drop', b: 'keep' })
    expect(keptPaths(d, both, dir, '/r')).toEqual(['/r/docs/parley/x/same.png'])
    expect(keptPaths(d, both, dir, '/r', 'drop')).toEqual([])
  })
  test('unset after a toggle off', () => {
    expect(keptPaths(doc(), answers({ logo: 'unset' }), dir, '/r')).toEqual([])
  })
})

describe('the stored state', () => {
  const at = (n: number) => new Date(2026, 10, 21, 10, n).toISOString()
  const page = (checks: Record<string, unknown>): Answers =>
    ({ ...emptyAnswers('audit'), checks }) as Answers

  test('recordChecks stamps a keep state and keeps the replaced one in history', () => {
    const first = recordChecks(
      emptyAnswers('audit'),
      page({ logo: { state: 'keep', at: at(1) } }),
      doc(),
    )!
    expect(first['logo']).toMatchObject({ state: 'keep', from: '' })
    expect(first['logo']!.at).not.toBe(at(1))
    const second = recordChecks(
      page(first),
      page({ ...first, logo: { state: 'unset', at: at(2) } }),
      doc(),
    )!
    expect(second['logo']).toMatchObject({ state: 'unset' })
    expect(second['logo']!.history).toHaveLength(1)
    expect(second['logo']!.history![0]).toMatchObject({ state: 'keep' })
  })

  test('a keep state needs keep: true, a keepable id and a keep state', () => {
    const body = page({ logo: { state: 'keep', at: at(1) } })
    expect(recordChecks(emptyAnswers('audit'), body, doc({ keep: undefined }))).toBeUndefined()
    expect(
      recordChecks(emptyAnswers('audit'), page({ nope: { state: 'keep', at: at(1) } }), doc()),
    ).toBeUndefined()
    expect(
      recordChecks(emptyAnswers('audit'), page({ logo: { state: 'done', at: at(1) } }), doc()),
    ).toBeUndefined()
  })

  test('the answers check and schema accept keep, drop and unset', () => {
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(answersSchema())
    for (const state of ['keep', 'drop', 'unset']) {
      const a = answers({ logo: state })
      expect(answersProblem(a)).toBeUndefined()
      expect(validate(a)).toBe(true)
    }
    expect(validate(answers({ logo: 'maybe' }))).toBe(false)
  })
})

describe('the document and the page', () => {
  test('a checklist item id may not equal a keepable id', () => {
    const blocks = [
      ...(doc().blocks as unknown[]),
      { id: 'todo', type: 'checklist', items: [{ id: 'ux-1.cart', text: 'x' }] },
    ]
    const errs = checkDoc(doc({ blocks })).join('\n')
    expect(errs).toContain('checklist item id "ux-1.cart" is also a keepable id')
    expect(checkDoc(doc({ blocks, keep: undefined })).join('\n')).not.toContain('keepable')
  })
  test('keep must be a boolean', () => {
    expect(checkDoc(doc())).toEqual([])
    expect(checkDoc(doc({ keep: 'yes' })).join()).toContain('keep')
  })
  test('the page lists the keepable ids only when the document opts in', () => {
    expect(compose(doc()).keep).toEqual(['logo', 'tour', 'ux-1', 'sb', 'ux-1.cart', 'ux-1.flow'])
    expect(compose(doc({ keep: undefined })).keep).toBeUndefined()
  })
})

describe('parley kept', () => {
  const run = (dir: string, ...args: string[]) => {
    let out = ''
    let err = ''
    const ctx = {
      cwd: dir,
      env: {},
      io: { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s) },
    } as unknown as CliContext
    const code = keptMain(args, ctx) as number
    return { code, out, err }
  }
  function setup(checks: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), 'parley-kept-'))
    mkdirSync(join(root, '.git'))
    mkdirSync(join(root, 'docs/parley/x'), { recursive: true })
    writeFileSync(join(root, 'docs/parley/audit.json'), JSON.stringify(doc()))
    writeFileSync(join(root, 'docs/parley/audit.answers.json'), JSON.stringify(answers(checks)))
    return root
  }

  test('prints the kept paths, one per line, sorted, with evidence and frames', () => {
    const root = setup({ 'ux-1': 'keep', tour: 'keep', 'ux-1.flow': 'drop' })
    const r = run(root, 'audit')
    expect(r.code).toBe(0)
    expect(r.out).toBe('docs/parley/x/cart.png\ndocs/parley/x/s1.png\ndocs/parley/x/s2.png\n')
    expect(r.err).toContain('git add docs/parley/x/cart.png')
  })

  test('paths are relative to the current directory, from a subfolder or outside the repo', () => {
    const root = realpathSync(setup({ logo: 'keep' }))
    const sub = join(root, 'docs/parley')
    const inside = run(sub, 'audit.json')
    expect(inside.out).toBe('x/logo.png\n')
    expect(inside.err).toContain('git add x/logo.png')
    const away = mkdtempSync(join(tmpdir(), 'parley-away-'))
    const out = run(away, join(sub, 'audit.json'))
    expect(out.out).toBe(`${relative(away, join(sub, 'x/logo.png'))}\n`)
    const j = JSON.parse(run(sub, 'audit.json', '--json').out)
    expect(j.files).toEqual(['x/logo.png'])
    expect(j.absolute).toEqual([join(sub, 'x/logo.png')])
  })

  test('a document outside any repo still lists relative paths', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-norepo-')))
    writeFileSync(join(dir, 'audit.json'), JSON.stringify(doc()))
    writeFileSync(join(dir, 'audit.answers.json'), JSON.stringify(answers({ logo: 'keep' })))
    expect(run(dir, 'audit.json').out).toBe('x/logo.png\n')
  })

  test('a document without keep: true lists nothing and says the choices are stale', () => {
    const root = setup({ logo: 'keep' })
    writeFileSync(join(root, 'docs/parley/audit.json'), JSON.stringify(doc({ keep: undefined })))
    const r = run(root, 'audit')
    expect(r.code).toBe(0)
    expect(r.out).toBe('')
    expect(r.err).toContain('no `keep: true`')
    const j = run(root, 'audit', '--json')
    expect(JSON.parse(j.out).files).toEqual([])
    expect(j.err).toContain('stale')
  })

  test('--dropped and --unset list the others; --json carries the set', () => {
    const root = setup({ logo: 'keep', tour: 'drop' })
    expect(run(root, 'audit', '--dropped').out).toBe('docs/parley/x/s1.png\ndocs/parley/x/s2.png\n')
    expect(run(root, 'audit', '--unset').out.split('\n')).toContain('docs/ref.png')
    const j = JSON.parse(run(root, 'audit', '--json').out)
    expect(j).toMatchObject({ command: 'kept', set: 'keep', files: ['docs/parley/x/logo.png'] })
    expect(run(root, 'audit', '--dropped', '--unset').code).toBe(2)
  })

  test('no answers file and a missing document', () => {
    const root = setup({})
    expect(run(root, 'audit').out).toBe('')
    expect(run(root, 'nope').code).toBe(1)
  })
})
