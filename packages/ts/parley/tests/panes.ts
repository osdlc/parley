/**
 * Open the conversation pane on a tab the way the phone's bottom tabs do. The browser then keeps
 * that tab and the open pane for later loads. The question forms live in the Questions tab.
 */
type Evaluates = { evaluate(expr: string): Promise<unknown> }

export async function showTab(page: Evaluates, tab: 'threads' | 'questions'): Promise<void> {
  await page.evaluate(`document.querySelector('[data-view="${tab}"]').click()`)
}

export const showQuestions = (page: Evaluates): Promise<void> => showTab(page, 'questions')
