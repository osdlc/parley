/**
 * The page keeps every edit, in a real browser: an answer gone from disk clears its inputs, a
 * hand-written answers file renders, a file that does not parse at load still saves once repaired,
 * a follow-up survives a pick, edits kept in this browser reach the server on the next load, a
 * focused note is never rewritten, and an edit in the save delay survives a reload. A kept edit
 * survives an agent reply, an agent write just before closing, and a save in flight at closing. The
 * tabs of one browser share one event stream; a hidden tab holds none, even one hidden before its
 * lock request is answered, nor does the page of a broken document; a stream the server refused is
 * reopened. Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { questionHash } from '../src/lib/lifecycle.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { BAR_SAYS, pressIn, showQuestions } from './panes.ts'

interface Page {
  goto(url: string, opts?: { timeout: number }): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  check(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  inputValue(selector: string): Promise<string>
  isChecked(selector: string): Promise<boolean>
  reload(opts?: { waitUntil: 'commit' }): Promise<unknown>
  close(opts?: { runBeforeUnload: boolean }): Promise<void>
  click(selector: string): Promise<void>
  keyboard: { type(text: string): Promise<void> }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  route(url: string, handler: (route: Route) => unknown): Promise<void>
}
interface Route {
  request(): { method(): string; postData(): string | null }
  abort(): Promise<void>
  continue(): Promise<void>
  fulfill(r: { status: number; headers: Record<string, string>; body: string }): Promise<void>
}
interface Context {
  newPage(): Promise<Page>
  close(): Promise<void>
  addInitScript(script: string): Promise<void>
  route(url: string, handler: (route: Route) => unknown): Promise<void>
}
interface Browser {
  newContext(): Promise<Context>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const doc = (id: string): ParleyDoc => ({
  id,
  title: 'Demo',
  created: '2026-10-16',
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    {
      type: 'question',
      id: 'asks',
      questions: [
        { id: 'why', kind: 'text', prompt: 'Why?' },
        {
          id: 'how',
          kind: 'single',
          prompt: 'How?',
          options: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
        },
      ],
    },
  ],
})
const NOTE = '[data-question-note="why"]'
const HOW_NOTE = '[data-question-note="how"]'
const HOW_A = 'input[data-question="how"][value="a"]'
const PERSIST = (text: string) => `document.querySelector('#persist').textContent === '${text}'`
/** The pill names the broken answers file and why the server refuses it. */
const BROKEN_PILL = (why: string) =>
  `document.querySelector('#persist').textContent.startsWith('Saved in this browser only.') && document.querySelector('#persist').textContent.includes(${JSON.stringify(`is broken: ${why}`)})`
const SHOWN = (text: string) =>
  `[...document.querySelectorAll('.msg .text')].some((e) => e.textContent === ${JSON.stringify(text)})`
const SENT = '2026-10-16T00:00:00.000Z'
const COMMENT = { id: 'c1', node: 'intro', text: 'Is this right?', at: SENT, sent: SENT }
const NOTICE = (text: string) =>
  `document.querySelector('#notice').textContent.includes(${JSON.stringify(text)})`
const KEPT = 'Sent edits this browser kept from your last visit'

const until = async (ok: () => boolean, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50))
    try {
      if (ok()) return
    } catch {}
  throw new Error('timed out')
}
/** Fake a hidden or shown tab: headless Chromium reports every page visible. */
const setVisible = (page: Page, on: boolean) =>
  page.evaluate(`(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${on ? 'visible' : 'hidden'}' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${!on} });
    document.dispatchEvent(new Event('visibilitychange'));
  })()`)

test.describe('the page keeps every edit', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  /** /events responses the server holds open now. */
  let streams = 0
  /** Every request the server got, as method and path. */
  const requests: string[] = []
  /** The requests whose response has been sent in full, in that order. */
  const finished: string[] = []
  const IDS = ['cleared', 'noat', 'nocomments', 'broken', 'repaired', 'follow', 'offline', 'echo']
  IDS.push('reload', 'copyonly', 'keepalive', 'later', 'reopened', 'reloads', 'twooffline')
  IDS.push('quota', 'legacy', 'elsewhere', 'replied', 'heard', 'inflight', 'folders')
  IDS.push('first', 'firstoffline', 'firstleft', 'firstsent')
  IDS.push('blind', 'blindlate', 'blindfull', 'blindport', 'blindidle')
  IDS.push('blindretry', 'takenedit', 'takentab')
  IDS.push(
    'blindpage',
    'blindtabs',
    'blindraced',
    'blindcleared',
    'blindremoved',
    'leftraced',
    'blindnull',
    'lostsave',
    'landedsave',
    'landedlater',
    'repairopen',
    'repairedit',
    'leftlanded',
    'leftbroken',
    'typedearly',
  )
  const TABS = Array.from({ length: 7 }, (_, i) => `tab${i}`)
  const LIVE = ['hidden', 'refused', 'handover', 'lockhidden']
  const file = (id: string) => join(dir, `${id}.answers.json`)
  const onDisk = (id: string) => JSON.parse(readFileSync(file(id), 'utf8')) as Answers
  const start = async () => {
    server = startServer({ dir, port, root: base })
    server.server.on('request', (req, res: ServerResponse) => {
      requests.push(`${req.method} ${req.url}`)
      res.on('finish', () => finished.push(`${req.method} ${req.url}`))
      if (req.url !== '/events') return
      streams++
      res.on('close', () => streams--)
    })
    port = await server.ready
  }
  const open = async (ctx: Context, id: string, hash = '') => {
    const page = cspSafe(await ctx.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/${id}${hash}`)
    await showQuestions(page)
    return page
  }
  const change = (id: string, body: object) =>
    fetch(`http://127.0.0.1:${port}/a/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => expect(r.status).toBe(200))
  const reply = (id: string, to: string, text: string) => change(id, { op: 'reply', to, text })
  /** Answers with every question seen, so the page saves no seen mark of its own. */
  const seenAll = (id: string) => {
    const asks = doc(id).blocks[1] as unknown as { questions: Parameters<typeof questionHash>[0][] }
    const seen = Object.fromEntries(asks.questions.map((q) => [q.id, questionHash(q)]))
    writeFileSync(file(id), JSON.stringify({ ...emptyAnswers(id), seen }))
  }
  /** A page on id that has finished loading. */
  const ready = async (ctx: Context, id: string) => {
    const page = await open(ctx, id)
    await page.waitForFunction(PERSIST('saved to server'))
    return page
  }

  test.beforeAll(async () => {
    test.setTimeout(30_000)
    base = mkdtempSync(join(tmpdir(), 'parley-keep-edits-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    for (const id of [...IDS, ...TABS, ...LIVE])
      writeFileSync(join(dir, `${id}.json`), JSON.stringify(doc(id)))
    // No questions: nothing on the page saves by itself.
    writeFileSync(
      join(dir, 'repaired.json'),
      JSON.stringify({ ...doc('repaired'), blocks: [doc('repaired').blocks[0]] }),
    )
    for (const id of LIVE)
      writeFileSync(file(id), JSON.stringify({ ...emptyAnswers(id), comments: [COMMENT] }))
    port = 0
    await start()
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('BUG-1: an answer removed from disk clears its inputs', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      file('cleared'),
      JSON.stringify({
        ...emptyAnswers('cleared'),
        choices: {
          why: { selected: [], note: 'gone soon', at: SENT },
          how: { selected: ['a'], at: SENT },
        },
      }),
    )
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'cleared')
    await page.waitForFunction(`document.querySelector('${NOTE}').value === 'gone soon'`)
    expect(await page.isChecked(HOW_A)).toBe(true)
    // Another writer removes both answers.
    const a = onDisk('cleared')
    a.choices = {}
    writeFileSync(file('cleared'), JSON.stringify(a))
    await page.waitForFunction(
      `document.querySelector('${NOTE}').value === '' && !document.querySelector('${HOW_A}').checked`,
      undefined,
      { timeout: 10000 },
    )
    await ctx.close()
  })

  test('BUG-14: a comment without at, or a file without comments, renders and selects the hash', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      file('noat'),
      JSON.stringify({
        ...emptyAnswers('noat'),
        comments: [{ id: 'c1', node: 'intro', text: 'No time on me', sent: SENT }],
      }),
    )
    const { comments: _, ...bare } = emptyAnswers('nocomments')
    writeFileSync(file('nocomments'), JSON.stringify(bare))
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'noat', '#intro')
    await page.waitForFunction(PERSIST('saved to server'))
    await page.waitForFunction(SHOWN('No time on me'))
    await page.waitForFunction(`document.querySelector('.node.on[data-node="intro"]')`)
    // Its saves pass the server's shape check.
    await page.fill(NOTE, 'saved beside it')
    await until(() => onDisk('noat').choices.why?.note === 'saved beside it')
    expect(onDisk('noat').comments[0]!.text).toBe('No time on me')
    expect(await page.evaluate<string>(`document.querySelector('#persist').textContent`)).toBe(
      'saved to server',
    )
    const other = await open(ctx, 'nocomments', '#intro')
    await other.waitForFunction(PERSIST('saved to server'))
    await other.waitForFunction(`document.querySelector('.node.on[data-node="intro"]')`)
    await other.fill(NOTE, 'saved too')
    await until(() => onDisk('nocomments').choices.why?.note === 'saved too')
    await ctx.close()
  })

  test('BUG-15: an answers file that does not parse at load saves once it is repaired', async () => {
    test.setTimeout(60_000)
    writeFileSync(file('broken'), '{')
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'broken')
    await page.waitForFunction(BROKEN_PILL('it is not JSON'))
    await page.fill(NOTE, 'typed while broken')
    writeFileSync(file('broken'), JSON.stringify(emptyAnswers('broken')))
    await until(() => onDisk('broken').choices.why?.note === 'typed while broken', 30000)
    await page.waitForFunction(PERSIST('saved to server'))
    await ctx.close()
  })

  test('BUG-15: with nothing typed, the page goes back to the server once the file is repaired', async () => {
    test.setTimeout(60_000)
    writeFileSync(file('repaired'), '{')
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'repaired')
    await page.waitForFunction(BROKEN_PILL('it is not JSON'))
    writeFileSync(file('repaired'), JSON.stringify(emptyAnswers('repaired')))
    await page.waitForFunction(PERSIST('saved to server'), undefined, { timeout: 30000 })
    await ctx.close()
  })

  test('BUG-19: a follow-up sent just before a pick is kept', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      file('follow'),
      JSON.stringify({
        ...emptyAnswers('follow'),
        choices: {
          how: {
            selected: [],
            ask: 'Which one?',
            at: SENT,
            sent: SENT,
            replies: [{ id: 'm1', from: 'agent', text: 'A is cheaper.', at: SENT }],
          },
        },
      }),
    )
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'follow')
    await page.waitForFunction(PERSIST('saved to server'))
    await page.waitForFunction(SHOWN('A is cheaper.'))
    // Inside one save delay: send a follow-up, clear the ask and pick A.
    await page.evaluate(`(() => {
      const f = document.querySelector('form.reply-form[data-reply-ask="how"]');
      f.querySelector('textarea').value = 'And B?';
      f.requestSubmit();
      const note = document.querySelector('${HOW_NOTE}');
      note.value = ''; note.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('${HOW_A}').click();
    })()`)
    await until(() => onDisk('follow').choices.how?.selected[0] === 'a')
    expect(onDisk('follow').choices.how!.replies?.map((m) => m.text)).toEqual([
      'A is cheaper.',
      'And B?',
    ])
    await page.waitForFunction(SHOWN('And B?'))
    await ctx.close()
  })

  test('BUG-20: edits kept in this browser while the server was down are pushed on the next load', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'offline')
    await page.waitForFunction(PERSIST('saved to server'))
    await server.close()
    await page.fill(NOTE, 'typed while down')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    // The agent writes meanwhile, so the server's copy is newer than the edit.
    writeFileSync(
      file('offline'),
      JSON.stringify({
        ...emptyAnswers('offline'),
        updated: new Date().toISOString(),
        comments: [COMMENT],
      }),
    )
    await start()
    const next = await open(ctx, 'offline')
    await until(() => onDisk('offline').choices.why?.note === 'typed while down')
    expect(onDisk('offline').comments.map((c) => c.id)).toEqual(['c1'])
    await next.waitForFunction(NOTICE(KEPT))
    expect(await next.inputValue(NOTE)).toBe('typed while down')
    // Pushed once: a reload finds nothing more to push.
    await next.reload()
    await next.waitForFunction(PERSIST('saved to server'))
    expect(await next.inputValue(NOTE)).toBe('typed while down')
    await ctx.close()
  })

  test('BUG-23: a focused note keeps its spaces across the echo of its own save', async () => {
    test.setTimeout(60_000)
    seenAll('echo')
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'echo')
    await page.waitForFunction(PERSIST('saved to server'))
    await page.focus(NOTE)
    await page.keyboard.type('hello ')
    await until(() => onDisk('echo').choices.why?.note === 'hello')
    // Past the re-read that follows the echo, which must leave the focused field as typed.
    await sleep(2500)
    expect(await page.inputValue(NOTE)).toBe('hello ')
    await page.keyboard.type('world')
    await until(() => onDisk('echo').choices.why?.note === 'hello world')
    expect(await page.inputValue(NOTE)).toBe('hello world')
    await ctx.close()
  })

  test('BUG-24: an edit still in the save delay survives a reload', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'reload')
    await page.waitForFunction(PERSIST('saved to server'))
    await page.fill(NOTE, 'typed just before reload')
    await page.reload()
    await page.waitForFunction(PERSIST('saved to server'))
    await until(() => onDisk('reload').choices.why?.note === 'typed just before reload')
    await page.waitForFunction(
      `document.querySelector('${NOTE}').value === 'typed just before reload'`,
    )
    await ctx.close()
  })

  test('BUG-24: the copy kept on leaving is sent when the keepalive save is lost', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'copyonly')
    // Every save is lost until the next load reads the answers: the save sent on leaving can be late.
    let loaded = false
    await ctx.route('**/a/copyonly', (r) => {
      if (r.request().method() === 'GET') loaded = true
      return loaded ? r.continue() : r.abort()
    })
    await page.fill(NOTE, 'kept in this browser')
    await page.reload()
    await until(() => onDisk('copyonly').choices.why?.note === 'kept in this browser')
    await page.waitForFunction(NOTICE(KEPT))
    await ctx.close()
  })

  test('BUG-24: the keepalive save lands with no copy in this browser', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    await ctx.addInitScript('localStorage.clear()')
    const page = await ready(ctx, 'keepalive')
    await page.fill(NOTE, 'sent on the way out')
    await page.reload()
    await until(() => onDisk('keepalive').choices.why?.note === 'sent on the way out')
    await ctx.close()
  })

  test('a copy left by a closed tab does not undo a later edit in another tab', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const a = await ready(ctx, 'later')
    const b = await ready(ctx, 'later')
    await a.fill(NOTE, 'first')
    await a.close({ runBeforeUnload: true })
    await until(() => onDisk('later').choices.why?.note === 'first')
    await b.fill(NOTE, 'third, typed later in tab b')
    await until(() => onDisk('later').choices.why?.note === 'third, typed later in tab b')
    await b.reload()
    await b.waitForFunction(PERSIST('saved to server'))
    await sleep(1000)
    expect(onDisk('later').choices.why?.note).toBe('third, typed later in tab b')
    expect(await b.inputValue(NOTE)).toBe('third, typed later in tab b')
    expect(await b.evaluate<string>(`document.querySelector('#notice').textContent`)).not.toContain(
      'edits this browser kept',
    )
    await ctx.close()
  })

  test('a copy kept offline does not overwrite an answer given elsewhere since', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'elsewhere')
    await server.close()
    await page.fill(NOTE, 'typed offline here')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close({ runBeforeUnload: true })
    await start()
    // Another machine answers the same question.
    const other = await browser!.newContext()
    const there = await ready(other, 'elsewhere')
    await there.fill(NOTE, 'typed on another machine')
    await until(() => onDisk('elsewhere').choices.why?.note === 'typed on another machine')
    await other.close()
    const next = await ready(ctx, 'elsewhere')
    await sleep(1000)
    expect(onDisk('elsewhere').choices.why?.note).toBe('typed on another machine')
    expect(await next.inputValue(NOTE)).toBe('typed on another machine')
    await next.waitForFunction(NOTICE('Did not send edits this browser kept'))
    await ctx.close()
  })

  // The page is served, but its first read of the answers fails: a server that is restarting.
  // The route stays when the server is "back": a request made while a route is removed can hang for good.
  const gone = new Set<string>()
  const unanswered = (ctx: Context, id: string) => {
    gone.add(id)
    return ctx.route(`**/a/${id}`, (r) => (gone.has(id) ? r.abort() : r.continue()))
  }
  const answered = (id: string) => gone.delete(id)
  const OFFLINE = `!document.querySelector('#health').hidden`

  test('a page whose first read fails takes the answers on the server, and lays its own edit over them', async () => {
    test.setTimeout(60_000)
    const kept = {
      ...emptyAnswers('first'),
      updated: SENT,
      verdict: 'changes-requested',
      summary: 'Two things to fix',
      settings: { intro: 'closed' },
      comments: [COMMENT],
      choices: { why: { selected: [], note: 'given before', at: SENT } },
    }
    writeFileSync(file('first'), JSON.stringify(kept))
    const before = readFileSync(file('first'), 'utf8')
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'first')
    const page = await open(ctx, 'first')
    await page.waitForFunction(OFFLINE)
    answered('first')
    await page.waitForFunction(PERSIST('saved to server'))
    await expect.poll(() => page.inputValue(NOTE)).toBe('given before')
    await sleep(1000)
    expect(readFileSync(file('first'), 'utf8')).toBe(before)
    await page.close()

    await unanswered(ctx, 'first')
    const edited = await open(ctx, 'first')
    await edited.waitForFunction(OFFLINE)
    await edited.fill(NOTE, 'typed while away')
    answered('first')
    await until(() => onDisk('first').choices.why?.note === 'typed while away')
    const { verdict, summary, settings, comments } = onDisk('first') as typeof kept
    expect({ verdict, summary, settings }).toEqual({
      verdict: 'changes-requested',
      summary: 'Two things to fix',
      settings: { intro: 'closed' },
    })
    expect(comments.map((c) => c.id)).toEqual(['c1'])
    await ctx.close()
  })

  test('a page whose first read fails does not send a kept edit over an answer given elsewhere since', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'firstoffline')
    await unanswered(ctx, 'firstoffline')
    await page.fill(NOTE, 'typed offline here')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    const other = await browser!.newContext()
    const there = await ready(other, 'firstoffline')
    await there.fill(NOTE, 'typed on another machine')
    await until(() => onDisk('firstoffline').choices.why?.note === 'typed on another machine')
    await other.close()
    const next = await open(ctx, 'firstoffline')
    await next.waitForFunction(OFFLINE)
    // Until the server answers, the page shows the edit this browser has.
    expect(await next.inputValue(NOTE)).toBe('typed offline here')
    await sleep(2500)
    answered('firstoffline')
    await next.waitForFunction(PERSIST('saved to server'))
    await next.waitForFunction(NOTICE('Did not send edits this browser kept'))
    await expect.poll(() => next.inputValue(NOTE)).toBe('typed on another machine')
    await sleep(1000)
    expect(onDisk('firstoffline').choices.why?.note).toBe('typed on another machine')
    await ctx.close()
  })

  test('a page whose first read fails does not send a copy left by a closed tab over a later answer', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const a = await ready(ctx, 'firstleft')
    const b = await ready(ctx, 'firstleft')
    await a.fill(NOTE, 'first')
    await a.close({ runBeforeUnload: true })
    await until(() => onDisk('firstleft').choices.why?.note === 'first')
    await b.fill(NOTE, 'third, typed later in tab b')
    await until(() => onDisk('firstleft').choices.why?.note === 'third, typed later in tab b')
    await unanswered(ctx, 'firstleft')
    await b.reload()
    await b.waitForFunction(OFFLINE)
    // That copy most likely reached the server, and may be behind it: it is not shown meanwhile.
    expect(await b.inputValue(NOTE)).toBe('')
    answered('firstleft')
    await b.waitForFunction(PERSIST('saved to server'))
    await sleep(1000)
    expect(onDisk('firstleft').choices.why?.note).toBe('third, typed later in tab b')
    await expect.poll(() => b.inputValue(NOTE)).toBe('third, typed later in tab b')
    await ctx.close()
  })

  test('a page whose first read fails sends a kept edit once, also after a reload while still away', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'firstsent')
    await unanswered(ctx, 'firstsent')
    await page.fill(NOTE, 'typed offline here')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    const next = await open(ctx, 'firstsent')
    await next.waitForFunction(OFFLINE)
    await sleep(2500)
    await next.reload()
    await next.waitForFunction(OFFLINE)
    expect(await next.inputValue(NOTE)).toBe('typed offline here')
    answered('firstsent')
    await until(() => onDisk('firstsent').choices.why?.note === 'typed offline here')
    await next.waitForFunction(PERSIST('saved to server'))
    expect(
      await next.evaluate<string[]>(
        `Object.keys(localStorage).filter((k) => k.startsWith('parley:answers:firstsent'))`,
      ),
    ).toEqual([])
    await ctx.close()
  })

  const given = (note: string, at: string) => ({ why: { selected: [], note, at } })
  const seed = (id: string, choices = {}) =>
    writeFileSync(file(id), JSON.stringify({ ...emptyAnswers(id), updated: SENT, choices }))

  test('an edit typed on a page that never reached the server survives a reload, over an earlier answer', async () => {
    test.setTimeout(60_000)
    seed('blind', given('on the server before', SENT))
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'blind')
    const page = await open(ctx, 'blind')
    await page.waitForFunction(OFFLINE)
    await page.fill(NOTE, 'typed while away')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.reload()
    await page.waitForFunction(OFFLINE)
    expect(await page.inputValue(NOTE)).toBe('typed while away')
    // Away from the page first, or its own retry could send the edit before the reload.
    await page.goto('about:blank')
    answered('blind')
    await page.goto(`http://127.0.0.1:${port}/d/blind`)
    await page.waitForFunction(NOTICE(KEPT))
    await until(() => onDisk('blind').choices.why?.note === 'typed while away')
    expect(await page.inputValue(NOTE)).toBe('typed while away')
    await ctx.close()
  })

  test('an edit typed on a page that never reached the server gives way to an answer given after it', async () => {
    test.setTimeout(60_000)
    seed('blindlate', given('on the server before', SENT))
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'blindlate')
    const page = await open(ctx, 'blindlate')
    await page.waitForFunction(OFFLINE)
    await page.fill(NOTE, 'typed while away')
    await page.fill(HOW_NOTE, 'also typed while away')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    await sleep(1000)
    const other = await browser!.newContext()
    const there = await ready(other, 'blindlate')
    await there.fill(NOTE, 'typed later elsewhere')
    await until(() => onDisk('blindlate').choices.why?.note === 'typed later elsewhere')
    await other.close()
    answered('blindlate')
    const next = await open(ctx, 'blindlate')
    await next.waitForFunction(NOTICE('except where the answer has changed since'))
    await until(() => onDisk('blindlate').choices.how?.ask === 'also typed while away')
    expect(onDisk('blindlate').choices.why?.note).toBe('typed later elsewhere')
    await ctx.close()
  })

  test('with no room in this browser, a kept edit that was sent is not sent again over a later one', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'blindfull')
    await unanswered(ctx, 'blindfull')
    await page.fill(NOTE, 'typed offline here')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    const next = await open(ctx, 'blindfull')
    await next.waitForFunction(OFFLINE)
    await next.evaluate(`Storage.prototype.setItem = () => { throw new Error('full') }`)
    answered('blindfull')
    await until(() => onDisk('blindfull').choices.why?.note === 'typed offline here')
    await next.waitForFunction(PERSIST('saved to server'))
    expect(
      await next.evaluate<string[]>(
        `Object.keys(localStorage).filter((k) => k.startsWith('parley:answers:blindfull'))`,
      ),
    ).toEqual([])
    await ctx.close()
  })

  test('a page does not send its edits to a server of another folder on the same port', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'blindport')
    const page = await open(ctx, 'blindport')
    await page.waitForFunction(OFFLINE)
    await page.fill(NOTE, 'typed while away')
    await page.waitForFunction(PERSIST('saved in this browser'))
    let asked = 0
    let other = true
    const sent: string[] = []
    // The newest route goes first.
    await ctx.route('**/a/blindport', (r) => {
      if (!other) return r.continue()
      if (r.request().method() !== 'GET') sent.push(r.request().method())
      else asked++
      return r.fulfill({
        status: 200,
        headers: { etag: '"1"', 'parley-folder': 'another', 'parley-seq': '0', 'parley-log': 'x' },
        body: JSON.stringify(emptyAnswers('blindport')),
      })
    })
    await until(() => asked > 1)
    expect(sent).toEqual([])
    expect(await page.evaluate<boolean>(OFFLINE)).toBe(true)
    other = false
    await until(() => onDisk('blindport').choices.why?.note === 'typed while away')
    await ctx.close()
  })

  test('an edit made before a later answer elsewhere gives way to it, however long its page kept trying', async () => {
    test.setTimeout(60_000)
    // Both questions have an answer already. Only the one given after the edit stands.
    seed('blindretry', {
      why: { selected: [], note: 'why before', at: SENT },
      how: { selected: [], ask: 'how before', at: SENT },
    })
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'blindretry')
    const page = await open(ctx, 'blindretry')
    await page.waitForFunction(OFFLINE)
    await page.fill(NOTE, 'typed first')
    await page.fill(HOW_NOTE, 'typed first too')
    await page.waitForFunction(`Number(document.querySelector('#persist').dataset.pushes) > 0`)
    await sleep(500)
    const other = await browser!.newContext()
    const there = await ready(other, 'blindretry')
    await there.fill(NOTE, 'typed later elsewhere')
    await until(() => onDisk('blindretry').choices.why?.note === 'typed later elsewhere')
    await other.close()
    // The page fails again after that, and writes its copy again.
    const pushes = `Number(document.querySelector('#persist').dataset.pushes)`
    const before = await page.evaluate<number>(pushes)
    await page.waitForFunction(`${pushes} > ${before}`)
    await page.close()
    answered('blindretry')
    const next = await open(ctx, 'blindretry')
    await next.waitForFunction(NOTICE('except where the answer has changed since'))
    await until(() => onDisk('blindretry').choices.how?.ask === 'typed first too')
    expect(onDisk('blindretry').choices.why?.note).toBe('typed later elsewhere')
    expect(await next.inputValue(NOTE)).toBe('typed later elsewhere')
    await ctx.close()
  })

  const TYPED = 'Did not send some of what you typed while the server was away'

  test('what is typed on an open page before it reaches the server gives way to a later answer', async () => {
    test.setTimeout(60_000)
    seed('blindpage', { how: { selected: [], ask: 'how before', at: SENT } })
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'blindpage')
    const page = await open(ctx, 'blindpage')
    await page.waitForFunction(OFFLINE)
    await page.fill(NOTE, 'typed first')
    await page.fill(HOW_NOTE, 'typed over an earlier one')
    await sleep(500)
    const other = await browser!.newContext()
    const there = await ready(other, 'blindpage')
    await there.fill(NOTE, 'typed later elsewhere')
    await until(() => onDisk('blindpage').choices.why?.note === 'typed later elsewhere')
    await other.close()
    answered('blindpage')
    await page.waitForFunction(PERSIST('saved to server'))
    await page.waitForFunction(NOTICE(TYPED))
    await until(() => onDisk('blindpage').choices.how?.ask === 'typed over an earlier one')
    expect(onDisk('blindpage').choices.why?.note).toBe('typed later elsewhere')
    await expect.poll(() => page.inputValue(NOTE)).toBe('typed later elsewhere')
    await ctx.close()
  })

  test("of two tabs that never reached the server, the later answer is sent, also a closed tab's", async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'blindtabs')
    const a = await open(ctx, 'blindtabs')
    const b = await open(ctx, 'blindtabs')
    await a.waitForFunction(OFFLINE)
    await b.waitForFunction(OFFLINE)
    await a.fill(NOTE, 'typed first in a')
    await sleep(500)
    await b.fill(NOTE, 'typed later in b')
    await b.waitForFunction(
      `Object.values(localStorage).some((v) => v.includes('typed later in b'))`,
    )
    await b.close()
    answered('blindtabs')
    await a.waitForFunction(PERSIST('saved to server'))
    await a.waitForFunction(NOTICE(TYPED))
    expect(onDisk('blindtabs').choices.why?.note).toBe('typed later in b')
    // A field in use is never rewritten: the words that were not sent are still there to copy.
    expect(await a.inputValue(NOTE)).toBe('typed first in a')
    await ctx.close()
  })

  test('an answer written between the first read and the save is not written over by a kept edit', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'blindraced')
    await unanswered(ctx, 'blindraced')
    await page.fill(NOTE, 'typed offline here')
    await page.fill(HOW_NOTE, 'also typed offline')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    let raced = 0
    await ctx.route('**/a/blindraced', (r) => {
      if (gone.has('blindraced')) return r.abort()
      if (r.request().method() === 'PUT' && raced++ === 0)
        seed('blindraced', given('written meanwhile', new Date().toISOString()))
      return r.continue()
    })
    const next = await open(ctx, 'blindraced')
    await next.waitForFunction(OFFLINE)
    answered('blindraced')
    await until(() => onDisk('blindraced').choices.how?.ask === 'also typed offline')
    expect(raced).toBe(2)
    expect(onDisk('blindraced').choices.why?.note).toBe('written meanwhile')
    await expect.poll(() => next.inputValue(NOTE)).toBe('written meanwhile')
    await ctx.close()
  })

  test('an edit lost on leaving is sent, also when an answer is written just before its save', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'leftraced')
    let raced = 0
    let left = false
    await ctx.route('**/a/leftraced', (r) => {
      const put = r.request().method() === 'PUT'
      if (gone.has('leftraced') || (put && !left)) return r.abort()
      if (put && raced++ === 0)
        seed('leftraced', { how: { selected: [], ask: 'written meanwhile', at: SENT } })
      return r.continue()
    })
    await page.fill(NOTE, 'typed just before leaving')
    await page.goto('about:blank')
    gone.add('leftraced')
    left = true
    const next = await open(ctx, 'leftraced')
    await next.waitForFunction(OFFLINE)
    expect(await next.evaluate<string>(`JSON.stringify(localStorage)`)).toMatch(
      /left[^a-z]+true.*typed just before leaving|typed just before leaving.*left[^a-z]+true/,
    )
    answered('leftraced')
    await until(() => onDisk('leftraced').choices.why?.note === 'typed just before leaving')
    expect(raced).toBe(2)
    expect(onDisk('leftraced').choices.how?.ask).toBe('written meanwhile')
    await ctx.close()
  })

  test('a file with an entry that is no comment keeps no edit back, once it is repaired', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'blindnull')
    await unanswered(ctx, 'blindnull')
    await page.fill(NOTE, 'typed offline here')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    const broken = { ...emptyAnswers('blindnull'), updated: SENT, comments: [null] }
    writeFileSync(file('blindnull'), JSON.stringify(broken))
    const next = await open(ctx, 'blindnull')
    await next.waitForFunction(OFFLINE)
    answered('blindnull')
    await next.waitForFunction(
      `document.querySelector('#persist').textContent.includes('is broken')`,
    )
    await next.fill(HOW_NOTE, 'typed while broken')
    await sleep(500)
    writeFileSync(file('blindnull'), JSON.stringify({ ...broken, comments: [COMMENT] }))
    await until(() => onDisk('blindnull').choices.how?.ask === 'typed while broken')
    expect(onDisk('blindnull').choices.why?.note).toBe('typed offline here')
    expect(onDisk('blindnull').comments.map((c) => c.id)).toEqual(['c1'])
    await ctx.close()
  })

  test('an edit of an answer cleared elsewhere meanwhile does not bring it back', async () => {
    test.setTimeout(60_000)
    seed('blindcleared', given('on the server before', SENT))
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'blindcleared')
    await unanswered(ctx, 'blindcleared')
    await page.fill(NOTE, 'edited offline')
    await page.fill(HOW_NOTE, 'typed offline here')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    const next = await open(ctx, 'blindcleared')
    await next.waitForFunction(OFFLINE)
    expect(await next.inputValue(NOTE)).toBe('edited offline')
    await next.fill(NOTE, 'edited again while away')
    await sleep(500)
    seed('blindcleared')
    answered('blindcleared')
    await until(() => onDisk('blindcleared').choices.how?.ask === 'typed offline here')
    await next.waitForFunction(NOTICE(TYPED))
    expect(onDisk('blindcleared').choices.why).toBeUndefined()
    await ctx.close()
  })

  test('a comment removed elsewhere stays removed when a page that was away had edited it', async () => {
    test.setTimeout(60_000)
    const draft = { id: 'c1', node: 'intro', text: 'before', at: SENT }
    const base = { ...emptyAnswers('blindremoved'), updated: SENT, comments: [draft] }
    const mine = {
      ...base,
      updated: new Date().toISOString(),
      comments: [
        { ...draft, text: 'edited while away' },
        { id: 'c2', node: 'intro', text: 'new while away', at: new Date().toISOString() },
      ],
    }
    seed('blindremoved')
    const ctx = await browser!.newContext()
    // The copy such a page keeps, laid over a server that no longer has the comment.
    const copy = { answers: mine, base, version: null, left: false, blind: true, kept: Date.now() }
    await ctx.addInitScript(
      `if (!sessionStorage.once) { sessionStorage.once = 1; localStorage.setItem('parley:answers:blindremoved:x', ${JSON.stringify(JSON.stringify(copy))}) }`,
    )
    await open(ctx, 'blindremoved')
    await until(() => onDisk('blindremoved').comments.length > 0)
    expect(onDisk('blindremoved').comments.map((c) => c.id)).toEqual(['c2'])
    await ctx.close()
  })

  /** A context whose saves of id fail once \`lost\` is set, after a page that kept an edit and closed. */
  const withKept = async (id: string) => {
    const ctx = await browser!.newContext()
    const page = await ready(ctx, id)
    await unanswered(ctx, id)
    await page.fill(NOTE, 'from the visit before')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close()
    const saves = { lost: true, tried: 0 }
    await ctx.route(`**/a/${id}`, (r) => {
      if (gone.has(id)) return r.abort()
      if (r.request().method() !== 'PUT' || !saves.lost) return r.continue()
      saves.tried++
      return r.abort()
    })
    return { ctx, saves }
  }

  test('an edit over a kept one is the one sent, when the save after the first read failed', async () => {
    test.setTimeout(60_000)
    const { ctx, saves } = await withKept('takenedit')
    const page = await open(ctx, 'takenedit')
    await page.waitForFunction(OFFLINE)
    answered('takenedit')
    await until(() => saves.tried > 0)
    await page.waitForFunction(PERSIST('saved in this browser'))
    const pushes = `Number(document.querySelector('#persist').dataset.pushes)`
    const before = await page.evaluate<number>(pushes)
    await page.fill(NOTE, 'changed since')
    await page.waitForFunction(`${pushes} > ${before}`)
    await page.waitForFunction(
      `Object.values(localStorage).some((v) => v.includes('changed since'))`,
    )
    await sleep(300)
    await page.close()
    saves.lost = false
    const next = await ready(ctx, 'takenedit')
    await until(() => onDisk('takenedit').choices.why?.note === 'changed since')
    expect(await next.inputValue(NOTE)).toBe('changed since')
    await ctx.close()
  })

  test("a page that sends another tab's kept edit leaves what that tab kept since", async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'takentab')
    const b = await open(ctx, 'takentab')
    await b.waitForFunction(OFFLINE)
    await b.fill(NOTE, 'kept by b')
    await b.waitForFunction(`Number(document.querySelector('#persist').dataset.pushes) > 0`)
    // Tab a reads the server's answers, and its save is held while b keeps more and closes.
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    let out = false
    let reads = 0
    const a = cspSafe(await ctx.newPage())
    await a.route('**/a/takentab', async (r) => {
      if (r.request().method() === 'GET' && reads++ === 0) return r.abort()
      if (r.request().method() === 'PUT') {
        out = true
        await held
      }
      return r.continue()
    })
    await a.goto(`http://127.0.0.1:${port}/d/takentab`)
    await until(() => out)
    await b.fill(HOW_NOTE, 'kept by b later')
    await b.waitForFunction(
      `Object.values(localStorage).some((v) => v.includes('kept by b later'))`,
    )
    await b.close()
    release()
    await until(() => onDisk('takentab').choices.why?.note === 'kept by b')
    await a.waitForFunction(PERSIST('saved to server'))
    answered('takentab')
    await ready(ctx, 'takentab')
    await until(() => onDisk('takentab').choices.how?.ask === 'kept by b later')
    await ctx.close()
  })

  test('an untouched page keeps nothing while away, and names a broken answers file once the server is back', async () => {
    test.setTimeout(60_000)
    writeFileSync(file('blindidle'), '{ "half": ')
    const ctx = await browser!.newContext()
    await unanswered(ctx, 'blindidle')
    const page = await open(ctx, 'blindidle')
    await page.waitForFunction(OFFLINE)
    await page.evaluate(`Storage.prototype.setItem = () => { throw new Error('full') }`)
    await sleep(2500)
    expect(
      await page.evaluate<string>(`document.querySelector('#persist').className`),
    ).not.toContain('lost')
    expect(
      await page.evaluate<string[]>(
        `Object.keys(localStorage).filter((k) => k.startsWith('parley:answers:blindidle'))`,
      ),
    ).toEqual([])
    answered('blindidle')
    await page.waitForFunction(BROKEN_PILL('it is not JSON'))
    // The server answers: the file is what is wrong, not the connection.
    await page.waitForFunction(`!(${OFFLINE})`)
    seed('blindidle', given('repaired', SENT))
    await page.waitForFunction(PERSIST('saved to server'))
    await expect.poll(() => page.inputValue(NOTE)).toBe('repaired')
    await ctx.close()
  })

  test('a verdict given just before closing stays reopened after the agent reopens', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'reopened')
    await pressIn(page, '#finish')
    await page.click('#finish-changes')
    await page.close({ runBeforeUnload: true })
    await until(() => onDisk('reopened').verdict === 'changes-requested')
    await change('reopened', { op: 'new-round' })
    await until(() => onDisk('reopened').verdict === 'reviewing')
    const next = await ready(ctx, 'reopened')
    await sleep(1000)
    expect(onDisk('reopened').verdict).toBe('reviewing')
    expect(onDisk('reopened').finished).toBeUndefined()
    expect(await next.evaluate<boolean>(NOTICE(KEPT))).toBe(false)
    await ctx.close()
  })

  test('a reload made mid-edit neither saves again nor shows the notice', async () => {
    test.setTimeout(120_000)
    seenAll('reloads')
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'reloads')
    for (let i = 0; i < 5; i++) {
      await page.fill(NOTE, `edit ${i}`)
      await page.reload()
      await page.waitForFunction(PERSIST('saved to server'))
      await showQuestions(page)
      await until(() => onDisk('reloads').choices.why?.note === `edit ${i}`)
      await sleep(700)
      expect(await page.evaluate<boolean>(NOTICE(KEPT))).toBe(false)
      expect(
        await page.evaluate<string | undefined>(
          `document.querySelector('#persist').dataset.started`,
        ),
      ).toBeUndefined()
    }
    await ctx.close()
  })

  test('two tabs offline keep their own copies, and the next load sends both', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    const one = await ready(ctx, 'twooffline')
    const two = await ready(ctx, 'twooffline')
    await server.close()
    await one.fill(NOTE, 'from tab one')
    await one.waitForFunction(PERSIST('saved in this browser'))
    await two.check(HOW_A)
    await two.waitForFunction(PERSIST('saved in this browser'))
    await one.close({ runBeforeUnload: true })
    await two.close({ runBeforeUnload: true })
    await start()
    await ready(ctx, 'twooffline')
    await until(() => {
      const d = onDisk('twooffline')
      return d.choices.why?.note === 'from tab one' && d.choices.how?.selected[0] === 'a'
    })
    await ctx.close()
  })

  test('a browser with no room says the edit is not saved, and saves it when the server is back', async () => {
    test.setTimeout(60_000)
    const ctx = await browser!.newContext()
    await ctx.addInitScript(
      `Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError') }`,
    )
    const page = await ready(ctx, 'quota')
    await server.close()
    await page.fill(NOTE, 'nowhere to keep it')
    await page.waitForFunction(PERSIST('not saved'))
    await page.waitForFunction(NOTICE('Not saved'))
    expect(await page.evaluate<string>(`document.querySelector('#persist').className`)).toBe(
      'pill lost',
    )
    await page.waitForFunction(BAR_SAYS('not saved'))
    await start()
    await until(() => onDisk('quota').choices.why?.note === 'nowhere to keep it', 30000)
    await page.waitForFunction(PERSIST('saved to server'))
    await page.waitForFunction(BAR_SAYS(''))
    await ctx.close()
  })

  test('a copy in the old format is dropped, not laid over the server', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      file('legacy'),
      JSON.stringify({ ...emptyAnswers('legacy'), comments: [COMMENT] }),
    )
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'legacy')
    await page.evaluate(
      `localStorage.setItem('parley:answers:legacy', JSON.stringify({ doc: 'legacy', updated: '2999-01-01T00:00:00.000Z', verdict: 'reviewing', comments: [], choices: { why: { selected: [], note: 'old', at: '' } } }))`,
    )
    await page.reload()
    await page.waitForFunction(PERSIST('saved to server'))
    await sleep(700)
    expect(onDisk('legacy').comments.map((c) => c.id)).toEqual(['c1'])
    expect(onDisk('legacy').choices.why).toBeUndefined()
    expect(
      await page.evaluate<string | null>(`localStorage.getItem('parley:answers:legacy')`),
    ).toBeNull()
    await ctx.close()
  })

  test('an agent reply on the same question keeps an edit made offline, and the notice says it was sent', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      file('replied'),
      JSON.stringify({
        ...emptyAnswers('replied'),
        choices: { why: { selected: [], note: 'draft', at: SENT, sent: SENT } },
      }),
    )
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'replied')
    await server.close()
    await page.fill(NOTE, 'draft, finished offline')
    await page.waitForFunction(PERSIST('saved in this browser'))
    await page.close({ runBeforeUnload: true })
    await start()
    await reply('replied', 'why', 'agent answer')
    const next = await ready(ctx, 'replied')
    await until(() => onDisk('replied').choices.why?.note === 'draft, finished offline')
    expect(onDisk('replied').choices.why!.replies?.map((m) => m.text)).toEqual(['agent answer'])
    await next.waitForFunction(NOTICE(KEPT))
    expect(await next.evaluate<boolean>(NOTICE('except'))).toBe(false)
    await ctx.close()
  })

  test('an edit closed on just after an agent write is sent on the next load', async () => {
    test.setTimeout(60_000)
    seenAll('heard')
    writeFileSync(file('heard'), JSON.stringify({ ...onDisk('heard'), comments: [COMMENT] }))
    const ctx = await browser!.newContext()
    // Count the stream's events, to close only once the agent's write has been heard.
    await ctx.addInitScript(`(() => { const ES = window.EventSource; window.__heard = 0;
      window.EventSource = function (u) { const es = new ES(u); es.addEventListener('message', () => window.__heard++); return es; };
      window.EventSource.prototype = ES.prototype; window.EventSource.CLOSED = ES.CLOSED; })()`)
    const page = await ready(ctx, 'heard')
    await sleep(300)
    // Keep typing, each key inside the save delay, until the agent's reply has been heard.
    await page.fill(NOTE, 'typed just before closing')
    await reply('heard', 'c1', 'agent answer')
    for (let i = 0; !(await page.evaluate<number>('window.__heard')); i++) {
      if (i > 100) throw new Error('the reply was not heard')
      await page.fill(NOTE, `typed just before closing ${i}`)
    }
    const typed = await page.inputValue(NOTE)
    await page.close({ runBeforeUnload: true })
    await sleep(500)
    // The keepalive save was based on the answers before the reply, so the server refused it.
    expect(onDisk('heard').choices.why).toBeUndefined()
    await ready(ctx, 'heard')
    await until(() => onDisk('heard').choices.why?.note === typed)
    expect(onDisk('heard').comments[0]!.replies?.map((m) => m.text)).toEqual(['agent answer'])
    await ctx.close()
  })

  test('keys typed while a save is out, then closed on, are sent on the next load', async () => {
    test.setTimeout(60_000)
    seenAll('inflight')
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'inflight')
    // Past the re-read that follows the event for the file this test wrote.
    await sleep(500)
    let held: Route | undefined
    let puts = 0
    let closed = false
    await ctx.route('**/a/inflight', (r) => {
      if (r.request().method() !== 'PUT' || closed) return r.continue()
      // The first save is held; the keepalive save on closing is lost.
      if (puts++ === 0) held = r
      else return r.abort()
    })
    await page.fill(NOTE, 'first')
    await until(() => held !== undefined)
    await page.fill(NOTE, 'first and more')
    await page.close({ runBeforeUnload: true })
    closed = true
    // The held save lands after the page is gone. A request held past its page's close is not
    // reliably sent on, so the test sends its body.
    const url = `http://127.0.0.1:${port}/a/inflight`
    // The browser may send the held request itself on close; then this PUT gets a 409 and the
    // body is already on disk. Retry once, then check the disk.
    const send = async () => {
      const etag = (await fetch(url)).headers.get('etag')!
      return fetch(url, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': etag },
        body: held!.request().postData()!,
      })
    }
    let put = await send()
    if (put.status === 409) put = await send()
    expect([200, 409]).toContain(put.status)
    await until(() => onDisk('inflight').choices.why?.note === 'first')
    await ready(ctx, 'inflight')
    await until(() => onDisk('inflight').choices.why?.note === 'first and more')
    await ctx.close()
  })

  /**
   * From now on `page` hears nothing back from a save. With `arrive` its first one reaches the
   * server; every other is lost. In the page, since the browser may send on a request that a route
   * holds when its page closes.
   */
  const muteSaves = (page: Page, arrive: boolean) =>
    page.evaluate(`(() => {
      const real = window.fetch; window.__saves = 0;
      window.fetch = (url, init) => {
        if (!init || init.method !== 'PUT') return real(url, init);
        if (window.__saves++ === 0 && ${arrive}) real(url, init);
        return new Promise(() => {});
      };
    })()`)

  test('an edit whose save was lost while the tab closed is sent on the next visit', async () => {
    test.setTimeout(60_000)
    seenAll('lostsave')
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'lostsave')
    await sleep(500)
    await muteSaves(page, false)
    await page.fill(NOTE, 'typed just before closing')
    await page.waitForFunction('window.__saves > 0')
    await page.close({ runBeforeUnload: true })
    expect(onDisk('lostsave').choices.why).toBeUndefined()
    const next = await ready(ctx, 'lostsave')
    await next.waitForFunction(NOTICE(KEPT))
    await until(() => onDisk('lostsave').choices.why?.note === 'typed just before closing')
    expect(await next.inputValue(NOTE)).toBe('typed just before closing')
    await ctx.close()
  })

  for (const [id, later] of [
    ['landedlater', 'typed later elsewhere'],
    // Back to what the save was based on: only the change log shows that the save arrived.
    ['landedsave', ''],
  ] as const)
    test(`a save that arrived while the tab closed does not undo a later ${later ? 'edit' : 'removal'}`, async () => {
      test.setTimeout(60_000)
      seenAll(id)
      const ctx = await browser!.newContext()
      const page = await ready(ctx, id)
      await sleep(500)
      await muteSaves(page, true)
      await page.fill(NOTE, 'typed just before closing')
      await until(() => onDisk(id).choices.why?.note === 'typed just before closing')
      await page.close({ runBeforeUnload: true })
      const other = await browser!.newContext()
      const there = await ready(other, id)
      await there.fill(NOTE, later)
      await until(() => (onDisk(id).choices.why?.note ?? '') === later)
      await other.close()
      const before = readFileSync(file(id), 'utf8')
      const next = await ready(ctx, id)
      await sleep(1000)
      expect(readFileSync(file(id), 'utf8')).toBe(before)
      expect(await next.inputValue(NOTE)).toBe(later)
      await ctx.close()
    })

  test('an edit that only the save made on leaving stored does not come back once removed elsewhere', async () => {
    test.setTimeout(60_000)
    seenAll('leftlanded')
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'leftlanded')
    await sleep(500)
    // The save that is out is lost; the one sent on leaving arrives.
    await page.evaluate(`(() => {
      const real = window.fetch; window.__saves = 0;
      window.fetch = (url, init) =>
        init && init.method === 'PUT' && window.__saves++ === 0 ? new Promise(() => {}) : real(url, init);
    })()`)
    await page.fill(NOTE, 'typed just before closing')
    await page.waitForFunction('window.__saves > 0')
    await page.close({ runBeforeUnload: true })
    await until(() => onDisk('leftlanded').choices.why?.note === 'typed just before closing')
    const other = await browser!.newContext()
    const there = await ready(other, 'leftlanded')
    await there.fill(NOTE, '')
    await until(() => !onDisk('leftlanded').choices.why?.note)
    await other.close()
    const next = await ready(ctx, 'leftlanded')
    await sleep(1000)
    expect(onDisk('leftlanded').choices.why?.note ?? '').toBe('')
    expect(await next.inputValue(NOTE)).toBe('')
    await ctx.close()
  })

  /** What a page keeps in this browser: `note` typed over the answers in `body`. */
  const keptCopy = (body: Answers, note: string, over: object) =>
    JSON.stringify({
      answers: { ...body, choices: { ...body.choices, ...given(note, SENT) } },
      base: body,
      left: false,
      blind: false,
      kept: Date.now(),
      ...over,
    })
  /** Where the server is for `id`, as a page keeps it. */
  const at = async (id: string) => {
    const r = await fetch(`http://127.0.0.1:${port}/a/${id}`)
    return {
      version: r.headers.get('etag'),
      seq: Number(r.headers.get('parley-seq')),
      logId: r.headers.get('parley-log'),
      folder: r.headers.get('parley-folder'),
    }
  }

  test('an edit left just as the answers file broke is sent once the file is repaired', async () => {
    test.setTimeout(60_000)
    seenAll('leftbroken')
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'leftbroken')
    const body = onDisk('leftbroken')
    // Its save on leaving was refused: the file was broken by then.
    const copy = keptCopy(body, 'typed before leaving', {
      ...(await at('leftbroken')),
      left: true,
      leave: 'refused-save',
    })
    await page.evaluate(
      `localStorage.setItem('parley:answers:leftbroken:gone', ${JSON.stringify(copy)})`,
    )
    const how = { selected: 'x', at: SENT }
    writeFileSync(file('leftbroken'), JSON.stringify({ ...body, choices: { how } }))
    await page.reload()
    await page.waitForFunction(
      `document.querySelector('#persist').textContent.includes('is broken')`,
    )
    expect(await page.inputValue(NOTE)).toBe('typed before leaving')
    writeFileSync(file('leftbroken'), JSON.stringify(body))
    await until(() => onDisk('leftbroken').choices.why?.note === 'typed before leaving')
    await ctx.close()
  })

  test('while a load asks after a kept save, what is typed stays, and so does a copy written again', async () => {
    test.setTimeout(60_000)
    seenAll('typedearly')
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'typedearly')
    // An answer the page does not show until the load is done.
    const body = { ...onDisk('typedearly'), choices: { how: { selected: ['a'], at: SENT } } }
    writeFileSync(file('typedearly'), JSON.stringify(body))
    const where = await at('typedearly')
    const key = 'parley:answers:typedearly:other'
    const copy = (note: string) => keptCopy(body, note, { ...where, sent: body, cid: 'lost-save' })
    await page.evaluate(`localStorage.setItem('${key}', ${JSON.stringify(copy('first'))})`)
    // Another writer since, so the version alone does not tell.
    writeFileSync(file('typedearly'), JSON.stringify({ ...body, summary: 'elsewhere' }))
    let asked: Route | undefined
    await ctx.route('**/log/typedearly*', (r) => {
      if (asked) return r.continue()
      asked = r
    })
    await page.reload()
    await until(() => asked !== undefined)
    await showQuestions(page)
    await page.fill(HOW_NOTE, 'typed while loading')
    await sleep(400)
    const newer = copy('typed again in the other tab')
    await page.evaluate(`localStorage.setItem('${key}', ${JSON.stringify(newer)})`)
    await asked!.continue()
    await until(() => {
      const c = onDisk('typedearly').choices
      return c.how?.note === 'typed while loading' && c.why?.note === 'first'
    })
    expect(onDisk('typedearly').summary).toBe('elsewhere')
    expect(onDisk('typedearly').choices.how).toMatchObject({ selected: ['a'] })
    expect(onDisk('typedearly').choices.how?.ask).toBeUndefined()
    expect(await page.isChecked(HOW_A)).toBe(true)
    expect(await page.evaluate<string>(`localStorage.getItem('${key}')`)).toBe(newer)
    await ctx.close()
  })

  /** Answers the server refuses to save over: `selected` is text where a list belongs. */
  const misshapen = (id: string) => ({
    ...emptyAnswers(id),
    updated: SENT,
    summary: 'old summary',
    choices: {
      why: { selected: 'x', note: 'old', at: SENT },
      how: { selected: ['a'], at: SENT },
    },
  })
  const repair = (id: string) =>
    writeFileSync(
      file(id),
      JSON.stringify({
        ...misshapen(id),
        summary: 'new summary',
        choices: given('repaired', SENT),
      }),
    )

  test('a broken answers file repaired while the page is open stays as repaired, and shows', async () => {
    test.setTimeout(60_000)
    writeFileSync(file('repairopen'), JSON.stringify(misshapen('repairopen')))
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'repairopen')
    await page.waitForFunction(
      `document.querySelector('#persist').textContent.includes('is broken')`,
    )
    repair('repairopen')
    await page.waitForFunction(PERSIST('saved to server'))
    await expect.poll(() => page.inputValue(NOTE)).toBe('repaired')
    await sleep(1000)
    const now = onDisk('repairopen')
    expect(now.summary).toBe('new summary')
    expect(now.choices.why).toMatchObject({ selected: [], note: 'repaired' })
    expect(now.choices.why?.history).toBeUndefined()
    expect(now.choices.how).toBeUndefined()
    expect(await page.isChecked(HOW_A)).toBe(false)
    await ctx.close()
  })

  test('an edit made while the answers file was broken goes over the repair, and nothing else does', async () => {
    test.setTimeout(60_000)
    writeFileSync(file('repairedit'), JSON.stringify(misshapen('repairedit')))
    const ctx = await browser!.newContext()
    const first = await open(ctx, 'repairedit')
    await first.waitForFunction(
      `document.querySelector('#persist').textContent.includes('is broken')`,
    )
    await first.fill(HOW_NOTE, 'typed while broken')
    await sleep(500)
    // Also from a copy this browser kept: the page is loaded again before the repair.
    await first.reload()
    await first.waitForFunction(
      `document.querySelector('#persist').textContent.includes('is broken')`,
    )
    expect(await first.inputValue(HOW_NOTE)).toBe('typed while broken')
    repair('repairedit')
    await until(() => onDisk('repairedit').choices.how?.note === 'typed while broken')
    await expect.poll(() => first.inputValue(NOTE)).toBe('repaired')
    expect(onDisk('repairedit').summary).toBe('new summary')
    expect(onDisk('repairedit').choices.why?.note).toBe('repaired')
    await ctx.close()
  })

  test('a copy from another folder on the same port is left alone, and an old copy is removed', async () => {
    test.setTimeout(60_000)
    seenAll('folders')
    const ctx = await browser!.newContext()
    const page = await ready(ctx, 'folders')
    const copy = (folder: string, kept: number) =>
      JSON.stringify({
        answers: {
          ...emptyAnswers('folders'),
          choices: { why: { selected: [], note: folder, at: SENT } },
        },
        base: emptyAnswers('folders'),
        version: null,
        folder,
        left: false,
        kept,
      })
    await page.evaluate(`(() => {
      localStorage.setItem('parley:answers:folders:other', ${JSON.stringify(copy('another folder', Date.now()))});
      localStorage.setItem('parley:answers:gone:old', ${JSON.stringify(copy('old', Date.now() - 30 * 864e5))});
    })()`)
    await page.reload()
    await page.waitForFunction(PERSIST('saved to server'))
    await sleep(700)
    expect(onDisk('folders').choices.why).toBeUndefined()
    expect(
      await page.evaluate<string[]>(
        `Object.keys(localStorage).filter((k) => k.startsWith('parley:answers:')).sort()`,
      ),
    ).toEqual(['parley:answers:folders:other'])
    await ctx.close()
  })

  test('AC-2: seven open tabs each save an answer within one second', async () => {
    test.setTimeout(120_000)
    const ctx = await browser!.newContext()
    const pages: Page[] = []
    for (const id of TABS) {
      const page = cspSafe(await ctx.newPage())
      await page.goto(`http://127.0.0.1:${port}/d/${id}`, { timeout: 10000 })
      await showQuestions(page)
      await page.waitForFunction(PERSIST('saved to server'), undefined, { timeout: 10000 })
      pages.push(page)
    }
    for (const [i, page] of pages.entries()) {
      const id = TABS[i]!
      const t0 = Date.now()
      await page.fill(NOTE, `from tab ${i}`)
      await until(() => onDisk(id).choices.why?.note === `from tab ${i}`, 5000)
      expect(Date.now() - t0).toBeLessThan(1000)
    }
    // The tabs share one stream.
    expect(streams).toBe(1)
    await ctx.close()
  })

  test('AC-3: a hidden tab holds no stream and shows what changed within a second of being shown', async () => {
    test.setTimeout(60_000)
    await until(() => streams === 0)
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'hidden')
    await page.waitForFunction(PERSIST('saved to server'))
    await until(() => streams === 1)
    // The page's load read and the stream's first catch-up read (the log): wait for both to end,
    // or the second can return the reply below.
    await until(() => finished.filter((r) => /^GET \/(a|log)\/hidden/.test(r)).length >= 2, 15000)
    await setVisible(page, false)
    await until(() => streams === 0, 5000)
    await reply('hidden', 'c1', 'Changed while hidden.')
    await sleep(500)
    expect(await page.evaluate<boolean>(SHOWN('Changed while hidden.'))).toBe(false)
    await setVisible(page, true)
    const t0 = Date.now()
    await page.waitForFunction(SHOWN('Changed while hidden.'), undefined, { timeout: 5000 })
    expect(Date.now() - t0).toBeLessThan(1000)
    await until(() => streams === 1, 5000)
    await ctx.close()
  })

  test('AC-4: after /events answers 503 across a restart, the page reconnects and shows the next change', async () => {
    test.setTimeout(60_000)
    await until(() => streams === 0)
    const ctx = await browser!.newContext()
    const page = await open(ctx, 'refused')
    await page.waitForFunction(PERSIST('saved to server'))
    await until(() => streams === 1)
    // The server restarts; while it is away, something else on its port refuses the stream once.
    await server.close()
    let refused = 0
    const stand = createServer((req, res) => {
      if (req.url === '/events') refused++
      res.writeHead(503, { 'content-type': 'text/plain' })
      res.end('starting')
    })
    await new Promise<void>((r) => stand.listen(port, '127.0.0.1', r))
    await until(() => refused >= 1, 10000)
    await new Promise<void>((r) => stand.close(() => r()))
    await start()
    await until(() => streams === 1, 15000)
    await reply('refused', 'c1', 'After the restart.')
    await page.waitForFunction(SHOWN('After the restart.'), undefined, { timeout: 5000 })
    await ctx.close()
  })

  test('a tab hidden before its lock request is answered opens no stream until shown', async () => {
    test.setTimeout(60_000)
    await until(() => streams === 0)
    const ctx = await browser!.newContext()
    // Hold each lock request that asks only if the lock is free, until the test lets it go.
    await ctx.addInitScript(`(() => {
      const real = navigator.locks.request.bind(navigator.locks); let held = [];
      window.__go = () => { const h = held; held = []; h.forEach((f) => f()); };
      navigator.locks.request = (name, opts, cb) => opts && opts.ifAvailable
        ? new Promise((res, rej) => held.push(() => real(name, opts, cb).then(res, rej)))
        : real(name, opts, cb);
    })()`)
    const page = await ready(ctx, 'lockhidden')
    await setVisible(page, false)
    await page.evaluate('window.__go()')
    await sleep(1000)
    expect(streams).toBe(0)
    await setVisible(page, true)
    await page.evaluate('window.__go()')
    await until(() => streams === 1, 5000)
    await ctx.close()
  })

  test('the page for a broken document holds no stream and does not poll while hidden', async () => {
    test.setTimeout(60_000)
    await until(() => streams === 0)
    writeFileSync(join(dir, 'brokenhidden.json'), '{')
    try {
      const ctx = await browser!.newContext()
      await ctx.addInitScript(`(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      })()`)
      const page = await ctx.newPage()
      const seen = requests.length
      await page.goto(`http://127.0.0.1:${port}/d/brokenhidden`)
      await sleep(4000)
      expect(streams).toBe(0)
      expect(requests.slice(seen)).toEqual(['GET /d/brokenhidden'])
      await ctx.close()
    } finally {
      rmSync(join(dir, 'brokenhidden.json'))
    }
  })

  test('two tabs share one stream, and the other tab takes it over when the first closes', async () => {
    test.setTimeout(60_000)
    await until(() => streams === 0)
    const ctx = await browser!.newContext()
    const first = await open(ctx, 'handover')
    await first.waitForFunction(PERSIST('saved to server'))
    const second = await open(ctx, 'handover')
    await second.waitForFunction(PERSIST('saved to server'))
    await reply('handover', 'c1', 'Both tabs hear this.')
    await first.waitForFunction(SHOWN('Both tabs hear this.'), undefined, { timeout: 5000 })
    await second.waitForFunction(SHOWN('Both tabs hear this.'), undefined, { timeout: 5000 })
    expect(streams).toBe(1)
    await first.close()
    await until(() => streams === 1, 5000)
    await reply('handover', 'c1', 'Only the second tab is left.')
    await second.waitForFunction(SHOWN('Only the second tab is left.'), undefined, {
      timeout: 5000,
    })
    await ctx.close()
  })
})
