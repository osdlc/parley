/**
 * Every command, as a script of command lines run in a fresh space. Each step states its exit
 * code, which is checked against the parley under test. When PARLEY_CMD is not the reference, the
 * same script also runs under PARLEY_REF_CMD and the two must agree on every step's stdout, stderr
 * and exit code, and on every file left in the space, after `normalize`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { beforeAll, describe, expect, test } from 'vitest'

import { normalize, SAME_AS_REF, sameText, Space, type Ran } from './lib.ts'

interface Step {
  args: string[]
  code: number
  input?: string
  env?: Record<string, string>
}
interface Script {
  name: string
  examples?: string[]
  /** Files written into the space before the first step, relative to its root. */
  files?: Record<string, string>
  steps: Step[]
}

const ok = (...args: string[]): Step => ({ args, code: 0 })
const fails = (...args: string[]): Step => ({ args, code: 1 })
const usage = (...args: string[]): Step => ({ args, code: 2 })
const RELEASE = 'process/release-plan.json'
const REVIEW = 'sql/orders-design-review.json'
const OPS = JSON.stringify([
  { kind: 'doc.set', item: 'scope', path: 'title', value: 'What ships first' },
  { kind: 'doc.move', item: 'rollout', after: 'scope' },
])

const SCRIPTS: Script[] = [
  {
    name: 'top level: help, version, unknown command',
    steps: [ok('--help'), ok('--version'), ok('--json'), ok(), usage('nope'), usage('get')],
  },
  {
    name: 'help topics',
    steps: [
      ...['concepts', 'ids', 'loop', 'writing', 'answers', 'json', 'glossary'].map((t) =>
        ok('help', t),
      ),
      ok('help', 'loop', '--json'),
      fails('help', 'no-such-topic'),
    ],
  },
  {
    name: 'every command has --help',
    steps: [
      'blocks',
      'block',
      'schema',
      'new',
      'get',
      'set',
      'add',
      'remove',
      'move',
      'apply',
      'check',
      'render',
      'serve',
      'open',
      'status',
      'stop',
      'answers',
      'help',
    ].map((c) => ok(c, '--help')),
  },
  {
    name: 'find: blocks, block, schema',
    steps: [
      ok('blocks'),
      ok('blocks', '--json'),
      ok('blocks', 'search', 'diagram'),
      ok('blocks', 'search', 'tag:code', '--json'),
      ok('block', 'prose'),
      ok('block', 'question', '--json'),
      ok('block', 'question', '--field', 'questions'),
      fails('block', 'question', '--field', 'no-such-field'),
      ok('block', 'prose', '--schema'),
      ok('block', 'diff', '--example'),
      fails('block', 'no-such-type'),
      ok('schema'),
      ok('schema', '--json'),
      ok('schema', '--md'),
      ok('schema', 'question', '--md'),
    ],
  },
  {
    name: 'new, then read it back',
    steps: [
      ok('new', 'demo', 'docs'),
      ok('new', 'other', 'docs', '--title', 'Another one', '--json'),
      fails('new', 'demo', 'docs'),
      usage('new', 'Bad_Id', 'docs'),
      ok('get', 'docs/demo.json'),
      ok('get', 'docs/other.json', '--json'),
      ok('check', 'docs/demo.json', 'docs/other.json'),
    ],
  },
  {
    name: 'get: outline, items, fields, depth, around, threads',
    examples: [RELEASE],
    steps: [
      ok('get', 'docs/release-plan.json'),
      ok('get', 'docs/release-plan.json', '--json'),
      ok('get', 'docs/release-plan.json', 'decide'),
      ok('get', 'docs/release-plan.json', 'db-ops', '--depth', '2'),
      ok('get', 'docs/release-plan.json', 'db-ops', '--around', '1', '--json'),
      ok('get', 'docs/release-plan.json', 'scope', '--field', 'title'),
      ok('get', 'docs/release-plan.json', 'scope.title'),
      ok('get', 'docs/release-plan.json', 'decide', '--threads', '--json'),
      fails('get', 'docs/release-plan.json', 'nope'),
      fails('get', 'docs/missing.json'),
    ],
  },
  {
    name: 'set, add, move, remove, apply',
    examples: [RELEASE],
    files: { 'ops.json': OPS, 'bad-ops.json': '[{"kind":"doc.zap"}]' },
    steps: [
      ok('set', 'docs/release-plan.json', 'scope', 'title=New title'),
      ok('set', 'docs/release-plan.json', 'scope', 'title=Again', '--json'),
      fails('set', 'docs/release-plan.json', 'nope', 'title=x'),
      fails('set', 'docs/release-plan.json', 'scope', 'no_such_field=x'),
      ok(
        'add',
        'docs/release-plan.json',
        'type=prose',
        'id=extra',
        'text=hi',
        '--in',
        'release-plan',
        '--after',
        'scope',
      ),
      usage('add', 'docs/release-plan.json', 'type=prose', 'id=extra2', 'text=hi'),
      fails(
        'add',
        'docs/release-plan.json',
        'type=prose',
        'id=extra',
        'text=dup',
        '--in',
        'release-plan',
      ),
      ok('move', 'docs/release-plan.json', 'extra', '--after', 'rollout'),
      ok('move', 'docs/release-plan.json', 'extra', '--before', 'scope', '--json'),
      fails('move', 'docs/release-plan.json', 'nope', '--after', 'scope'),
      ok('remove', 'docs/release-plan.json', 'extra'),
      fails('remove', 'docs/release-plan.json', 'extra'),
      ok('apply', 'docs/release-plan.json', 'ops.json'),
      ok('apply', 'docs/release-plan.json', 'ops.json', '--json'),
      fails('apply', 'docs/release-plan.json', 'bad-ops.json'),
      ok('check', 'docs/release-plan.json'),
    ],
  },
  {
    name: 'apply and add read stdin',
    examples: [RELEASE],
    steps: [
      { args: ['apply', 'docs/release-plan.json', '-'], code: 0, input: OPS },
      {
        args: ['add', 'docs/release-plan.json', '--in', 'release-plan', '--from', '-', '--json'],
        code: 0,
        input: JSON.stringify({ id: 'piped', type: 'prose', text: 'from stdin' }),
      },
    ],
  },
  {
    name: 'check: good, broken and several documents',
    examples: [RELEASE, REVIEW],
    files: {
      'broken/no-title.json': JSON.stringify({ id: 'no-title', blocks: [] }),
      'broken/dup.json': JSON.stringify({
        id: 'dup',
        title: 'Dup',
        blocks: [
          { id: 'q', type: 'question', title: 'Q', questions: [{ id: 'a', text: 'A?' }] },
          { id: 'r', type: 'question', title: 'R', questions: [{ id: 'a', text: 'B?' }] },
        ],
      }),
      'broken/unknown.json': JSON.stringify({
        id: 'unknown',
        title: 'U',
        blocks: [{ id: 'x', type: 'zap' }],
      }),
      'broken/not-json.json': '{ "id": ',
    },
    steps: [
      ok('check', 'docs/release-plan.json', 'docs/orders-design-review.json'),
      ok('check', 'docs/release-plan.json', '--json'),
      fails('check', 'broken/no-title.json'),
      fails('check', 'broken/dup.json', '--json'),
      fails('check', 'broken/unknown.json'),
      fails('check', 'broken/not-json.json'),
      fails('check', 'docs/release-plan.json', 'broken/dup.json'),
      usage('check'),
    ],
  },
  {
    name: 'render: html, markdown, files and links',
    examples: [RELEASE],
    steps: [
      ok('render', 'docs/release-plan.json'),
      ok('render', 'docs/release-plan.json', '--format', 'md'),
      ok('render', 'docs/release-plan.json', '-o', 'page.html'),
      ok('render', 'docs/release-plan.json', '-o', 'page.md'),
      ok('render', 'docs/release-plan.json', '--link', 'index.html=Index', '-o', 'linked.html'),
      ok('render', 'docs/release-plan.json', '-o', 'json.html', '--json'),
      ok('render', 'docs/release-plan.json', '--json'),
      fails('render', 'docs/release-plan.json', '-o', 'no-such-dir/page.html'),
      usage('render', 'docs/release-plan.json', '--format', 'pdf'),
      fails('render', 'docs/missing.json'),
    ],
  },
  {
    name: 'answers without a server: digest, reply, round, read marks',
    examples: [REVIEW],
    files: {
      'docs/orders-design-review.answers.json': JSON.stringify({
        doc: 'orders-design-review',
        updated: '2026-10-01T10:05:00.000Z',
        verdict: 'changes-requested',
        finished: '2026-10-01T10:05:00.000Z',
        comments: [
          {
            id: 'c1',
            node: 'orders-design-review',
            text: 'Why a new table?',
            at: '2026-10-01T10:00:00.000Z',
            sent: '2026-10-01T10:00:00.000Z',
            replies: [],
          },
        ],
        choices: {},
      }),
    },
    steps: [
      ok('answers', 'orders-design-review', 'docs'),
      ok('answers', 'orders-design-review', 'docs', '--json'),
      ok(
        'answers',
        'orders-design-review',
        'docs',
        '--reply',
        'c1',
        '--text',
        'Shipments need history.',
        '--action',
        'answered',
        '--model',
        'test-model',
        '--harness',
        'none',
        '--id',
        'r1',
      ),
      ok(
        'answers',
        'orders-design-review',
        'docs',
        '--reply',
        'c1',
        '--text',
        'Shipments need history.',
        '--action',
        'answered',
        '--model',
        'test-model',
        '--harness',
        'none',
        '--id',
        'r1',
      ),
      ok('answers', 'orders-design-review', 'docs', '--ack', 'c1'),
      ok('answers', 'orders-design-review', 'docs', '--unack', 'c1'),
      ok('answers', 'orders-design-review', 'docs', '--mark-read'),
      ok('answers', 'orders-design-review', 'docs', '--new-round', '--json'),
      fails(
        'answers',
        'orders-design-review',
        'docs',
        '--reply',
        'nope',
        '--text',
        'x',
        '--harness',
        'none',
      ),
      fails('answers', 'no-such-doc', 'docs'),
      { args: ['answers', 'orders-design-review', 'docs', '--wait', '--timeout', '1'], code: 10 },
    ],
  },
  {
    name: 'status and stop with no server',
    steps: [
      ok('status'),
      ok('status', '--json'),
      ok('status', '--machine', '--json'),
      fails('open', 'docs/none.json'),
    ],
  },
]

/** Runs a script in a fresh space; returns each step's result and the files left. */
async function play(
  s: Script,
  ref: boolean,
): Promise<{ ran: Ran[]; files: Record<string, string>; root: string }> {
  const space = new Space()
  try {
    if (s.examples) space.examples(...s.examples)
    for (const [rel, text] of Object.entries(s.files ?? {})) space.write(rel, text)
    const ran: Ran[] = []
    for (const step of s.steps)
      ran.push(await space.run(step.args, { ref, input: step.input, env: step.env }))
    return { ran, files: snapshot(space.root, space.state), root: space.root }
  } finally {
    space.remove()
  }
}

/** Every file under `root` but the state folder, as text. */
function snapshot(root: string, state: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rel of readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
    const p = join(root, rel)
    if (p.startsWith(state) || statSync(p).isDirectory()) continue
    out[relative(root, p)] = readFileSync(p, 'utf8')
  }
  return out
}

type Played = Awaited<ReturnType<typeof play>>

describe.each(SCRIPTS)('$name', (s) => {
  let mine: Played
  let theirs: Played | undefined
  beforeAll(async () => {
    ;[mine, theirs] = await Promise.all([play(s, false), SAME_AS_REF ? undefined : play(s, true)])
  }, 120_000)

  // One test per step, so a parley that lacks one command still passes the steps it has.
  test.each(s.steps.map((step, i) => ({ step, i, cmd: step.args.join(' ') })))(
    'parley $cmd',
    ({ step, i }) => {
      const a = mine.ran[i]!
      expect(a.code, a.stderr).toBe(step.code)
      if (!theirs) return
      const b = theirs.ran[i]!
      sameText('stdout', normalize(a.stdout, mine.root), normalize(b.stdout, theirs.root))
      sameText('stderr', normalize(a.stderr, mine.root), normalize(b.stderr, theirs.root))
    },
  )

  test.skipIf(SAME_AS_REF)('the files left match the reference', () => {
    const files = (x: Played) =>
      Object.fromEntries(Object.entries(x.files).map(([k, v]) => [k, normalize(v, x.root)]))
    expect(files(mine)).toEqual(files(theirs!))
  })
})
