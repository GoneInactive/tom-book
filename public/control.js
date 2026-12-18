/* Must run on Safari 12: no replaceChildren, optional chaining and the like. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let state = null;   // latest from the server
  let draft = null;   // the hunt being edited
  let dirty = false;
  let source = null;
  function fill(el, children) {
    while (el.firstChild) el.removeChild(el.firstChild);
    children.forEach((c) => el.appendChild(c));
  }

  // --- server ------------------------------------------------------------------
  async function call(method, path, body) {
    const res = await fetch('/api/' + path, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body),
    }).catch(() => { throw new Error('Could not reach the server.'); });
    const out = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== 'login') showLogin();
    if (!res.ok) throw Object.assign(new Error(out.error || 'The server did not answer properly.'), { status: res.status });
    return out;
  }
  let toastTimer;
  function toast(text) {
    $('toast').textContent = text; $('toast').className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').className = ''; }, 3500);
  }
  const explain = (err) => toast(err.message);
  // Runs an action from a button, and reports any failure.
  function on(id, event, action) {
    $(id).addEventListener(event, async (e) => {
      if (event === 'submit') e.preventDefault();
      try { await action(e); } catch (err) { explain(err); }
    });
  }

  function showLogin() {
    if (source) source.close();
    $('app').hidden = true; $('login').hidden = false; $('password').focus();
  }
  function showApp() {
    $('login').hidden = true; $('app').hidden = false;
    connect();
  }
  function connect() {
    if (source) source.close();
    source = new EventSource('/api/admin/events');
    source.onmessage = (e) => {
      $('lost').hidden = true;
      const msg = JSON.parse(e.data);
      if (!msg.ping) { state = msg; render(); }
    };
    source.onerror = () => {
      $('lost').hidden = false;
      if (source.readyState === 2) setTimeout(check, 3000);
    };
  }
  async function check() {
    try { await call('GET', 'admin/session'); showApp(); } catch (err) {
      if (err.status !== 401) { $('app').hidden = false; $('lost').hidden = false; setTimeout(check, 3000); }
    }
  }

  // --- what the book is doing -----------------------------------------------------
  const active = () => state.hunts.find((h) => h.id === state.activeId);
  function render() {
    const { pages } = active();
    const { online, pageId, state: doing } = state.book;
    const i = pages.findIndex((p) => p.id === pageId);
    const place = i < 0 ? 'On the title page' : `Page ${i + 1} of ${pages.length}`;
    const detail = doing === 'live' ? ', showing your message'
      : doing === 'writing' ? ', writing'
        : i === pages.length - 1 ? ', the last page'
          : i >= 0 && pages[i].hold ? ', waiting for you to turn it' : '';
    $('dot').className = online ? 'on' : '';
    $('where-text').textContent = online ? place + detail : `The book is closed or offline. Last seen: ${place.charAt(0).toLowerCase()}${place.slice(1)}.`;
    const shown = state.live.filter((m) => m.status === 'shown');
    $('current').textContent = doing === 'live' && shown.length ? shown[shown.length - 1].text : i < 0 ? 'The Spirit of Christmas' : pages[i].text;
    $('turn').textContent = doing === 'live' ? 'Return to the clue' : 'Turn the page';
    $('turn').disabled = !online || (doing !== 'live' && i === pages.length - 1);
    $('back').disabled = !online || i < 0 || doing === 'live';

    fill($('messages'), state.live.slice(-6).reverse().map((m) => {
      const li = document.createElement('li');
      const said = document.createElement('span');
      said.className = 'said'; said.textContent = m.text;
      const status = document.createElement('span');
      status.className = 'state'; status.textContent = m.status === 'shown' ? 'In the book' : 'Waiting ';
      const remove = document.createElement('button');
      remove.className = 'quiet'; remove.textContent = m.status === 'queued' ? 'Cancel' : 'Remove';
      remove.setAttribute('aria-label', `${remove.textContent}: ${m.text}`);
      remove.onclick = () => call('DELETE', `admin/live/${m.id}`).catch(explain);
      status.append(remove);
      li.append(said, status);
      return li;
    }));
    $('sent-h').hidden = !state.live.length;
    renderQuick();
    $('link').value = $('open').href = location.origin + state.bookPath;
    $('setup-hint').hidden = online;

    const server = draft && state.hunts.find((h) => h.id === draft.id);
    if (!server) edit(active());
    else if (server.rev !== draft.rev && !dirty) edit(server);
    else renderHunts();
    $('conflict').hidden = !(server && dirty && server.rev > draft.rev);
  }

  // --- editing hunts ---------------------------------------------------------------
  // --- quick messages -----------------------------------------------------------
  let quickShown = '', editingQuick = null;
  function sendLive(text) {
    return call('POST', 'admin/live', { text }).then(() => {
      toast(state.book.online ? 'Sent to the book.' : 'The book is offline. It will write this when it is back.');
    });
  }
  function renderQuick() {
    const now = JSON.stringify([state.quick, editingQuick]);
    if (now === quickShown) return;
    quickShown = now;
    $('quick-empty').hidden = state.quick.length > 0;
    fill($('quick'), state.quick.map((q) => {
      const li = $('quick-row').content.firstElementChild.cloneNode(true);
      const el = (s) => li.querySelector(s);
      const editing = editingQuick === q.id;
      const box = el('textarea');
      el('.said').textContent = q.text;
      el('.said').hidden = editing; el('.editing').hidden = !editing;
      ['.send', '.edit', '.delete'].forEach((s) => { el(s).hidden = editing; });
      ['.save', '.cancel'].forEach((s) => { el(s).hidden = !editing; });
      ['.send', '.edit', '.delete', '.save', '.cancel'].forEach((s) => el(s).setAttribute('aria-label', `${el(s).textContent}: ${q.text}`));
      const act = (s, action) => { el(s).onclick = () => Promise.resolve().then(action).catch(explain); };
      act('.send', () => sendLive(q.text));
      act('.edit', () => { editingQuick = q.id; renderQuick(); const t = $('quick').querySelector('textarea:not([hidden])'); if (t) t.focus(); });
      act('.delete', () => confirm(`Delete the quick message "${q.text}"?`) && call('DELETE', `admin/quick/${q.id}`));
      act('.cancel', () => { editingQuick = null; renderQuick(); });
      act('.save', async () => {
        await call('PUT', `admin/quick/${q.id}`, { text: box.value });
        editingQuick = null; renderQuick();
      });
      if (editing) box.value = q.text;
      return li;
    }));
    if (editingQuick && !state.quick.some((q) => q.id === editingQuick)) editingQuick = null;
  }

  let listed = '';
  function renderHunts() {
    $('save').disabled = !dirty;
    $('save').textContent = dirty ? 'Save' : 'Saved';
    $('edit-h').textContent = `Editing: ${draft.title || 'Untitled hunt'}`;
    // Redraw only on a real change, so a button is never swapped out mid-tap.
    const now = JSON.stringify([state.activeId, draft.id, state.hunts.map((h) => [h.id, h.title, h.year, h.pages.length, h.archived])]);
    if (now === listed) return;
    listed = now;
    const current = state.hunts.filter((h) => !h.archived);
    const archived = state.hunts.filter((h) => h.archived);
    const only = current.length === 1; // the book always needs one
    const row = (h) => {
      const li = $('hunt-row').content.firstElementChild.cloneNode(true);
      const inBook = h.id === state.activeId;
      const button = (name, action) => {
        const el = li.querySelector(`.${name}`);
        el.setAttribute('aria-label', `${el.textContent}: ${h.title}`);
        el.onclick = () => action(h).catch(explain);
        return el;
      };
      li.className = inBook ? 'current' : '';
      li.querySelector('.name').textContent = h.title;
      li.querySelector('.about').textContent = `${inBook ? 'In the book now, ' : ''}${h.year}, ${h.pages.length} ${h.pages.length === 1 ? 'page' : 'pages'}`;
      button('edit', editHunt);
      button('use', useHunt).hidden = inBook || h.archived;
      button('copy', copyHunt);
      button('shelve', archiveHunt).hidden = only || h.archived;
      button('restore', restoreHunt).hidden = !h.archived;
      button('delete', deleteHunt).hidden = only && !h.archived;
      return li;
    };
    fill($('hunts'), current.map(row));
    fill($('archived'), archived.map(row));
    $('only-one').hidden = !only;
    $('archive').hidden = !archived.length;
    $('archive-count').textContent = `Archive (${archived.length})`;
  }
  const latest = (id) => state.hunts.find((h) => h.id === id);
  const saveIfEditing = (id) => (draft.id === id ? save() : Promise.resolve());
  async function openNew(id) {
    if (!latest(id)) state.hunts.push(await call('GET', `admin/hunts/${id}`));
    edit(latest(id));
    $('edit-h').scrollIntoView(); $('title').focus(); $('title').setSelectionRange(0, 999);
  }
  async function editHunt({ id }) {
    if (draft.id !== id) {
      if (!mayLeave()) return;
      edit(latest(id));
    }
    $('edit-h').scrollIntoView();
  }
  async function useHunt({ id, title }) {
    if (!confirm(`Put "${title}" in the book? The book goes back to its title page.`)) return;
    await saveIfEditing(id);
    await call('POST', 'admin/activate', { id });
    toast(`"${title}" is now in the book.`);
  }
  async function copyHunt({ id }) {
    if (draft.id === id) await save(); else if (!mayLeave()) return;
    await openNew((await call('POST', 'admin/hunts', { from: id })).id);
  }
  // Takes a hunt out of the book by putting another one in. False if declined.
  async function swapOut({ id, title }, verb) {
    const others = state.hunts.filter((h) => h.id !== id && !h.archived);
    const next = others[others.length - 1];
    if (!confirm(`"${title}" is in the book now. ${verb} it and put "${next.title}" in the book instead?`)) return false;
    await call('POST', 'admin/activate', { id: next.id });
    return true;
  }
  async function archiveHunt(hunt) {
    await saveIfEditing(hunt.id);
    if (hunt.id === state.activeId && !await swapOut(hunt, 'Archive')) return;
    await call('POST', 'admin/archive', { id: hunt.id, archived: true });
    if (draft.id === hunt.id) edit(active());
    toast(`"${hunt.title}" is in the archive.`);
  }
  async function restoreHunt({ id, title }) {
    await call('POST', 'admin/archive', { id, archived: false });
    toast(`"${title}" is back in your hunts.`);
  }
  async function deleteHunt(hunt) {
    const { id, title } = hunt;
    if (id === state.activeId) {
      if (!await swapOut(hunt, 'Permanently delete')) return;
    } else if (!confirm(`Delete "${title}" for good?`)) return;
    if (draft.id === id) dirty = false;
    await call('DELETE', `admin/hunts/${id}`);
    toast(`"${title}" was deleted.`);
  }
  function edit(hunt) {
    draft = JSON.parse(JSON.stringify(hunt)); dirty = false;
    $('title').value = draft.title; $('year').value = draft.year;
    $('font').value = draft.font || 'dancing'; showFont();
    renderPages(); renderHunts();
  }
  function touch() { dirty = true; renderHunts(); }
  function renderPages() {
    fill($('pages'), draft.pages.map((page, i) => {
      const li = $('page-row').content.firstElementChild.cloneNode(true);
      const q = (s) => li.querySelector(s);
      const text = q('textarea'), hold = q('input');
      text.value = page.text; text.setAttribute('aria-label', `Page ${i + 1}`);
      text.rows = Math.max(2, page.text.split('\n').length);
      hold.checked = page.hold === true;
      text.oninput = () => { page.text = text.value; touch(); };
      hold.onchange = () => { page.hold = hold.checked; touch(); };
      const move = (to) => () => { draft.pages.splice(to, 0, draft.pages.splice(i, 1)[0]); touch(); renderPages(); };
      q('.up').disabled = i === 0; q('.up').onclick = move(i - 1);
      q('.down').disabled = i === draft.pages.length - 1; q('.down').onclick = move(i + 1);
      q('.remove').onclick = () => {
        if (page.text.trim() && !confirm('Remove this page?')) return;
        draft.pages.splice(i, 1); touch(); renderPages();
      };
      return li;
    }));
  }
  async function save() {
    if (!dirty) return;
    const sent = JSON.stringify(draft);
    const { rev, pages } = await call('PUT', `admin/hunts/${draft.id}`, { ...draft, year: Number(draft.year) });
    draft.rev = rev;
    draft.pages.forEach((p, i) => { if (pages[i]) p.id = pages[i].id; });
    // Keep anything typed while the save was on its way.
    dirty = JSON.stringify({ ...JSON.parse(sent), rev: 0, pages: 0 }) !== JSON.stringify({ ...draft, rev: 0, pages: 0 })
      || JSON.parse(sent).pages.map((p) => p.text + p.hold).join('\u0000') !== draft.pages.map((p) => p.text + p.hold).join('\u0000');
    renderHunts(); $('conflict').hidden = true;
  }
  const mayLeave = () => !dirty || confirm('Leave without saving your changes to this hunt?');

  on('login', 'submit', async () => {
    $('login-error').textContent = '';
    try { await call('POST', 'login', { password: $('password').value }); } catch (err) {
      $('login-error').textContent = err.message;
      return;
    }
    $('password').value = ''; showApp();
  });
  on('logout', 'click', async () => { if (mayLeave()) { await call('POST', 'admin/logout', {}); dirty = false; location.reload(); } });
  on('turn', 'click', () => call('POST', 'admin/turn', {}));
  on('back', 'click', () => call('POST', 'admin/turn', { back: true }));
  on('restart', 'click', () => confirm('Send the book back to its title page and start the hunt again?') && call('POST', 'admin/restart', {}));
  on('live-form', 'submit', async () => {
    const text = $('live-text').value;
    await sendLive(text);
    if ($('live-text').value === text) $('live-text').value = '';
  });
  on('keep', 'click', async () => {
    await call('POST', 'admin/quick', { text: $('live-text').value });
    $('live-text').value = '';
    toast('Saved as a quick message.');
  });
  // Handwriting choices, each shown in its own hand.
  Object.keys(window.FONTS).forEach((id) => $('font').appendChild(new Option(window.FONTS[id].name, id)));
  const loadedFonts = {};
  function showFont() {
    const f = window.FONTS[$('font').value] || window.FONTS.dancing;
    if (!loadedFonts[f.family] && window.FontFace) {
      loadedFonts[f.family] = new FontFace(f.family, `url(/static/fonts/${f.file})`, { weight: f.range })
        .load().then((face) => document.fonts.add(face)).catch(() => {});
    }
    $('font-sample').style.fontFamily = `"${f.family}", cursive`;
    $('font-sample').style.fontWeight = f.weight;
  }
  on('font', 'change', () => { draft.font = $('font').value; showFont(); touch(); });
  on('new', 'click', async () => {
    if (mayLeave()) await openNew((await call('POST', 'admin/hunts', { title: 'New hunt', year: new Date().getFullYear() })).id);
  });
  on('title', 'input', () => { draft.title = $('title').value; touch(); });
  on('year', 'input', () => { draft.year = Number($('year').value); touch(); });
  on('add', 'click', () => {
    draft.pages.push({ text: '', hold: false }); touch(); renderPages();
    $('pages').lastElementChild.querySelector('textarea').focus();
  });
  on('save', 'click', async () => { await save(); toast('Saved.'); });
  on('reload', 'click', () => { edit(state.hunts.find((h) => h.id === draft.id)); $('conflict').hidden = true; });
  on('preview', 'click', async () => {
    // Open the tab first: phones block one that opens after waiting for a save.
    const tab = window.open('', '_blank');
    try { await save(); } catch (err) { if (tab) tab.close(); throw err; }
    if (tab) tab.location = `${location.origin}/preview/${draft.id}`; else location.href = `/preview/${draft.id}`;
  });
  on('copy', 'click', async () => {
    $('link').focus(); $('link').setSelectionRange(0, 999);
    if (navigator.clipboard) await navigator.clipboard.writeText($('link').value); else document.execCommand('copy');
    toast('Link copied.');
  });
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
  check();
})();
