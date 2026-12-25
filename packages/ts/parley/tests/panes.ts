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
 * review, Send, Export and the reply counts in the status island), opening the fold-out first.
 */
export async function pressIn(page: Evaluates, selector: string): Promise<void> {
  await page.evaluate(
    `(() => { const el = document.querySelector('${selector}'); const more = el.closest('#island-more, #corner-more'); if (more && more.hidden) document.querySelector(more.id === 'island-more' ? '#island-bar' : '#corner-btn').click(); el.click() })()`,
  )
}

/** True once no pane, fold-out or reading is still moving: an opening pane fades in and the reading slides aside. */
export const SETTLED = `!document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest('#conv, #nav-pane, #island, #corner, #left'))`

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
