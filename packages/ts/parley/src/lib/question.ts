/** The question form the Questions tab shows. */
import type { DocMeta, Option, Question } from './doc.ts'
import { escapeHtml, labelled, PRIORITY_LABEL, prose } from './doc.ts'
import type { ShapeOf } from './guard.ts'
import { NODE } from './guard.ts'
import { act, ctl, showBtn } from './page/icons.ts'
import { hasMedia, MEDIA, mediaHtml } from './media.ts'

/** The value of the "None of these" input; the page reads a pick of it as an ask. `check` reserves it. */
export const ASK_VALUE = '__ask'

/** An option's fields. */
export const OPTION = {
  ...NODE,
  ...MEDIA,
  title: 'string',
  'detail?': 'string',
} satisfies ShapeOf<Option>

/** A question's own fields, wherever it is placed; each option is checked against `OPTION`. */
export const QUESTION = {
  ...NODE,
  ...MEDIA,
  prompt: 'string',
  kind: 'string',
  'options?': { list: 'object' },
  'recommended?': 'string',
  'about?': 'string',
  'group?': 'string',
  'status?': 'string',
  'priority?': 'string',
  'resolution?': 'string',
} satisfies ShapeOf<Question>

/**
 * One question as a form. `placed` means the reading has a place for it, which its Show in page
 * control goes to; any other question is about the whole document, and says so. When an option carries stories or shots the options
 * are laid out side by side as cards, each with its media under its title. A closed question is
 * collapsed: its resolution and the chosen option show, the rest sits behind a disclosure. The
 * page undoes that when the reviewer reopens it.
 */
export function renderQuestion(
  q: Question,
  placed = false,
  doc: Pick<DocMeta, 'storybook'> = {},
): string {
  const id = escapeHtml(q.id)
  const closed = q.status === 'closed'
  const options = q.options ?? []
  const ordered = q.recommended
    ? [...options].sort((a, b) => Number(b.id === q.recommended) - Number(a.id === q.recommended))
    : options
  const type = q.kind === 'multi' ? 'checkbox' : 'radio'
  const side = options.some((o) => hasMedia(o))
  const dis = closed ? ' disabled' : ''
  const optionHtml = (o: Option) => {
    const pick = `<input type="${type}" name="q-${id}" value="${escapeHtml(o.id)}" data-question="${id}"${dis}>
      <span><span class="opt-label">${escapeHtml(o.title)}${o.id === q.recommended && !closed ? ' <em class="rec">recommended</em>' : ''}</span>${o.detail ? `<span class="opt-detail">${escapeHtml(o.detail)}</span>` : ''}</span>`
    return side
      ? `<div class="opt-card" data-option="${escapeHtml(o.id)}"><label class="opt">${pick}</label>${mediaHtml(o, doc)}</div>`
      : `<label class="opt" data-option="${escapeHtml(o.id)}">${pick}</label>`
  }
  const inputs =
    q.kind === 'text'
      ? ''
      : side
        ? `<div class="opts-side">${ordered.map(optionHtml).join('')}</div>`
        : ordered.map(optionHtml).join('')
  const ask =
    q.kind === 'text'
      ? ''
      : `<label class="opt ask"><input type="${type === 'checkbox' ? 'checkbox' : 'radio'}" name="q-${id}" value="${ASK_VALUE}" data-question="${id}" data-ask${dis}>
      <span><span class="opt-label">None of these, or I have a question</span><span class="opt-detail">Say what is missing or unclear; the agent replies here and you choose after.</span></span></label>`
  // With one option, that option is the one chosen even if the reviewer never picked it.
  const only = closed && options.length === 1 ? options[0]!.title : ''
  const body = `${mediaHtml(q, doc)}${inputs}${ask}
  <textarea rows="2" data-question-note="${id}" placeholder="${q.kind === 'text' ? 'Your answer' : 'Optional note'}"${dis}></textarea>`
  const pri = labelled(q.priority) ? q.priority : ''
  return `<article class="question${closed ? ' closed' : ''}${side ? ' wide' : ''}${pri ? ` pri-${pri}` : ''}" id="q-${id}" data-question="${id}"${pri ? ` data-priority="${pri}"` : ''}>
  ${pri ? `<span class="q-pri ${pri}">${PRIORITY_LABEL[pri]}</span>` : ''}${q.group ? `<span class="q-group">${escapeHtml(q.group)}</span>` : ''}<span class="state"></span><span class="q-flags"></span><p class="prompt">${prose(q.prompt).replace(/^<p>|<\/p>$/g, '')}</p>${placed ? showBtn(`q:${id}`) : '<p class="q-on">About the whole document</p>'}
  ${
    closed
      ? `<div class="resolution">${prose(q.resolution) || '<p>Closed.</p>'}</div><p class="decided" data-decided="${id}"${only ? '' : ' hidden'}>Chosen: <b>${escapeHtml(only)}</b></p>
  <details class="closed-body"><summary>Options and media</summary>${body}</details>`
      : body
  }
  <details class="q-history" hidden><summary></summary><ul></ul></details>
  <div class="q-foot"><button type="button" class="quiet send" data-send-question="${id}" title="Send to agent" hidden>${act('send', 'Send to agent')}</button><span class="sent-mark" hidden></span><button type="button" class="quiet keep-q" data-keep-answer="${id}" title="The question changed after you answered; keep your answer for the new wording" hidden>${ctl('check', 'Keep answer')}</button><button type="button" class="quiet reopen-q" data-reopen-question="${id}" title="Clear the answer and tell the agent this question is open again" hidden>${ctl('undo', 'Reopen question')}</button></div>
  <div class="thread q-thread" hidden></div>
</article>`
}
