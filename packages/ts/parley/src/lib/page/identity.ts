/**
 * Your name on the page. The server stamps who wrote each comment, message and answer (lib/who.ts):
 * on this machine it is the person running parley (GET /me), and the corner island's name button renames
 * them (PUT /me). On the network link the page is a guest's: the browser keeps a random id and the
 * name the guest picks, asks for the name on the first visit, and sends both with each save in a
 * `parley-who` header. A static page has no server, so no name button.
 */

/** The corner island's name button; hidden until the server answers GET /me. */
export const NAME_BUTTON_HTML = `<button id="me" type="button" class="quiet" hidden title="The name your comments and answers carry. Click to change it">You</button>`

/** The sheet that asks for the name. */
export const NAME_SHEET_HTML = `<div id="me-sheet" class="sheet" hidden><div class="sheet-body me-body" role="dialog" aria-modal="true" aria-labelledby="me-title">
  <h3 id="me-title">Your name</h3>
  <p class="sheet-lead" id="me-lead"></p>
  <form id="me-form"><input id="me-name" type="text" maxlength="60" autocomplete="name" aria-label="Your name">
  <div class="form-row"><span class="spacer"></span><button type="button" id="me-close" class="quiet">Close</button><button type="submit" class="primary">Save</button></div></form>
</div></div>`

export const NAME_CSS = `\
/* Your name */
.me-body { width: 420px; }
#me { max-width: 14em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 560px) { #me { display: none; } }
#me-name { width: 100%; box-sizing: border-box; font: inherit; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); margin-bottom: 10px; }

`

/** Asking the server who the page writes as, the guest's own id and name, and renaming. */
export const NAME_JS = `\
  // ---- your name: window.parleyMe is who this page writes as; whoText (comments) reads it
  const meBtn = $('#me'), meSheet = $('#me-sheet'), GUEST_KEY = 'parley-guest';
  function readGuest() {
    try { const g = JSON.parse(localStorage.getItem(GUEST_KEY) || 'null'); if (g && /^[A-Za-z0-9_-]{6,64}$/.test(g.id)) return { id: g.id, name: String(g.name || '') }; } catch {}
    // getRandomValues, not randomUUID: the network link is plain http, not a secure context.
    const b = crypto.getRandomValues(new Uint8Array(12));
    return { id: 'g-' + Array.from(b, (x) => x.toString(36).padStart(2, '0')).join(''), name: '' };
  }
  function saveGuest(g) { try { localStorage.setItem(GUEST_KEY, JSON.stringify(g)); } catch {} }
  /** The header a guest's saves carry; a name may be any text, so it is URI-encoded. */
  window.parleyWhoHeader = () => window.parleyGuest ? { 'parley-who': encodeURIComponent(JSON.stringify(window.parleyGuest)) } : {};
  function renderMe() { const me = window.parleyMe; meBtn.hidden = !me; if (me) meBtn.textContent = me.name || 'Your name'; }
  function openMe(lead) {
    $('#me-lead').textContent = lead || (window.parleyGuest ? 'The name your comments and answers show to the others on this page. Your browser keeps it.' : 'The name your comments and answers show when you share this page. Your agent shows as this name\\'s agent.');
    $('#me-name').value = (window.parleyMe || {}).name || ''; meSheet.hidden = false; $('#me-name').focus();
  }
  meBtn.addEventListener('click', () => openMe());
  $('#me-close').addEventListener('click', () => (meSheet.hidden = true));
  meSheet.addEventListener('click', (e) => { if (e.target === meSheet) meSheet.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !meSheet.hidden) meSheet.hidden = true; });
  $('#me-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#me-name').value.replace(/\\s+/g, ' ').trim().slice(0, 60); if (!name) return;
    if (window.parleyGuest) { window.parleyGuest.name = name; saveGuest(window.parleyGuest); }
    else {
      const r = await fetch(BASE + '/me', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => null);
      if (!r || !r.ok) { notice('Could not save the name'); return; }
      window.parleyMe = (await r.json()).me;
    }
    meSheet.hidden = true; renderMe(); renderComments();
  });
  if (!DATA.static) fetch(BASE + '/me').then((r) => (r.ok ? r.json() : null)).then((r) => {
    if (!r) return;
    if (r.me) window.parleyMe = r.me;
    else {
      window.parleyMe = window.parleyGuest = readGuest(); saveGuest(window.parleyGuest);
      if (!window.parleyGuest.name) openMe('Pick the name your comments and answers show to the others on this page.');
    }
    // Before the answers load, their first render shows the names; a render now would set the
    // new-reply baseline from no answers, and every reply already there would read as new.
    renderMe(); if (serverVersion) renderComments();
  }, () => {});

`
