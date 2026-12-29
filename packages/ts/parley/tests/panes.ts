/**
 * Open the page's panes the way a reader does: the conversation from its button in the corner
 * island, on a named tab; the contents from the thumb; the status island from its bar. The browser
 * keeps the tab for later loads. The question forms live in the Questions tab.
 */
type Evaluates = { evaluate(expr: string): Promise<unknown> }

/** Open the conversation on a tab. */
export async function showTab(
  page: Evaluates,
  tab: 'threads' | 'questions' | 'doc',
): Promise<void> {
  await page.evaluate(
    `(() => { if (!document.body.classList.contains('right-open')) document.querySelector('#talk').click(); document.querySelector('#tab-${tab}').click() })()`,
  )
}

/** Open a thread from its row in the Threads list, with a real click. An open thread goes back to the list first. */
export async function openThread(
  page: Evaluates & { click(selector: string): Promise<unknown> },
  id: string,
): Promise<void> {
  await showTab(page, 'threads')
  await page.click(`#right [data-open-thread="${id}"]`)
}

/** Open a thread from its row and put the focus in its reply box: an opened thread is there to be read, so the focus is on Back. */
export async function replyIn(
  page: Evaluates & { click(selector: string): Promise<unknown> },
  id: string,
): Promise<void> {
  await openThread(page, id)
  await page.click('.thread-on .reply-form textarea')
}

export const showQuestions = (page: Evaluates): Promise<void> => showTab(page, 'questions')

/** Open or close a pane or a fold-out by its button, unless it is already so. */
async function press(page: Evaluates, button: string, on: boolean): Promise<void> {
  await page.evaluate(
    `(() => { const b = document.querySelector('${button}'); if ((b.getAttribute('aria-expanded') === 'true') !== ${on}) b.click() })()`,
  )
}

/** The contents, from the thumb. */
export const showContents = (page: Evaluates, on = true): Promise<void> => press(page, '#thumb', on)
/** The conversation, from the corner island's button. */
export const showConversation = (page: Evaluates, on = true): Promise<void> =>
  press(page, '#talk', on)
/** The status island's fold-out: the meter, the save state, Send and Finish review. */
export const showStatus = (page: Evaluates, on = true): Promise<void> =>
  press(page, '#island-bar', on)
/** The corner island's fold-out: style, appearance and the tools. */
export const showTools = (page: Evaluates, on = true): Promise<void> =>
  press(page, '#corner-btn', on)

/**
 * Press a control that lives in a fold-out (Settings and Search in the corner island; Finish
 * review, Send, Export and the reply counts in the status island), opening the fold-out first. Both
 * are real clicks: a control that is covered, disabled or off the screen fails the spec.
 */
export async function pressIn(
  page: Evaluates & { click(selector: string): Promise<unknown> },
  selector: string,
): Promise<void> {
  const button = await page.evaluate(
    `(() => { const more = document.querySelector('${selector}').closest('#island-more, #corner-more'); return more && more.hidden ? (more.id === 'island-more' ? '#island-bar' : '#corner-btn') : '' })()`,
  )
  if (button) await page.click(button as string)
  await page.click(selector)
}

/** Selects words with the mouse: a drag along the first line of what `selector` finds. */
export async function dragOver(
  page: Evaluates & {
    mouse: {
      move(x: number, y: number, o?: { steps: number }): Promise<void>
      down(): Promise<void>
      up(): Promise<void>
    }
  },
  selector: string,
): Promise<void> {
  const [x, y] = (await page.evaluate(
    `(() => { const el = document.querySelector('${selector}'); el.scrollIntoView({ block: 'center' }); const w = document.createTreeWalker(el, 4); while (w.nextNode() && !w.currentNode.data.trim()); const r = document.createRange(); r.selectNodeContents(w.currentNode); const b = r.getClientRects()[0]; return [b.left, b.top + b.height / 2] })()`,
  )) as [number, number]
  await page.mouse.move(x + 2, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 6 })
  await page.mouse.up()
}

/** Notes when the reading last changed size and when the pins were last drawn, for `pinsDrawn`. */
export const trackPins = (page: Evaluates): Promise<unknown> =>
  page.evaluate(`(() => {
    const t = (window.__pins = { resized: 0, drawn: 0 }), left = document.querySelector('#left')
    const ro = new ResizeObserver(() => (t.resized = performance.now()))
    ro.observe(left)
    ro.observe(document.querySelector('.left-inner'))
    new MutationObserver((ms) => {
      if (ms.some((m) => m.target.classList && m.target.classList.contains('pins'))) t.drawn = performance.now()
    }).observe(left, { childList: true, subtree: true })
  })()`)

/**
 * Resolves once the pins were drawn after the reading's last change of size and nothing has
 * changed for 200 ms (`trackPins` first). A redraw comes 150 ms after its last request
 * (marksSoon), and not only after a resize. It replaces each pin, so a hover or a click on one
 * before then can miss.
 */
export const pinsDrawn = (page: Evaluates): Promise<unknown> =>
  page.evaluate(`new Promise((done) => {
    const check = () => {
      const { drawn, resized } = window.__pins
      if (drawn > resized && performance.now() - Math.max(drawn, resized) > 200) done(true)
      else setTimeout(check, 50)
    }
    check()
  })`)

/** True once no pane, fold-out or reading is still moving: an opening pane fades in and the reading slides aside. */
export const SETTLED = `!document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest('#conv, #nav-pane, #island, #corner, #left'))`

/**
 * True while the closed status island's bar says `says` after its count ('' for nothing): the save
 * state itself is in the fold-out, out of sight.
 */
export const BAR_SAYS = (says: string): string =>
  `document.querySelector('#island-more').hidden && getComputedStyle(document.querySelector('#island-bar'), '::after').content === '${says ? `"${says}"` : 'none'}'`

/** Sets the Bars style before the page's script runs. */
export const BARS = `localStorage.setItem('parley:style', 'bars')`

/**
 * Open `page` in the Bars style: on a wide screen the contents and the conversation are columns
 * beside the reading, open on load. For a spec about what the panes hold, not how they open.
 */
export async function inBars<P extends { addInitScript(script: string): Promise<unknown> }>(
  page: P,
): Promise<P> {
  await page.addInitScript(BARS)
  return page
}
