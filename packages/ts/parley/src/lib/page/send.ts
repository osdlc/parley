/** Sending: which comments and asks are unsent, and marking them sent. */

import { act } from './icons.ts'

/** The header's Send all button; shown while something is unsent. */
export const SEND_ALL_HTML = `<button type="button" class="quiet send-all" id="send-all" title="Send every draft to the agent: comments, notes and questions" hidden>${act('send', '')}</button>`

/** unsent, updateSendAll, sendComment, sendChoice and the Send buttons. */
export const SEND_JS = `\
  function unsent() {
    const comments = answers.comments.filter((c) => !c.sent);
    const choices = DATA.questions.filter((q) => hasMessage(q.id) && !answers.choices[q.id].sent).map((q) => q.id);
    return { comments, choices };
  }
  function updateSendAll() {
    const u = unsent(); const n = u.comments.length + u.choices.length;
    // While the server is away a send is kept in this browser and goes when it is back.
    const b = $('#send-all'); if (b) { b.hidden = n === 0; setCtl(b, (away ? 'Queue ' : 'Send ') + n + (n === 1 ? ' draft' : ' drafts')); }
  }
  function sendComment(id) { const c = answers.comments.find((c) => c.id === id); if (c && !c.sent) { c.sent = new Date().toISOString(); } }
  /**
   * Send a question's ask, or the note beside its pick. One that already has a thread goes as a reply in it, so an
   * edit after the agent replied keeps that reply and still reaches the agent as a new message.
   */
  function sendChoice(qid) {
    const a = answers.choices[qid]; if (!hasMessage(qid) || a.sent) return;
    const now = new Date().toISOString(); a.sent = now;
    if (a.replies && a.replies.length) a.replies.push({ id: rid(), from: 'reviewer', text: a.ask || a.note, at: now, sent: now });
  }
  document.addEventListener('click', (e) => {
    const sc = e.target.closest('[data-send-comment]'); const sq = e.target.closest('[data-send-question]'); const all = e.target.closest('#send-all');
    if (!sc && !sq && !all) return;
    const at = sc && sc.closest('#viewer, #docpane, #right');
    if (sc) sendComment(sc.dataset.sendComment);
    if (sq) sendChoice(sq.dataset.sendQuestion);
    if (all) { const u = unsent(); u.comments.forEach((c) => sendComment(c.id)); u.choices.forEach(sendChoice); }
    renderComments(); DATA.questions.forEach((q) => markAnswered(q.id)); save();
    // The button is gone with the draft: on to the thread's reply box.
    if (at && document.activeElement === body) focusBack(replyBox($('li[data-comment="' + CSS.escape(sc.dataset.sendComment) + '"]', at)), $({ viewer: '#viewer-close', docpane: '#tab-doc', right: '#thread-back' }[at.id]));
    notice(sentNote());
  });
`
