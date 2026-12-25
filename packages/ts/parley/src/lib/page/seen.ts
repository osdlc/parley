/**
 * Seen: a question in view for a moment counts as looked at, so a later edit shows as changed. The
 * mark is kept in the page and saved with the reviewer's next action; looking alone writes nothing.
 */

/** Marks a question seen once it has been in view. */
export const SEEN_JS = `\
  // ---- seen: a question in view for a moment counts as looked at, so a later edit shows as changed
  function markSeen(qid) {
    const q = QBY[qid]; if (!q || !q.hash) return false;
    answers.seen = answers.seen || dict();
    if (answers.seen[qid] === q.hash) return false;
    answers.seen[qid] = q.hash; return true;
  }
  // seenTimers is cleared on a swap, so a timer started on the old text cannot mark the new one seen.
  let seenIo = null; const seenTimers = new Map();
  if ('IntersectionObserver' in window) {
    const timers = seenTimers;
    const io = seenIo = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const qid = e.target.dataset.question;
        clearTimeout(timers.get(qid));
        if (e.isIntersecting) timers.set(qid, setTimeout(() => { if (markSeen(qid)) markAnswered(qid); }, 1500));
      }
    }, { threshold: 0.5 });
    $$('article.question').forEach((el) => io.observe(el));
  }

`
