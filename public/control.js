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
      if (m.status === 'queued') {
        const cancel = document.createElement('button');
        cancel.className = 'quiet'; cancel.textContent = 'Cancel';
        cancel.onclick = () => call('DELETE', `admin/live/${m.id}`).catch(explain);
        status.append(cancel);
      }
      li.append(said, status);
      return li;
    }));
    $('link').value = $('open').href = location.origin + state.bookPath;
    $('setup-hint').hidden = online;

    const server = draft && state.hunts.find((h) => h.id === draft.id);
    if (!server) edit(active());
    else if (server.rev !== draft.rev && !dirty) edit(server);
    else renderPicker();
    $('conflict').hidden = !(server && dirty && server.rev > draft.rev);
  }

  // --- editing hunts ---------------------------------------------------------------
  function renderPicker() {
    fill($('pick'), state.hunts.map((h) => {
      const name = `${h.year}: ${h.title}${h.id === state.activeId ? ' (in the book)' : ''}`;
      return new Option(name, h.id, false, h.id === draft.id);
    }));
    const inBook = draft.id === state.activeId;
    $('activate').hidden = inBook; $('delete').hidden = inBook;
    $('save').disabled = !dirty;
    $('save').textContent = dirty ? 'Save' : 'Saved';
  }
  function edit(hunt) {
    draft = JSON.parse(JSON.stringify(hunt)); dirty = false;
    $('title').value = draft.title; $('year').value = draft.year;
    renderPages(); renderPicker();
  }
  function touch() { dirty = true; renderPicker(); }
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
    renderPicker(); $('conflict').hidden = true;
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
    await call('POST', 'admin/live', { text });
    if ($('live-text').value === text) $('live-text').value = '';
    toast(state.book.online ? 'Sent to the book.' : 'The book is offline. It will write this when it is back.');
  });
  on('pick', 'change', () => {
    if (mayLeave()) edit(state.hunts.find((h) => h.id === $('pick').value)); else renderPicker();
  });
  on('new', 'click', async () => {
    if (!mayLeave()) return;
    const { id } = await call('POST', 'admin/hunts', { title: 'New hunt', year: new Date().getFullYear() });
    const hunt = state.hunts.find((h) => h.id === id) || await call('GET', `admin/hunts/${id}`);
    if (!state.hunts.some((h) => h.id === id)) state.hunts.push(hunt);
    edit(hunt); $('title').select();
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
  on('activate', 'click', async () => {
    if (!confirm('Put this hunt in the book? The book goes back to its title page.')) return;
    await save(); await call('POST', 'admin/activate', { id: draft.id });
    toast('This hunt is now in the book.');
  });
  on('delete', 'click', async () => {
    if (!confirm(`Delete "${draft.title}" for good?`)) return;
    const { id } = draft;
    dirty = false; await call('DELETE', `admin/hunts/${id}`);
  });
  on('copy', 'click', async () => {
    $('link').focus(); $('link').setSelectionRange(0, 999);
    if (navigator.clipboard) await navigator.clipboard.writeText($('link').value); else document.execCommand('copy');
    toast('Link copied.');
  });
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
  check();
})();
