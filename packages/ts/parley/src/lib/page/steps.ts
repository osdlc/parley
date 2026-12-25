/**
 * `steps` blocks on the page. The server draws every frame stacked and numbered; this marks each
 * block `.js`, shows one frame at a time and adds Prev, Next and an "n of m" counter. Left and
 * Right move through the frames while focus is inside the block. Selecting a node inside a hidden frame
 * (a region, a frame's row in the details) shows that frame first.
 */

import { ctl } from './icons.ts'
export const STEPS_JS = `\
  // ---- steps: one frame at a time; the frame each block shows (by id) survives a swap
  const stepsAt = dict();
  const stepsFrames = (s) => $$(':scope > .steps-list > .steps-frame', s);
  const stepsId = (f) => f.firstElementChild.dataset.node;
  const stepsIndex = (s) => Math.max(0, stepsFrames(s).findIndex((f) => stepsId(f) === stepsAt[s.dataset.node]));
  function stepsShow(s, i) {
    const fr = stepsFrames(s); if (!fr.length) return;
    i = Math.max(0, Math.min(fr.length - 1, i)); stepsAt[s.dataset.node] = stepsId(fr[i]);
    fr.forEach((f, k) => { f.classList.toggle('cur', k === i); if (k !== i) $$('video', f).forEach((v) => v.pause()); });
    $('.steps-n', s).textContent = (i + 1) + ' of ' + fr.length;
    const prev = $('.steps-prev', s), next = $('.steps-next', s), at = document.activeElement;
    prev.disabled = i === 0; next.disabled = i === fr.length - 1;
    // A button that goes disabled under focus would drop it, and the arrow keys with it.
    if (at === prev && prev.disabled) next.focus(); else if (at === next && next.disabled) prev.focus();
  }
  function initSteps() {
    $$('#left .steps:not(.js)').forEach((s) => {
      s.classList.add('js'); s.tabIndex = 0; s.setAttribute('aria-label', 'Steps. Left and Right arrow keys change the frame');
      const bar = document.createElement('div'); bar.className = 'steps-bar';
      bar.innerHTML = '<button type="button" class="quiet steps-prev" title="Previous">${ctl('back', 'Prev')}</button><span class="steps-n" aria-live="polite"></span><button type="button" class="quiet steps-next" title="Next">${ctl('next', 'Next')}</button>';
      s.prepend(bar); stepsShow(s, stepsIndex(s));
    });
  }
  // A node inside a hidden frame shows that frame first, so a selection never lands on a hidden element.
  revealers.push((el) => {
    const f = el.closest('.steps.js .steps-frame'); if (!f || f.classList.contains('cur')) return;
    const s = f.closest('.steps'); stepsShow(s, stepsFrames(s).indexOf(f));
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.steps-prev, .steps-next'); if (!b) return;
    const s = b.closest('.steps'); stepsShow(s, stepsIndex(s) + (b.classList.contains('steps-next') ? 1 : -1));
  });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    // Not a video's own seek keys, a text field, or the region box being placed (it moves with the arrows).
    const s = e.target.closest && e.target.closest('.steps.js'); if (!s || e.target.closest('video, input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=application]')) return;
    e.preventDefault(); stepsShow(s, stepsIndex(s) + (e.key === 'ArrowRight' ? 1 : -1));
  });
  initSteps();
`
