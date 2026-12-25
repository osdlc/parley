/**
 * What the board features add to a review: Storybook embeds and screenshots on questions, options
 * and story blocks; questions across revisions (hash, closed, changed, out of date, history, read
 * marks); text answers in the digest and question groups. The server's PUT is exercised in-process.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { spawnRunner } from '@osdlc/command-seam'

import { allQuestions, digest } from '../src/lib/answers.ts'
import { checkDoc, type ParleyDoc, renderDoc, warnDoc } from '../src/lib/compose.ts'
import type { Answers, Question } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import {
  COALESCE_MS,
  isAnswered,
  isOutOfDate,
  questionHash,
  questionState,
  recordAnswers,
} from '../src/lib/lifecycle.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { checkMedia, missingShots, storyBase, storyUrls } from '../src/lib/media.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { NODE_TS } from './node-ts.ts'

const Q: Question = {
  id: 'layout',
  kind: 'single',
  prompt: 'Which layout?',
  group: 'Layout',
  options: [
    { id: 'tabs', title: 'Tabs', stories: ['explore-file-view--tabs'] },
    { id: 'split', title: 'Split', stories: [{ id: 'explore-file-view--split', height: 600 }] },
  ],
}
const doc = (over: Partial<ParleyDoc> = {}): ParleyDoc => ({
  id: 'demo',
  title: 'Demo',
  created: '2026-10-10',
  storybook: 'http://localhost:6006',
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    { type: 'question', id: 'asks', questions: [Q] },
  ],
  ...over,
})

describe('media', () => {
  test('a story embeds from its own base, then the document', () => {
    expect(storyBase({ id: 'a--b' }, { storybook: 'http://x/' })).toBe('http://x')
    expect(storyBase({ id: 'a--b', storybook: 'http://s' }, { storybook: 'http://x' })).toBe(
      'http://s',
    )
    expect(storyBase({ id: 'a--b' }, {})).toBeUndefined()
  })
  test('the frame hides the story caption; Frame and Storybook links keep globals', () => {
    const u = storyUrls({ id: 'a--b', globals: 'theme:dark' }, 'http://x')
    expect(u.frame).toContain('caption=hide')
    expect(u.full).not.toContain('caption')
    expect(u.open).toBe('http://x/?path=/story/a--b&globals=theme%3Adark')
  })
  test('checks story ids, sizes, bases and shot paths', () => {
    const errors = checkMedia(
      {
        stories: ['Bad Id', { id: 'a--b', width: -1 }, { id: 'a--b', storybook: 'ftp://x' }],
        shots: ['../up.png', '/abs.png', 'docs/ok.png'],
      },
      'q',
    )
    expect(errors).toHaveLength(5)
  })
  test('a missing screenshot is reported by check', () => {
    const base = mkdtempSync(join(tmpdir(), 'parley-shots-'))
    writeFileSync(join(base, 'there.png'), '')
    const errs = missingShots(
      [{ where: 'q', m: { shots: ['there.png', 'gone.png', 'x/beside.png'] } }],
      base,
      base,
    )
    expect(errs).toEqual([
      'q.shots[1]: gone.png does not exist',
      'q.shots[2]: x/beside.png does not exist',
    ])
    rmSync(base, { recursive: true, force: true })
  })
  test('options with media render side by side as cards, each frame lazy', () => {
    const html = renderDoc(doc())
    expect(html).toContain('class="opts-side"')
    expect(html.match(/class="opt-card"/g)).toHaveLength(2)
    expect(html).toContain('data-src="http://localhost:6006/iframe.html?id=explore-file-view--tabs')
    expect(html).toContain('data-h="600"')
    expect(html).not.toMatch(/<iframe src=/)
  })
  test('serve --storybook replaces the document base', () => {
    const html = renderDoc(doc(), undefined, { storybook: 'http://localhost:9000' })
    expect(html).toContain('data-story-base="http://localhost:9000"')
  })
  test('a story without any base says so instead of embedding', () => {
    const { storybook: _drop, ...bare } = doc()
    expect(renderDoc(bare)).toContain('No Storybook URL')
  })
  test('a story block checks and renders, and needs some media', () => {
    const d = doc({
      blocks: [
        {
          type: 'story',
          id: 's',
          caption: 'Today',
          stories: ['explore-file-view--tabs'],
          shots: [{ path: 'x/shot.png', caption: 'Before' }],
        },
      ],
    })
    expect(checkDoc(d)).toEqual([])
    const html = renderDoc(d)
    expect(html).toContain('class="story-block"')
    expect(html).toContain('<img src="x/shot.png"')
    expect(renderMarkdown(d)).toContain('![Before](x/shot.png)')
    expect(checkDoc(doc({ blocks: [{ type: 'story', id: 's' }] }))).toContain(
      'blocks[0] (story s): needs at least one story or shot',
    )
  })
})

describe('question lifecycle', () => {
  test('the hash covers what the reviewer sees, not status, group or resolution', () => {
    const h = questionHash(Q)
    expect(questionHash({ ...Q, status: 'closed', resolution: 'Tabs.', group: 'Other' })).toBe(h)
    expect(questionHash({ ...Q, prompt: 'Which layout now?' })).not.toBe(h)
  })
  test('a changed answer is stamped and the one it replaced goes to history', () => {
    const t0 = new Date('2026-10-10T10:00:00Z')
    const first = recordAnswers(
      emptyAnswers('demo'),
      {
        ...emptyAnswers('demo'),
        choices: { layout: { selected: ['tabs'], at: t0.toISOString() } },
      },
      [Q],
      1,
      t0,
    )
    expect(first.choices.layout!.hash).toBe(questionHash(Q))
    expect(first.choices.layout!.revision).toBe(1)
    expect(first.choices.layout!.history).toBeUndefined()
    // Within the coalescing window, in the same revision: replaced, no history.
    const t1 = new Date(t0.getTime() + 60_000)
    const quick = recordAnswers(
      first,
      { ...first, choices: { layout: { selected: ['split'], at: t1.toISOString() } } },
      [Q],
      1,
      t1,
    )
    expect(quick.choices.layout!.history).toBeUndefined()
    // Later: the earlier answer is kept.
    const t2 = new Date(t1.getTime() + COALESCE_MS + 1)
    const later = recordAnswers(
      quick,
      { ...quick, choices: { layout: { selected: ['tabs'], at: t2.toISOString() } } },
      [Q],
      1,
      t2,
    )
    expect(later.choices.layout!.history).toEqual([
      { selected: ['split'], note: undefined, ask: undefined, at: t1.toISOString(), revision: 1 },
    ])
  })
  test('a new revision keeps history even inside the window', () => {
    const t0 = new Date('2026-10-10T10:00:00Z')
    const prev: Answers = {
      ...emptyAnswers('demo'),
      choices: { layout: { selected: ['tabs'], at: t0.toISOString(), revision: 1 } },
    }
    const next = recordAnswers(
      prev,
      { ...prev, choices: { layout: { selected: ['split'], at: t0.toISOString() } } },
      [Q],
      2,
      new Date(t0.getTime() + 1000),
    )
    expect(next.choices.layout!.history).toHaveLength(1)
    expect(next.choices.layout!.revision).toBe(2)
  })
  test('an unchanged answer keeps its hash, so an edit to the question makes it stale', () => {
    const a = recordAnswers(
      emptyAnswers('demo'),
      { ...emptyAnswers('demo'), choices: { layout: { selected: ['tabs'], at: 't' } } },
      [Q],
      1,
    )
    const edited = { ...Q, prompt: 'Which layout, given the new header?' }
    const again = recordAnswers(a, { ...a }, [edited], 1)
    expect(again.choices.layout!.hash).toBe(questionHash(Q))
    expect(questionState(edited, again, 1).outOfDate).toBe(true)
    expect(questionState(Q, again, 1).outOfDate).toBe(false)
  })
  test("a changed answer keeps the page's stamp, so one saved after a rewrite shows stale", () => {
    const edited = { ...Q, prompt: 'Which layout, given the new header?' }
    const out = recordAnswers(
      emptyAnswers('demo'),
      {
        ...emptyAnswers('demo'),
        choices: { layout: { selected: ['tabs'], at: 't', hash: questionHash(Q), revision: 1 } },
      },
      [edited],
      2,
    )
    expect(out.choices.layout!.hash).toBe(questionHash(Q))
    expect(out.choices.layout!.revision).toBe(1)
    expect(questionState(edited, out, 2).outOfDate).toBe(true)
  })
  test('changed since you last looked, closed, and new since the last read', () => {
    const a: Answers = {
      ...emptyAnswers('demo'),
      seen: { layout: questionHash(Q) },
      choices: { layout: { selected: ['tabs'], at: '2026-10-10T10:00:00Z' } },
    }
    expect(questionState(Q, a, 1).status).toBe('answered')
    expect(questionState({ ...Q, prompt: 'Edited' }, a, 1).status).toBe('changed')
    expect(questionState({ ...Q, status: 'closed' }, a, 1).status).toBe('closed')
    expect(questionState(Q, a, 1).newSinceRead).toBe(true)
    expect(questionState(Q, { ...a, agentReadAt: '2026-10-10T11:00:00Z' }, 1).newSinceRead).toBe(
      false,
    )
  })
  test('the read mark never moves back and seen marks merge', () => {
    const prev = { ...emptyAnswers('demo'), agentReadAt: '2026-10-10T12:00:00Z', seen: { a: '1' } }
    const next = { ...emptyAnswers('demo'), agentReadAt: '2026-10-09T00:00:00Z', seen: { b: '2' } }
    const out = recordAnswers(prev, next, [], 1)
    expect(out.agentReadAt).toBe('2026-10-10T12:00:00Z')
    expect(out.seen).toEqual({ a: '1', b: '2' })
  })
  test('a page save keeps the agent replies, and adds its own follow-ups after them', () => {
    const agent = { id: 'm13', from: 'agent' as const, text: 'Done.', at: '2026-10-10T10:05:00Z' }
    const mine = { id: 'm14', from: 'reviewer' as const, text: 'Why?', at: '2026-10-10T10:06:00Z' }
    const early = { id: 'm15', from: 'agent' as const, text: 'First.', at: '2026-10-10T10:01:00Z' }
    const comment = { id: 'c1', node: 'p', text: 'Fix this', at: '2026-10-10T10:00:00Z' }
    const choice = { selected: [], ask: 'Which?', at: '2026-10-10T10:00:00Z' }
    const disk: Answers = {
      ...emptyAnswers('demo'),
      comments: [{ ...comment, replies: [early, agent] }],
      choices: { layout: { ...choice, replies: [early, agent] } },
    }
    const page: Answers = {
      ...emptyAnswers('demo'),
      comments: [{ ...comment, replies: [early, mine] }],
      choices: { layout: { ...choice, replies: [early, mine] } },
    }
    const now = new Date('2026-10-10T10:07:00Z')
    const out = recordAnswers(disk, page, [Q], 1, now)
    // In the order received, the follow-up stamped when the server got it.
    const received = { ...mine, at: now.toISOString() }
    expect(out.comments[0]!.replies).toEqual([early, agent, received])
    expect(out.choices.layout!.replies).toEqual([early, agent, received])
    // A reviewer message the page dropped is kept too: a thread only grows.
    const dropped = recordAnswers(
      { ...disk, comments: [{ ...comment, replies: [mine] }] },
      { ...page, comments: [comment] },
      [Q],
      1,
    )
    expect(dropped.comments[0]!.replies).toEqual([mine])
  })
  test('a verdict is stamped by the server, so one given after the reopen stands whatever the page clock says', () => {
    const reopened: Answers = {
      ...emptyAnswers('demo'),
      verdict: 'reviewing',
      roundStartedAt: '2026-10-10T11:00:00Z',
    }
    // The page's clock is an hour behind.
    const verdict: Answers = {
      ...emptyAnswers('demo'),
      verdict: 'approved',
      finished: '2026-10-10T10:00:00Z',
      summary: 'Ship it',
      roundStartedAt: '2026-10-10T11:00:00Z',
    }
    const now = new Date('2026-10-10T11:30:00Z')
    const out = recordAnswers(reopened, verdict, [], 1, now)
    expect(out.verdict).toBe('approved')
    expect(out.finished).toBe(now.toISOString())
    // Saved again unchanged, it keeps its time.
    const again = recordAnswers(out, out, [], 1, new Date('2026-10-10T12:00:00Z'))
    expect(again.finished).toBe(now.toISOString())
    // An agent reopen after it clears it.
    const cleared = recordAnswers({ ...out, roundStartedAt: '2026-10-10T11:45:00Z' }, out, [], 1)
    expect(cleared.verdict).toBe('reviewing')
    expect(cleared.finished).toBeUndefined()
    expect(cleared.summary).toBeUndefined()
  })
  test('a closed question renders collapsed with its resolution and the decided option', () => {
    const closed: Question = {
      ...Q,
      status: 'closed',
      resolution: 'Tabs, per the review.',
      options: [{ id: 'tabs', title: 'Tabs' }],
    }
    const html = renderDoc(doc({ blocks: [{ type: 'question', id: 'asks', questions: [closed] }] }))
    expect(html).toContain('class="question closed')
    expect(html).toContain('Tabs, per the review.')
    expect(html).toContain('Chosen: <b>Tabs</b>')
    expect(html).toContain('<details class="closed-body">')
  })
  test('the page carries each question hash and the revision', () => {
    const html = renderDoc(doc({ revision: 3 }))
    expect(html).toContain(`"hash":"${questionHash(Q)}"`)
    expect(html).toContain('Revision 3')
  })
  test('check: revision, status and a resolution on an open question', () => {
    expect(checkDoc(doc({ revision: 0 }))).toContain('`revision` must be a positive integer')
    const bad = { ...Q, status: 'done' } as unknown as Question
    expect(
      checkDoc(doc({ questions: [bad], blocks: [{ type: 'prose', id: 'p', text: 'x' }] })).join(),
    ).toMatch(/status/)
    const open = { ...Q, resolution: 'Tabs.' }
    expect(
      warnDoc(doc({ blocks: [{ type: 'question', id: 'asks', questions: [open] }] })).join(),
    ).toMatch(/resolution/)
  })
})

describe('the digest and groups', () => {
  test('the digest carries the summary and flags an out-of-date answer', () => {
    const a: Answers = {
      ...emptyAnswers('demo'),
      verdict: 'changes-requested',
      finished: '2026-10-10T11:00:00Z',
      summary: 'Looks close.',
      choices: { layout: { selected: ['tabs'], at: '2026-10-10T10:00:00Z', hash: 'old' } },
    }
    const out = digest(
      'demo',
      a,
      [Q, { ...Q, id: 'gone', status: 'closed', resolution: 'Dropped.' }],
      2,
    )
    expect(out).toContain('demo (revision 2)')
    expect(out).toContain(': Looks close.')
    expect(out).toContain('out of date: Tabs')
    expect(out).toContain('answer out of date')
    expect(out).toContain('closed: Dropped.')
  })
  test('a text answer prints as an answer and is not a message', () => {
    const T: Question = { id: 'name', kind: 'text', prompt: 'Name?' }
    const a: Answers = {
      ...emptyAnswers('demo'),
      choices: {
        name: {
          selected: [],
          note: 'queue-drain',
          at: '2026-10-10T10:00:00Z',
          sent: '2026-10-10T10:00:00Z',
        },
      },
    }
    const out = digest('demo', a, [T], 1)
    expect(out).toContain('answered: "queue-drain"')
    expect(out).not.toContain('note not sent')
    expect(out).toContain('waiting for a reply: 0')
  })
  test('an out-of-date answer is not answered until the reviewer keeps it', () => {
    const t0 = new Date('2026-10-10T10:00:00Z')
    const first: Answers = {
      ...emptyAnswers('demo'),
      choices: { layout: { selected: ['tabs'], at: t0.toISOString(), hash: 'old', revision: 1 } },
    }
    expect(isAnswered(Q, first.choices.layout, 2)).toBe(false)
    expect(questionState(Q, first, 2).status).toBe('out-of-date')
    // Kept: the same answer, stamped with the current hash.
    const kept = recordAnswers(
      first,
      {
        ...first,
        choices: { layout: { ...first.choices.layout!, hash: questionHash(Q), revision: 2 } },
      },
      [Q],
      2,
      new Date(t0.getTime() + 1000),
    )
    expect(kept.choices.layout!.hash).toBe(questionHash(Q))
    expect(kept.choices.layout!.revision).toBe(2)
    // Stamped now, so an agent using --mark-read sees the keep as new.
    expect(kept.choices.layout!.at).toBe(new Date(t0.getTime() + 1000).toISOString())
    expect(questionState(Q, { ...kept, agentReadAt: t0.toISOString() }, 2).newSinceRead).toBe(true)
    expect(isAnswered(Q, kept.choices.layout, 2)).toBe(true)
    expect(questionState(Q, kept, 2).status).toBe('answered')
    // A hash that is not the question's current one is not a keep: the stored hash stays.
    const wrong = recordAnswers(
      first,
      { ...first, choices: { layout: { ...first.choices.layout!, hash: 'other', revision: 2 } } },
      [Q],
      2,
      new Date(t0.getTime() + 1000),
    )
    expect(wrong.choices.layout!.hash).toBe('old')
    expect(wrong.choices.layout!.at).toBe(t0.toISOString())
  })
  test('a note with no pick is never out of date, and stays open in the digest', () => {
    const a: Answers = {
      ...emptyAnswers('demo'),
      choices: {
        layout: {
          selected: [],
          note: 'what about a drawer?',
          at: '2026-10-10T10:00:00Z',
          hash: 'old',
          sent: '2026-10-10T10:00:00Z',
          replies: [{ id: 'r1', from: 'agent', text: 'Noted.', at: '2026-10-10T11:00:00Z' }],
        },
      },
    }
    expect(isOutOfDate(Q, a.choices.layout, 2)).toBe(false)
    expect(questionState(Q, a, 2).status).not.toBe('out-of-date')
    expect(digest('demo', a, [Q], 2)).toContain(
      'open, note with no option chosen: what about a drawer? (replied)',
    )
  })
  test('the committed weather-alerts review keeps its open notes with no pick', () => {
    const base = join(import.meta.dirname, 'fixtures/review-pages/weather-alerts-design')
    const d = JSON.parse(readFileSync(`${base}.json`, 'utf8')) as ParleyDoc
    const a = JSON.parse(readFileSync(`${base}.answers.json`, 'utf8')) as Answers
    const out = digest('weather-alerts-design', a, allQuestions(d), d.revision ?? 1)
    expect(out).toMatch(
      /open, note with no option chosen: I think there should be a limit.*\(replied\)/,
    )
    expect(out).not.toContain('out of date: I think there should be a limit')
  })
  test('an out-of-date answer reads out-of-date in the JSON even before the reviewer looks', () => {
    const a: Answers = {
      ...emptyAnswers('demo'),
      choices: { layout: { selected: ['tabs'], at: '2026-10-10T10:00:00Z', hash: 'old' } },
      seen: { layout: 'old' },
    }
    const st = questionState(Q, a, 2)
    expect(st.status).toBe('out-of-date')
    expect(st.outOfDate).toBe(true)
  })
  test('a group heads the question in the Questions tab and the markdown', () => {
    const html = renderDoc(doc())
    expect(html).toContain('<span class="q-group">Layout</span>')
    expect(renderMarkdown(doc())).toContain('Layout')
  })
})

describe('answers --mark-read', () => {
  test('prints the digest, then stamps the read mark', () => {
    const dir = mkdtempSync(join(tmpdir(), 'parley-read-'))
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(doc()))
    writeFileSync(
      join(dir, 'demo.answers.json'),
      JSON.stringify({
        ...emptyAnswers('demo'),
        choices: { layout: { selected: ['tabs'], at: '2026-10-10T10:00:00Z' } },
      }),
    )
    const entry = join(import.meta.dirname, '../scripts/bundle-entry.ts')
    const run = () =>
      spawnRunner(process.execPath).run(
        [...NODE_TS, entry, 'answers', 'demo', dir, '--mark-read'],
        { cwd: dir },
      )
    const r = run()
    expect(r.exitCode).toBe(0)
    expect(r.stdout).toContain('[new]')
    const saved = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8')) as Answers
    expect(saved.agentReadAt).toBeTruthy()
    expect(run().stdout).not.toContain('[new]')
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('the server PUT', () => {
  let clock = new Date('2026-01-01T00:00:00Z')
  let base: string
  let server: Server | undefined
  let port = 0
  beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-put-'))
    mkdirSync(join(base, 'docs'))
    writeFileSync(join(base, 'docs/demo.json'), JSON.stringify(doc({ revision: 2 })))
    server = startServer({ dir: join(base, 'docs'), port: 0, root: base, now: () => clock })
    port = await server.ready
  })
  afterAll(() => {
    server?.close()
    rmSync(base, { recursive: true, force: true })
  })
  const send = (method: string, path: string, body?: string, version?: string) =>
    new Promise<{ status: number; body: string; version: string }>((ok, fail) => {
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      if (version) headers['if-match'] = version
      const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
        let b = ''
        res.on('data', (c) => (b += c))
        res.on('end', () =>
          ok({ status: res.statusCode!, body: b, version: String(res.headers.etag) }),
        )
      })
      req.on('error', fail)
      req.end(body)
    })

  test('stamps the answer and keeps the earlier one across revisions', async () => {
    const put = async (selected: string[], at: string) => {
      clock = new Date(at)
      return send(
        'PUT',
        '/a/demo',
        JSON.stringify({ ...emptyAnswers('demo'), choices: { layout: { selected, at } } }),
        (await send('GET', '/a/demo')).version,
      )
    }
    expect((await put(['tabs'], '2026-01-01T00:00:00Z')).status).toBe(200)
    // Past the coalescing window, so the first answer goes to history.
    expect((await put(['split'], '2026-01-01T00:20:00Z')).status).toBe(200)
    const saved = JSON.parse((await send('GET', '/a/demo')).body) as Answers
    expect(saved.choices.layout!.selected).toEqual(['split'])
    expect(saved.choices.layout!.revision).toBe(2)
    expect(saved.choices.layout!.hash).toBe(questionHash(Q))
    expect(saved.choices.layout!.history).toHaveLength(1)
  })
  test('the index counts closed questions as answered, and asks as open', async () => {
    const q = (id: string, status?: 'closed'): Question => ({
      ...Q,
      id,
      ...(status ? { status, resolution: 'Settled.' } : {}),
    })
    writeFileSync(
      join(base, 'docs/counts.json'),
      JSON.stringify(
        doc({
          id: 'counts',
          questions: [q('closed', 'closed'), q('picked')],
          blocks: [{ type: 'question', id: 'asks', questions: [q('asked'), q('open')] }],
        }),
      ),
    )
    writeFileSync(
      join(base, 'docs/counts.answers.json'),
      JSON.stringify({
        ...emptyAnswers('counts'),
        choices: {
          picked: { selected: ['tabs'], at: 't' },
          asked: { selected: [], ask: 'Which one?', at: 't' },
        },
      }),
    )
    const index = (await send('GET', '/')).body
    expect(index).toContain('<span class="detail">2 of 4 answered · no agent listening</span>')
  })
  test('/storybook refuses a non-loopback base and reports a dead local one', async () => {
    expect(JSON.parse((await send('GET', '/storybook?url=http://example.com')).body)).toEqual({
      ok: false,
      local: false,
    })
    expect(JSON.parse((await send('GET', '/storybook?url=http://127.0.0.1:1')).body)).toEqual({
      ok: false,
    })
  })
})

describe('reconnecting pages', () => {
  const version = (html: string) => /"version":"([0-9a-f]+)"/.exec(html)?.[1]

  test('a page carries a version that is stable until the document changes', () => {
    const a = renderDoc(doc({ revision: 2 }))
    expect(version(a)).toBeDefined()
    expect(version(renderDoc(doc({ revision: 2 })))).toBe(version(a))
    expect(version(renderDoc(doc({ revision: 3 })))).not.toBe(version(a))
  })

  test('the event stream opens with a retry frame so browsers reconnect promptly', async () => {
    const base = mkdtempSync(join(tmpdir(), 'parley-events-'))
    mkdirSync(join(base, 'docs'))
    const server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
    try {
      const port = await server.ready
      const first = await new Promise<string>((ok, fail) => {
        const req = request({ host: '127.0.0.1', port, path: '/events' }, (res) => {
          res.once('data', (c) => {
            ok(String(c))
            req.destroy()
          })
        })
        req.on('error', (e) => (e.message.includes('hang up') ? undefined : fail(e)))
        req.end()
      })
      expect(first).toContain('retry: 2000\n')
    } finally {
      server.close()
      rmSync(base, { recursive: true, force: true })
    }
  })
})
