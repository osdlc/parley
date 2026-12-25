/**
 * Boxes a reviewer draws on any image in the reading or the expanded figure. A box is the anchor
 * of a new thread: the viewer's FragmentSelector (`xywh=percent:x,y,w,h`) on the image's item, with
 * the image's `src` when the item is not the image's own figure. The page saves a crop beside it.
 */

import { ctl } from './icons.ts'

/** The drawn boxes reuse the viewer's `.region` styles; this adds the button, inline images and drawing. */
export const RECT_CSS = `\
/* reviewer boxes: drawn over an image in the reading; the button starts one from the keyboard or a finger */
.fig-stage.il { display: inline-block; vertical-align: bottom; }
.fig-stage > .regions { pointer-events: none; }
.fig-stage .region { padding: 0; pointer-events: auto; }
.rect-btn { position: absolute; top: 6px; right: 6px; gap: 6px; min-width: 28px; height: 28px; padding: 0 5px; font-size: 12px; z-index: 1; }
.fig > .rect-btn { top: 8px; right: 40px; }
@media (hover: hover) { .rect-btn { opacity: 0; } :hover > .rect-btn, :focus-within > .rect-btn, .rect-btn:focus-visible { opacity: 1; } }
.fig-stage.drawing { cursor: crosshair; touch-action: none; }
.fig-stage.drawing .rg, .fig-stage.drawing .region:not(.draft) { pointer-events: none; }
@media print { .rect-btn, .region.unsent, .region.draft { display: none; } }
`

/** Drawing, keyboard placing, and the saved boxes with their threads. */
export const RECT_JS = `\
  // ---- reviewer boxes: a mouse drags one on any image; the image's button places one the arrow
  // keys move (Shift sizes it) and Enter takes, and while it is up a finger drags one. A box opens
  // the comment form; the saved box draws over its image, and it and its thread select each other.
  // Nothing starts while the comment form is open, so a press on an image never drops a draft.
  const rectImgs = () => $$('#left img, #lightbox .lb-body img');
  // A form behind a closed dock does not hold up a new box, which takes over its words.
  const formOpen = () => !!composeOn && formShows();
  /** The image's box: the figure's stage, or a new one around a bare image, inline when the image is. */
  function stageOf(img) {
    let s = img.parentElement;
    if (!s.classList.contains('fig-stage')) { s = document.createElement('span'); s.className = 'fig-stage' + (img.closest('figure') ? '' : ' il'); img.replaceWith(s); s.appendChild(img); }
    if (!$(':scope > .regions', s)) { s.insertAdjacentHTML('beforeend', '<span class="regions"></span>'); if (img.complete) rectBtn(img); else img.addEventListener('load', () => rectBtn(img), { once: true }); }
    return s;
  }
  // The button sits beside a figure's expand button, else in the image's corner. An image under 64 px
  // a side gets none, since it would cover it; a mouse still drags a box there.
  const btnHost = (img) => img.closest('#left .fig') || img.parentElement;
  const btnOf = (img) => $(':scope > .rect-btn', btnHost(img));
  function rectBtn(img) {
    if (btnOf(img) || (img.offsetWidth || img.naturalWidth) < 64 || (img.offsetHeight || img.naturalHeight) < 64) return;
    btnHost(img).insertAdjacentHTML('afterbegin', '<button type="button" class="rect-btn" title="Comment on a region" aria-label="' + esc('Comment on a region of ' + (img.alt || 'the image')) + '">${ctl('region', 'Region')}</button>');
  }
  /**
   * What a box on img is on: the item, and the image's path when the item is not the image's own
   * figure (a served /f/ link read back as its repo path). The expanded copy stands for its figure.
   */
  function rectTarget(img) {
    if (img.closest('#lightbox')) { const f = lbOpener && lbOpener.closest('.fig'); img = f && $('img', f); if (!img) return null; }
    const own = img.closest('[data-node]') || img.closest('[data-block]'); if (!own) return null;
    let src = own === img.closest('figure') ? '' : img.getAttribute('src');
    if (src.startsWith(BASE + '/f/')) try { src = decodeURIComponent(src.slice(BASE.length + 3).replace(/[?#].*/, '')); } catch {}
    return { node: own.dataset.node || own.dataset.block, src };
  }
  let rectOn = null;
  function renderRects() {
    const imgs = rectImgs(); imgs.forEach(stageOf);
    $$('.fig-stage > .regions').forEach((l) => { l.innerHTML = ''; });
    const marks = answers.comments.filter((c) => isRegion(c) && !c.node.startsWith('f:'));
    for (const img of marks.length ? imgs : []) {
      const t = rectTarget(img); if (!t) continue;
      const layer = $(':scope > .regions', img.parentElement);
      for (const c of marks) {
        const g = c.node === t.node && (c.selector.src || '') === t.src && regionOf(c); if (!g) continue;
        layer.insertAdjacentHTML('beforeend', '<button type="button" class="region rv' + (c.sent ? '' : ' unsent') + (c.id === rectOn ? ' on' : '') + '" data-region="' + esc(c.id) + '" aria-label="' + esc('Region: ' + c.text.slice(0, 80)) + '" style="left:' + g.x + '%;top:' + g.y + '%;width:' + g.w + '%;height:' + g.h + '%"></button>');
      }
    }
  }
  function rectSelect(id) { rectOn = id; $$('.region.rv').forEach((r) => r.classList.toggle('on', r.dataset.region === id)); }
  // The box being drawn: its stage, image, draft element and box in percent; mode when the button placed it.
  let rd = null, rdEat = false;
  function rdBox(g) { rd.g = g; Object.assign(rd.el.style, { left: g.x + '%', top: g.y + '%', width: g.w + '%', height: g.h + '%' }); }
  function rdStart(img, mode) {
    rdEnd();
    const stage = img.parentElement, el = document.createElement('span'); el.className = 'region draft';
    stage.appendChild(el); stage.classList.toggle('drawing', mode); rd = { stage, img, el, mode };
  }
  // rd clears first: removing the focused draft fires focusout, which ends the draft again.
  function rdEnd(keep) { const d = rd; if (!d) return; rd = null; d.stage.classList.remove('drawing'); if (!keep) d.el.remove(); }
  /** Take the box: the comment form opens on it, and the crop is drawn while the reviewer writes. Closing the form focuses the button again. */
  function rdTake() {
    const t = rectTarget(rd.img), g = rd.g, el = rd.el, stage = rd.stage, back = btnOf(rd.img); rdEnd(!!t); if (!t) return;
    const f = (v) => Math.round(v * 100) / 100;
    const on = { node: t.node, selector: { type: 'FragmentSelector', conformsTo: 'http://www.w3.org/TR/media-frags/', value: 'xywh=percent:' + [g.x, g.y, g.w, g.h].map(f).join(','), ...(t.src ? { src: t.src } : {}) }, el, back, crop: hosted ? cropOf(stage, g) : null };
    openForm(DATA.sectionOf[t.node] || '', on, 'Region');
  }
  const RD_START = { x: 35, y: 35, w: 30, h: 30 };
  document.addEventListener('click', (e) => {
    if (rdEat && e.target.closest('.fig-stage')) { rdEat = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
    const b = e.target.closest('.rect-btn'), rv = e.target.closest('.region.rv');
    if (b) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (formOpen()) { $('textarea', composer).focus(); return; }
      hideAnno(); rdStart($('img', b.parentElement), true); rdBox({ ...RD_START });
      rd.el.tabIndex = 0; rd.el.setAttribute('role', 'application'); rd.el.setAttribute('aria-label', 'New region: arrows move it, Shift+arrows size it, Enter comments, Escape cancels');
      rd.el.focus();
    } else if (rv) { e.preventDefault(); e.stopImmediatePropagation(); rectSelect(rv.dataset.region); goToThread(rv.dataset.region); }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!rd || e.target !== rd.el) return;
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!k && e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Enter') rdTake();
    else if (e.key === 'Escape') { const b = btnOf(rd.img); rdEnd(); if (b) b.focus(); }
    else { const g = { ...rd.g }, c = (v, hi) => Math.max(0, Math.min(hi, v));
      if (e.shiftKey) { g.w = Math.max(2, c(g.w + k[0] * 2, 100 - g.x)); g.h = Math.max(2, c(g.h + k[1] * 2, 100 - g.y)); } else { g.x = c(g.x + k[0] * 2, 100 - g.w); g.y = c(g.y + k[1] * 2, 100 - g.h); }
      rdBox(g); }
  }, true);
  // Focus moving to another control (Tab) cancels the placed box, so the image scrolls under a
  // finger again. A finger on the image takes focus to nothing and keeps it.
  document.addEventListener('focusout', (e) => { if (rd && rd.mode && e.target === rd.el && e.relatedTarget) rdEnd(); });
  // A mouse or pen drags on any image, over the agent's boxes too; a finger only once the button is
  // pressed, so it still scrolls the page. A press that does not move stays a click.
  document.addEventListener('pointerdown', (e) => {
    const st = e.target.closest('.fig-stage'), img = st && $(':scope > img', st);
    if (!img || e.button || formOpen() || !(e.target === img || e.target.closest('.rg')) || !st.closest('#left, #lightbox')) return;
    const mode = !!rd && rd.mode && rd.img === img;
    if (e.pointerType === 'touch' && !mode) return;
    // Not on an agent's box: its press focuses and selects it.
    if (e.target === img) e.preventDefault();
    if (!mode) rdStart(img, false);
    const r = img.getBoundingClientRect();
    Object.assign(rd, { r, x0: ((e.clientX - r.left) / r.width) * 100, y0: ((e.clientY - r.top) / r.height) * 100, sx: e.clientX, sy: e.clientY, id: e.pointerId, moved: false });
  });
  document.addEventListener('pointermove', (e) => {
    if (!rd || rd.id !== e.pointerId || (!rd.moved && Math.hypot(e.clientX - rd.sx, e.clientY - rd.sy) < 4)) return;
    // Only a drag closes the selection's Comment button; captured only now, so a press on an agent's box still clicks it.
    if (!rd.moved) { hideAnno(); rd.stage.appendChild(rd.el); getSelection().removeAllRanges(); rd.stage.classList.add('drawing'); try { rd.img.setPointerCapture(e.pointerId); } catch {} }
    rd.moved = true; rdBox(dragRect(e, rd));
  });
  // A press on an agent's box keeps its default, so the browser may start a drag of the image under it,
  // which would cancel the pointer and lose the box.
  document.addEventListener('dragstart', (e) => { if (rd && rd.id != null) e.preventDefault(); });
  function rdUp(e) {
    if (!rd || rd.id !== e.pointerId) return; rd.id = null;
    if (rd.moved && e.type === 'pointerup' && rd.g.w >= 1 && rd.g.h >= 1) { rdEat = true; setTimeout(() => { rdEat = false; }); rdTake(); }
    else if (!rd.mode) rdEnd(); else if (rd.moved) rdBox({ ...RD_START });
  }
  document.addEventListener('pointerup', rdUp); document.addEventListener('pointercancel', rdUp);
  // A thread clicked or focused lights its box.
  for (const t of ['click', 'focusin']) document.addEventListener(t, (e) => { const li = e.target.closest && e.target.closest('li[data-comment]'); if (li && !li.closest('#viewer')) rectSelect(li.dataset.comment); });
`
