/* The book itself: which page is open, what happens on a tap, and keeping in
   touch with the server. Everything needed to finish a hunt is kept on the
   iPad, so it carries on if the Wi-Fi drops. */
(function () {
  'use strict';
  var parts = location.pathname.split('/');
  var preview = parts[1] === 'preview' ? parts[2] : null;
  var api = '/api/book/' + parts[2];
  var STORE = 'tom-book:' + parts[2];
  var HOLD_OPENS_AFTER = 20000; // a page held by the parents opens if they cannot be reached

  var $ = function (id) { return document.getElementById(id); };
  var paper = $('paper'), ink = $('ink'), snowCanvas = $('snow'), star = $('star');
  var ctx = ink.getContext('2d');
  var W = 0, H = 0;

  var book = null;       // latest from the server: { hunt, run, goto, live }
  var my = { run: 0, gotoSeq: 0, pageId: null, written: {}, seen: [] }; // kept on this iPad
  var live = null;       // message on screen over the current page
  var quill = null;      // writing in progress
  var busy = false, readyAt = 0, lastContact = 0, source = null, wish = null;

  function load() { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } }
  function keep() {
    if (preview) return;
    try { localStorage.setItem(STORE, JSON.stringify({ book: book, my: my })); } catch (e) { /* storage full or off */ }
  }
  function pages() { return book.hunt.pages; }
  function indexOf(id) { for (var i = 0; i < pages().length; i++) if (pages()[i].id === id) return i; return -1; }
  function page() { return pages()[indexOf(my.pageId)] || null; }
  function connected() { return Date.now() - lastContact < HOLD_OPENS_AFTER; }
  function held() { var p = page(); return Boolean(!preview && !live && p && p.hold && connected()); }

  // --- drawing ---------------------------------------------------------------
  function drawStill(target) { // the open page, fully written
    var c = target || ctx;
    c.clearRect(0, 0, W, H);
    if (live) Ink.draw(c, live.text, W, H);
    else if (page()) Ink.draw(c, page().text, W, H);
    else Paper.drawTitle(c, W, H, book.hunt.year);
  }
  function free(c) { c.width = c.height = 1; } // Safari is slow to release canvas memory
  function resize() {
    var ratio = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.round(window.innerWidth * ratio), h = Math.round(window.innerHeight * ratio);
    if (!w || !h || (w === W && h === H)) return;
    W = w; H = h;
    Ink.clearCache();
    Paper.drawPaper(paper, W, H);
    ink.width = W; ink.height = H;
    if (book) drawStill();
    if (quill) quill.cancel();
  }
  // The hunt's handwriting, once it has loaded.
  function setFont() {
    Ink.useFont(book.hunt.font).then(function (changed) {
      if (changed && !busy) { Ink.clearCache(); drawStill(); }
    }, function () { /* keeps the current hand */ });
  }
  function showStar() {
    var more = live || indexOf(my.pageId) < pages().length - 1;
    star.className = !busy && more && !held() ? 'on' : '';
  }

  // --- turning and writing -----------------------------------------------------
  function write(text) {
    $('reader').textContent = text;
    quill = Ink.write(ctx, text, W, H);
    report();
    return quill.done.then(function () { quill = null; });
  }
  function settle() {
    busy = false; readyAt = Date.now() + 500;
    keep(); report(); showStar();
    next();
  }
  // The words blow away as snow, then the next page writes itself, or, if it
  // has been read before, settles out of the snow. Snow blows towards where
  // the reader is going: to the right going forward, to the left going back.
  function open(change, back) {
    busy = true; showStar();
    var wind = back ? -1 : 1;
    return Snow.disperse(ink, snowCanvas, wind).then(function () {
      change();
      var fresh = live ? live.text : page() && my.written[my.pageId] !== page().text ? page().text : null;
      if (!live && page()) my.written[my.pageId] = page().text;
      keep();
      if (fresh !== null) return write(fresh);
      var still = document.createElement('canvas');
      still.width = W; still.height = H;
      drawStill(still.getContext('2d'));
      return Snow.assemble(ink, snowCanvas, still, wind).then(function () { free(still); });
    }).then(settle);
  }
  function openPage(id, back) { return open(function () { live = null; my.pageId = id; }, back); }

  function playLive(message) {
    my.seen = my.seen.concat(message.id).slice(-60);
    return open(function () { live = message; }, false);
  }

  // Does whatever is waiting, one thing at a time.
  function next() {
    if (busy || !book) return;
    if (book.run !== my.run) {
      my = { run: book.run, gotoSeq: book.goto.seq, pageId: null, written: {}, seen: my.seen };
      openPage(null, true);
      return;
    }
    if (wish) {
      var target = wish; wish = null;
      if (live || target.pageId !== my.pageId) {
        openPage(target.pageId, !live && indexOf(target.pageId) < indexOf(my.pageId));
        return;
      }
    }
    var fresh = book.live.filter(function (m) { return my.seen.indexOf(m.id) < 0; });
    if (fresh.length) playLive(fresh[0]);
  }

  function forward() {
    if (quill) { quill.hurry(); return; }
    if (busy || Date.now() < readyAt) return;
    if (live) { openPage(my.pageId, false); return; }
    if (held()) {
      ink.className = ''; void ink.offsetWidth; ink.className = 'nudge';
      return;
    }
    var to = pages()[indexOf(my.pageId) + 1];
    if (to) openPage(to.id, false);
  }
  function backward() {
    if (busy || live || my.pageId === null) return;
    var i = indexOf(my.pageId);
    openPage(i > 0 ? pages()[i - 1].id : null, true);
  }

  // --- touch -------------------------------------------------------------------
  var from = null, touched = 0;
  function press(x) { from = x; }
  function lift(x) {
    if (from === null || !book) return;
    var moved = x - from, start = from;
    from = null;
    if (moved > 60) backward();
    else if (moved < -60) forward();
    else if (start < window.innerWidth * 0.14) backward();
    else forward();
  }
  document.addEventListener('touchstart', function (e) { touched = Date.now(); if (e.touches.length === 1) press(e.touches[0].clientX); else from = null; e.preventDefault(); }, { passive: false });
  document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('touchend', function (e) { lift(e.changedTouches[0].clientX); });
  document.addEventListener('touchcancel', function () { from = null; });
  document.addEventListener('mousedown', function (e) { if (Date.now() - touched > 800) press(e.clientX); });
  document.addEventListener('mouseup', function (e) { if (Date.now() - touched > 800) lift(e.clientX); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('keydown', function (e) {
    if (!book) return;
    if (e.key === 'ArrowRight' || e.key === ' ') forward();
    if (e.key === 'ArrowLeft') backward();
  });

  // --- staying in touch --------------------------------------------------------
  function report() {
    if (preview || !book) return;
    var state = live ? 'live' : quill ? 'writing' : my.pageId === null ? 'title' : 'ready';
    fetch(api + '/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run: my.run, pageId: my.pageId, state: state, shown: my.seen })
    }).catch(function () { /* the next heartbeat tries again */ });
  }
  function receive(latest) {
    var first = !book, before = book && page(), font = book && book.hunt.font;
    book = latest;
    if (book.hunt.font !== font) setFont();
    if (first) begin(latest.at);
    if (my.run === book.run && book.goto.seq > my.gotoSeq) {
      my.gotoSeq = book.goto.seq; wish = book.goto;
      if (quill) quill.hurry();
    }
    var now = page();
    if (my.pageId !== null && !now) { // the open page was deleted
      my.pageId = null;
      if (!busy) drawStill();
    } else if (!busy && !live && now && before && before.text !== now.text) { // or edited
      my.written[now.id] = now.text; drawStill();
    } else if (!busy && my.pageId === null && !live) drawStill();
    keep(); report(); showStar(); next();
  }
  // A new iPad picks up where the last one was.
  function begin(at) {
    $('notice').hidden = true;
    if (my.run !== book.run) {
      my = { run: book.run, gotoSeq: book.goto.seq, pageId: at || null, written: {}, seen: [] };
      for (var i = 0; i <= indexOf(my.pageId); i++) my.written[pages()[i].id] = pages()[i].text;
    }
    drawStill(); showStar();
  }
  function connect() {
    if (source) source.close();
    source = new EventSource(api + '/events');
    var opened = Date.now();
    source.openedAt = opened;
    source.onmessage = function (e) {
      lastContact = Date.now();
      var msg = JSON.parse(e.data);
      if (!msg.ping) receive(msg);
    };
  }
  function checkConnection() {
    var quiet = Date.now() - Math.max(lastContact, source ? source.openedAt : 0);
    if (!source || (source.readyState === 2 && quiet > 4000) || quiet > 40000) connect();
    showStar();
  }

  function stayAwake() { // newer iPads only; otherwise Auto-Lock must be set to Never
    if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(function () {});
  }

  function start() {
    resize();
    window.addEventListener('resize', function () { setTimeout(resize, 150); });
    if (preview) {
      $('preview-note').hidden = false;
      fetch('/api/admin/hunts/' + preview, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error();
        return r.json();
      }).then(function (hunt) {
        book = { hunt: hunt, run: 0, goto: { seq: 0 }, live: [] };
        drawStill(); showStar(); setFont();
      }).catch(function () { $('notice').hidden = false; $('notice').textContent = 'This preview could not be opened. Sign in on the control page and try again.'; });
      return;
    }
    var saved = load();
    if (saved && saved.book) {
      my = saved.my; book = saved.book;
      if (my.pageId !== null && !page()) my.pageId = null;
      begin(null);
      setFont();
    } else {
      setTimeout(function () {
        if (!book) { $('notice').hidden = false; $('notice').textContent = 'The book needs Wi-Fi the first time it is opened.'; }
      }, 8000);
    }
    connect(); stayAwake();
    setInterval(checkConnection, 5000);
    setInterval(report, 25000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { checkConnection(); stayAwake(); }
    });
    if (navigator.serviceWorker) navigator.serviceWorker.register('/sw.js').catch(function () {});
  }

  Ink.loadFont('dancing').then(start, start); // also the title page's lettering
})();
