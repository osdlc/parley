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
}
interface Route {
  request(): { method(): string; postData(): string | null }
  abort(): Promise<void>
  continue(): Promise<void>
}
interface Context {
  newPage(): Promise<Page>
  close(): Promise<void>
  addInitScript(script: string): Promise<void>
  route(url: string, handler: (route: Route) => unknown): Promise<void>
  unroute(url: string): Promise<void>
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
    await ctx.route('**/a/copyonly', (r) =>
      r.request().method() === 'PUT' ? r.abort() : r.continue(),
    )
    await page.fill(NOTE, 'kept in this browser')
    await page.reload({ waitUntil: 'commit' })
    await ctx.unroute('**/a/copyonly')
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
