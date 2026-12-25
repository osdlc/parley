/**
 * No markup leaks from content. Every block type, every enum field and the index page are
 * rendered with hostile strings, then the output is parsed: no element, attribute or URL may come
 * from a document or an answers file. A document that fails `check` still renders under `serve`,
 * so the enum fields are tried with values `check` rejects too, and so are the fields that should
 * be numbers.
 */
import { Parser } from 'htmlparser2'
import { describe, expect, test } from 'vitest'

import { checkDoc, compose, type ParleyDoc, renderDoc } from '../src/lib/compose.ts'
import { INDEX_SCRIPT, indexPage, type IndexEntry } from '../src/lib/index-page.ts'

/** A hostile string, tagged so each field's payload is told apart. */
const H = (tag: string) =>
  `${tag}"'><pwn-${tag} onpwn=1><script>pwn()</script><svg onload=pwn()><img src=x onerror=pwn()></textarea>javascript:pwn()  ‮😀ü`

/** Every block type, every printed field holding a hostile string; it renders. */
function hostileDoc(): ParleyDoc {
  const q = (id: string) => ({
    id: H(id),
    prompt: H(`${id}-prompt`),
    kind: 'single' as const,
    group: H(`${id}-group`),
    options: [
      {
        id: H(`${id}-o1`),
        title: H(`${id}-o1-label`),
        detail: H(`${id}-o1-detail`),
        stories: [{ id: 'a--b', title: H(`${id}-story`), globals: H(`${id}-globals`) }],
        shots: [{ path: `x/${H(`${id}-shot`)}.png`, caption: H(`${id}-cap`) }],
      },
      { id: H(`${id}-o2`), title: H(`${id}-o2-label`) },
    ],
    recommended: H(`${id}-o1`),
  })
  const flowText = `select ${H('anchor')} from t`
  return {
    id: 'hostile',
    title: H('title'),
    summary: H('summary'),
    created: '2026-10-17',
    storybook: 'http://localhost:6006',
    storybookStart: H('sbstart'),
    repo: { remote: 'https://github.com/o/r', commit: 'abcdef1' },
    questions: [{ ...q('dq'), about: H('prose'), status: 'closed', resolution: H('resolution') }],
    blocks: [
      {
        type: 'prose',
        id: H('prose'),
        title: H('prose-title'),
        text: `${H('text')} [${H('label')}](${H('href')}) [x](javascript:pwn()) [[${H('wiki')}]]`,
        source: {
          // `check` refuses control and text-direction characters in a path, so the source drops them.
          uri: `src/${H('uri').replace(/[\p{Cc}\u200b-\u200f\u2028\u2029\u202e\ufeff]/gu, '')}.ts`,
          range: { start: { line: 1, character: 0 }, end: { line: 2, character: 1 } },
        },
      },
      {
        type: 'figure',
        id: H('figure'),
        src: `x/${H('src')}#?%.png`,
        alt: H('alt'),
        caption: H('caption'),
        detail: H('fig-detail'),
        href: 'https://example.com/?q="><pwn-href>',
      },
      {
        type: 'story',
        id: H('story'),
        caption: H('story-caption'),
        detail: H('story-detail'),
        stories: ['c--d', { id: 'e--f', storybook: 'https://sb.example.com/"><pwn-sb>' }],
        shots: [`docs/${H('shotpath')}.webm`],
      },
      { type: 'question', id: H('qblock'), title: H('qblock-title'), questions: [q('bq')] },
      {
        type: 'annotated-text',
        id: H('at'),
        language: 'sql',
        text: flowText,
        steps: [
          {
            id: H('at-s1'),
            title: H('at-s1-title'),
            summary: H('at-s1-summary'),
            detail: H('at-s1-detail'),
            anchor: { type: 'TextQuoteSelector', exact: H('anchor') },
            touches: [H('touch'), { table: H('tt'), column: H('tc') }],
            cost: { rows: 12345, detail: H('cost-note') },
            warnings: [H('at-warn')],
          },
        ],
      },
      {
        type: 'schema',
        id: H('schema'),
        tables: [
          {
            id: H('t1'),
            name: H('t1-name'),
            schema: H('t1-schema'),
            purpose: H('t1-purpose'),
            rows: 10,
            primaryKey: [H('c1')],
            notes: [H('t1-note')],
            columns: [
              {
                name: H('c1'),
                type: H('c1-type'),
                default: H('c1-default'),
                purpose: H('c1-purpose'),
                pk: true,
              },
              {
                name: H('c2'),
                type: 'int',
                default: 0 as unknown as string,
                references: { table: H('t1-name'), column: H('c1') },
              },
            ],
            indexes: [
              { name: H('ix'), columns: [H('c1')], where: H('ix-where'), purpose: H('ix-purpose') },
            ],
          },
        ],
        relations: [
          {
            id: H('rel'),
            from: { table: H('t1-name'), column: H('c2') },
            to: { table: H('t1-name'), column: H('c1') },
            cardinality: '1-n',
            detail: H('rel-note'),
          },
        ],
        groups: [{ id: H('grp'), title: H('grp-title'), tables: [H('t1-name')] }],
      },
      {
        type: 'operations',
        id: H('ops'),
        language: 'sql',
        operations: [
          {
            id: H('op1'),
            kind: H('op-kind'),
            target: H('op-target'),
            title: H('op-title'),
            code: H('op-code'),
            before: H('op-before'),
            after: H('op-after'),
            detail: H('op-detail'),
            risk: 'high',
            locks: H('op-locks'),
            reversible: false,
            rollback: H('op-rollback'),
            warnings: [H('op-warn')],
          },
        ],
        phases: [{ id: H('ph'), title: H('ph-title'), detail: H('ph-detail'), ops: [H('op1')] }],
      },
      {
        type: 'matrix',
        id: H('mx'),
        rowsTitle: H('rowlabel'),
        columnsTitle: H('collabel'),
        rows: [{ id: H('mr'), title: H('mr-label'), detail: H('mr-detail') }],
        columns: [{ id: H('mc'), title: H('mc-label'), detail: H('mc-detail') }],
        cells: [
          {
            row: H('mr'),
            column: H('mc'),
            state: 'warn',
            reason: H('cell-note'),
            hint: H('cell-hint'),
          },
        ],
      },
      {
        type: 'trace',
        id: H('tr'),
        input: H('tr-input'),
        steps: [
          {
            id: H('tr1'),
            title: H('tr1-label'),
            outcome: H('tr1-outcome'),
            reason: H('tr1-reason'),
            detail: H('tr1-detail'),
          },
        ],
      },
      {
        type: 'precedence',
        id: H('pr'),
        rungs: [
          { id: H('r1'), title: H('r1-label'), detail: H('r1-detail') },
          { id: H('r2'), title: H('r2-label') },
        ],
        examples: [{ id: H('ex'), title: H('ex-label'), matches: H('r2'), reason: H('ex-note') }],
      },
      {
        type: 'plan',
        id: H('plan'),
        phases: [
          {
            id: H('pp'),
            title: H('pp-label'),
            detail: H('pp-detail'),
            gate: H('pp-gate'),
            milestone: H('pp-ms'),
            status: 'doing',
            workstreams: [
              {
                id: H('ws'),
                title: H('ws-label'),
                detail: H('ws-detail'),
                tasks: [
                  {
                    id: H('tk'),
                    title: H('tk-label'),
                    status: 'done',
                    milestone: H('tk-ms'),
                    gate: H('tk-gate'),
                    detail: H('tk-detail'),
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'code-flow',
        id: H('cf'),
        entry: H('cf-entry'),
        language: 'ts',
        steps: [
          {
            id: H('cf1'),
            title: H('cf1-title'),
            symbol: H('cf1-sym'),
            kind: 'branch',
            summary: H('cf1-sum'),
            detail: H('cf1-detail'),
            code: H('cf1-code'),
            source: { uri: 'a.ts' },
            next: [{ to: H('cf2'), when: H('cf-when') }],
            warnings: [H('cf-warn')],
          },
          {
            id: H('cf2'),
            title: H('cf2-title'),
            symbol: H('cf2-sym'),
            summary: H('cf2-sum'),
            kind: 'return',
          },
        ],
      },
      {
        type: 'workflow',
        id: H('wf'),
        trigger: H('wf-trigger'),
        lanes: [{ id: H('ln'), title: H('ln-label'), detail: H('ln-detail') }],
        steps: [
          {
            id: H('wf1'),
            title: H('wf1-title'),
            lane: H('ln'),
            kind: 'decision',
            summary: H('wf1-sum'),
            duration: H('wf1-dur'),
            artifacts: [H('wf1-art')],
            next: [{ to: H('wf2'), when: H('wf-when') }, { to: H('wf2') }],
            warnings: [H('wf-warn')],
          },
          {
            id: H('wf2'),
            title: H('wf2-title'),
            lane: H('ln'),
            kind: 'end',
            summary: H('wf2-sum'),
          },
        ],
      },
      {
        type: 'diff',
        id: H('df'),
        base: H('base'),
        head: H('head'),
        diff: `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@ ${H('hunk')}\n-${H('del')}\n+${H('add')}\n`,
        findings: [
          {
            id: H('fd'),
            title: H('fd-title'),
            file: 'a.ts',
            line: 1,
            severity: H('sev'),
            category: H('cat'),
            summary: H('fd-sum'),
            detail: H('fd-detail'),
            suggestion: H('fd-sugg'),
            warnings: [H('fd-warn')],
          },
        ],
      },
      ...(['tiles', 'table'] as const).map((layout) => ({
        type: 'metrics',
        id: H(`mt-${layout}`),
        layout,
        columns: [
          { id: H('mtc1'), title: H('mtc1-label') },
          { id: H('mtc2'), title: H('mtc2-label') },
        ],
        measures: [
          {
            id: H(`mtm-${layout}`),
            title: H('mtm-label'),
            unit: H('mtm-unit'),
            better: 'lower',
            values: { [H('mtc1')]: 10, [H('mtc2')]: 20 },
            threshold: { bad: 5 },
            trend: [1, 2, 3],
            detail: H('mtm-detail'),
          },
        ],
      })),
      {
        type: 'tradeoffs',
        id: H('to'),
        question: H('dq'),
        criteria: [{ id: H('toc'), title: H('toc-label'), weight: 2, detail: H('toc-detail') }],
        scores: [
          { criterion: H('toc'), option: H('dq-o1'), score: 5, reason: H('to-note') },
          { criterion: H('toc'), option: H('dq-o2'), score: 1 },
        ],
      },
    ],
  } as unknown as ParleyDoc
}

/** Fields with a fixed set of values, given values `check` rejects; `serve` renders them anyway. */
function enumDoc(): ParleyDoc {
  const bad = H('enum')
  return {
    id: 'enums',
    title: 't',
    created: '2026-10-17',
    storybook: 'javascript:pwn()//',
    blocks: [
      { type: 'figure', id: 'f', src: 'a.png', alt: 'a', caption: 'c', href: 'javascript:pwn()' },
      { type: 'figure', id: 'f2', src: 'a.png', alt: 'a', href: ' javascript:pwn()' },
      {
        type: 'story',
        id: 'st',
        stories: [
          'a--b',
          { id: 'c--d', storybook: 'data:text/html,<pwn-data>' },
          { id: 'g--h', storybook: 'https://sb.example.com', width: bad, height: bad },
        ],
        shots: ['x/a.png'],
      },
      {
        type: 'schema',
        id: 's',
        tables: [
          {
            id: 't',
            name: 't',
            purpose: 'p',
            rows: bad,
            columns: [
              { name: 'a', type: 'int' },
              { name: 'b', type: 'int' },
            ],
          },
        ],
        relations: [
          {
            id: 'r',
            from: { table: 't', column: 'b' },
            to: { table: 't', column: 'a' },
            cardinality: bad,
          },
        ],
      },
      {
        type: 'annotated-text',
        id: 'at',
        text: 'select 1',
        steps: [
          {
            id: 'as',
            title: 't',
            summary: 's',
            detail: 'd',
            anchor: { type: 'TextQuoteSelector', exact: 'select' },
            cost: { rows: bad },
          },
        ],
      },
      {
        type: 'operations',
        id: 'o',
        operations: [{ id: 'o1', kind: 'k', title: 't', detail: 'd', risk: bad, reversible: true }],
      },
      {
        type: 'matrix',
        id: 'm',
        default: bad,
        rows: [{ id: 'mr', title: 'r' }],
        columns: [
          { id: 'mc', title: 'c' },
          { id: 'mc2', title: 'c2' },
        ],
        cells: [{ row: 'mr', column: 'mc', state: bad, reason: 'n' }],
      },
      {
        type: 'trace',
        id: 'tr',
        outcomes: { o: bad },
        steps: [{ id: 'ts', title: 'l', outcome: 'o', reason: 'r' }],
      },
      {
        type: 'plan',
        id: 'p',
        phases: [
          {
            id: 'pp',
            title: 'l',
            status: bad,
            workstreams: [{ id: 'w', title: 'l', tasks: [{ id: 'tk', title: 'l', status: bad }] }],
          },
        ],
      },
      {
        type: 'code-flow',
        id: 'cf',
        steps: [
          { id: 'c1', title: 't', summary: 's', symbol: 'x', kind: bad },
          { id: 'c2', title: 't', summary: 's', symbol: 'y' },
        ],
      },
      {
        type: 'workflow',
        id: 'wf',
        lanes: [{ id: 'l', title: 'l' }],
        steps: [
          { id: 'w1', title: 't', lane: 'l', summary: 's', kind: bad },
          { id: 'w2', title: 't', lane: 'l', summary: 's' },
        ],
      },
      {
        type: 'diff',
        id: 'd',
        diff: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n',
        severities: { s: bad },
        findings: [{ id: 'fd', file: 'a.ts', line: 1, title: 't', summary: 's', severity: 's' }],
      },
      {
        type: 'metrics',
        id: 'mt',
        layout: bad,
        columns: [{ id: 'a', title: 'a' }],
        measures: [{ id: 'mm', title: 'm', better: bad, values: { a: 1 } }],
      },
      {
        type: 'tradeoffs',
        id: 'to',
        question: 'q-none',
        scale: { min: 1, max: 5, better: bad },
        criteria: [{ id: 'tc', title: 'c' }],
        scores: [{ criterion: 'tc', option: 'o', score: 1 }],
      },
    ],
  } as unknown as ParleyDoc
}

const URL_ATTRS = new Set([
  'href',
  'src',
  'data-src',
  'action',
  'formaction',
  'poster',
  'xlink:href',
  'data-story-base',
])

const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

/**
 * What the parser finds: every element and attribute that content smuggled in. Attribute values
 * come raw, as written, so `decode` sees what a browser would.
 */
async function leaks(html: string): Promise<string[]> {
  const found: string[] = []
  let scripts = 0
  let tag = ''
  const parser = new Parser(
    {
      onopentagname(name) {
        tag = name.toLowerCase()
        if (tag.includes('pwn')) found.push(`element <${tag}>`)
        if (tag === 'script') scripts += 1
      },
      onattribute(name, raw) {
        if (/^on/i.test(name)) found.push(`attribute ${name} on <${tag}>`)
        const value = decode(raw).replace(/^[\s\p{Cc}]+/u, '')
        // Content may sit in data attributes, but a class name only ever comes from a fixed list.
        if (name === 'class' && /pwn|[<>"']/.test(value))
          found.push(`class="${value.slice(0, 40)}" on <${tag}>`)
        if (
          URL_ATTRS.has(name) &&
          /^[a-z][a-z0-9+.-]*:/i.test(value) &&
          !/^(https?|mailto):/i.test(value)
        )
          found.push(`${name}="${value.slice(0, 40)}" on <${tag}>`)
      },
    },
    { decodeEntities: false },
  )
  parser.end(html)
  return scripts ? [...found, `scripts:${scripts}`] : found
}

describe('no markup leaks from content', () => {
  test('a document with every block type and hostile text adds no element, handler or URL', async () => {
    const doc = hostileDoc()
    // The diff's hostile `base` and `head` are not refs, so check refuses them; render still runs.
    expect(checkDoc(doc).filter((e) => !/`(base|head)` must be a commit sha/.test(e))).toEqual([])
    const html = renderDoc(doc)
    // The page's own scripts (its client and its data) are the only ones; a plain page has as many.
    const plain = await leaks(
      renderDoc({
        id: 'plain',
        title: 't',
        created: '2026-10-17',
        blocks: [{ type: 'prose', id: 'p', text: 'x' }],
      } as ParleyDoc),
    )
    expect(await leaks(html)).toEqual(plain)
    // Spot checks that the fields did print, escaped.
    for (const tag of [
      'figure',
      'op-kind',
      'sev',
      'cf1-sym',
      'ln-label',
      'c1-default',
      'tr1-outcome',
      'mtm-unit',
      'mtc1-label',
      'toc-label',
      'to-note',
    ])
      expect(html).toContain(`${tag}&quot;&#39;&gt;&lt;pwn-${tag}`)
    expect(html).toContain('x/src%22&#39;%3E%3Cpwn-src')
    expect(html).toContain('%23%3F%25.png')
  })

  test('enum and URL fields that fail check render as plain text, never as markup', async () => {
    const doc = enumDoc()
    const errors = checkDoc(doc).join('\n')
    for (const want of [
      '`storybook` must be an http(s) URL',
      'blocks[0] (figure f): `href` must be an http(s) URL',
      'blocks[1] (figure f2): `href` must be an http(s) URL',
      // A block whose fields have the wrong type reports those first; its own checks wait.
      'blocks[2] (story st).stories[2] (id g--h): `width` must be a number',
      '(schema s).tables[0] (id t): `rows` must be a number',
      '.steps[0] (id as).cost: `rows` must be a number',
      '`risk` must be low, medium or high',
      '`state` must be valid, warn, error or skip',
      'must be ok, warn, bad or skip',
      '`status` must be todo, doing, done or blocked',
      '`kind` must be one of',
      '`layout` must be auto, tiles or table',
      '`better` must be lower, higher or none',
      '`scale.better` must be higher or lower',
    ])
      expect(errors).toContain(want)
    const html = renderDoc(doc)
    const plain = await leaks(
      renderDoc({
        id: 'plain',
        title: 't',
        created: '2026-10-17',
        blocks: [{ type: 'prose', id: 'p', text: 'x' }],
      } as ParleyDoc),
    )
    expect(await leaks(html)).toEqual(plain)
    expect(html).not.toContain('Open the live version')
    expect(html).toContain('No Storybook URL for')
    expect(html).toContain('data-w="1440" data-h="480"')
  })

  test('a non-http(s) serve --storybook reaches no frame', async () => {
    const doc = {
      id: 'sb',
      title: 't',
      created: '2026-10-17',
      storybook: 'http://localhost:6006',
      blocks: [{ type: 'story', id: 'st', stories: ['a--b'] }],
    } as ParleyDoc
    const html = renderDoc(doc, undefined, { storybook: 'javascript:pwn()//' })
    expect(await leaks(html)).toEqual(await leaks(renderDoc(doc)))
    expect(html).not.toContain('javascript:pwn()')
  })

  test('fields that should be numbers print nothing from a hostile string', async () => {
    const bad = H('num')
    const doc = {
      id: 'nums',
      title: 't',
      created: '2026-10-17',
      revision: bad,
      storybook: 'http://localhost:6006',
      repo: { remote: 'https://github.com/o/r', commit: 'abcdef1' },
      blocks: [
        {
          type: 'prose',
          id: 'p',
          text: 'x',
          source: {
            uri: 'a.ts',
            range: { start: { line: bad, character: bad }, end: { line: bad, character: 0 } },
          },
        },
        { type: 'story', id: 'st', stories: [{ id: 'a--b', width: bad, height: bad }] },
        {
          type: 'code-flow',
          id: 'cf',
          steps: [
            { id: 'c1', title: 't', summary: 's', symbol: 'x', depth: bad },
            { id: 'c2', title: 't', summary: 's', symbol: 'y', depth: bad },
          ],
        },
        {
          type: 'schema',
          id: 's',
          tables: [
            {
              id: 't',
              name: 't',
              purpose: 'p',
              rows: bad,
              columns: [{ name: 'a', type: 'int', default: bad }],
            },
          ],
        },
        ...(['tiles', 'table'] as const).map((layout) => ({
          type: 'metrics',
          id: `mt-${layout}`,
          layout,
          columns: [
            { id: 'a', title: 'a' },
            { id: 'b', title: 'b' },
          ],
          measures: [
            {
              id: `mm-${layout}`,
              title: 'm',
              better: 'lower',
              values: { a: bad, b: 2 },
              threshold: { warn: bad, bad },
              trend: [bad, 1, bad],
            },
          ],
        })),
        {
          type: 'tradeoffs',
          id: 'to',
          question: 'q',
          scale: { min: bad, max: bad },
          criteria: [{ id: 'tc', title: 'c', weight: bad }],
          scores: [{ criterion: 'tc', option: 'o', score: bad }],
        },
      ],
    } as unknown as ParleyDoc
    // The block and compose output only: the shell, which prints `revision`, is checked elsewhere.
    const page = compose(doc)
    const html = [page.left, ...page.nav.map((s) => s.html)].join('')
    expect(await leaks(html)).toEqual([])
    expect(html).not.toContain(':1' + bad)
  })

  test('check reserves the option id the page uses for asking back', () => {
    const doc = {
      id: 'ask',
      title: 't',
      created: '2026-10-17',
      blocks: [{ type: 'prose', id: 'p', text: 'x' }],
      questions: [
        {
          id: 'q',
          prompt: 'p',
          kind: 'single',
          options: [
            { id: '__ask', title: 'a' },
            { id: 'b', title: 'b' },
          ],
        },
      ],
    } as ParleyDoc
    expect(checkDoc(doc)).toContain(
      'questions[0] (id q).options[0] (id __ask): id "__ask" is reserved',
    )
  })

  test('an option label that is not a string is a check problem, not a crash', () => {
    // `String()` of this object throws; the tradeoffs block must not call it.
    const label = { toString: 1, valueOf: 1 }
    const doc = {
      id: 'lbl',
      title: 't',
      created: '2026-10-17',
      questions: [
        {
          id: 'q',
          prompt: 'p',
          kind: 'single',
          options: [
            { id: 'a', label },
            { id: 'b', title: 'B' },
          ],
        },
      ],
      blocks: [
        {
          type: 'tradeoffs',
          id: 'to',
          question: 'q',
          criteria: [{ id: 'tc', title: 'c' }],
          scores: [
            { criterion: 'tc', option: 'a', score: 3 },
            { criterion: 'tc', option: 'b', score: 4 },
          ],
        },
      ],
    } as unknown as ParleyDoc
    const errors = checkDoc(doc)
    expect(errors.some((e) => e.startsWith('questions[0] (id q).options[0] (id a)'))).toBe(true)
    // The column falls back to the option id.
    expect(compose(doc).left).toContain(
      'data-node="to.a"><button type="button" class="node-btn">a</button>',
    )
  })

  test('the index page prints every answers-file and document field as text', async () => {
    const entry = (tag: string, on: IndexEntry['on']): IndexEntry => ({
      id: H(`${tag}-id`),
      title: H(`${tag}-title`),
      summary: H(`${tag}-summary`),
      on,
      detail: H(`${tag}-detail`),
      unread: 2,
      updated: H(`${tag}-updated`),
      created: H(`${tag}-created`),
    })
    const html = indexPage(H('dir'), [
      entry('a', 'reviewer'),
      entry('b', 'agent'),
      entry('c', 'finished'),
      entry('d', 'unreadable'),
    ])
    // The one script is the fixed theme script.
    expect(await leaks(html)).toEqual(['scripts:1'])
    expect(html).toContain(`<script>${INDEX_SCRIPT}</script>`)
    expect(html).toContain('href="/d/a-id%22&#39;%3E%3Cpwn-a-id')
  })
})
