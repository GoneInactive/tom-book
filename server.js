'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const samplePages = require('./sample-hunt');
const FONTS = require('./public/fonts');

const LIMITS = { text: 600, title: 80, pages: 100, hunts: 60, queued: 20, quick: 50, body: 256 * 1024 };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};
const PUBLIC = path.join(__dirname, 'public');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const newId = () => crypto.randomBytes(8).toString('hex');

function sameSecret(a, b) {
  const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

function cleanText(value, max, what) {
  if (typeof value !== 'string') throw new HttpError(400, `${what} must be text`);
  const text = value.replace(/\r\n?/g, '\n').trim();
  if (text.length > max) throw new HttpError(400, `${what} is too long (limit ${max} characters)`);
  return text;
}

function cleanPages(pages) {
  if (!Array.isArray(pages)) throw new HttpError(400, 'pages must be a list');
  if (pages.length > LIMITS.pages) throw new HttpError(400, `A hunt can have at most ${LIMITS.pages} pages`);
  const used = new Set();
  return pages.map((page, i) => {
    const text = cleanText(page && page.text, LIMITS.text, `Page ${i + 1}`);
    if (!text) throw new HttpError(400, `Page ${i + 1} is empty`);
    let id = /^[a-f0-9]{16}$/.test(page.id) ? page.id : newId();
    if (used.has(id)) id = newId();
    used.add(id);
    return { id, text, hold: page.hold === true };
  });
}

const cleanFont = (font) => (Object.hasOwn(FONTS, font) ? font : 'dancing');

function makeHunt(title, year, pages, font) {
  return { id: newId(), title, year, font: cleanFont(font), rev: 1, pages: cleanPages(pages) };
}

function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'book.json');
  let data;
  if (fs.existsSync(file)) {
    // A damaged file throws here on purpose: better not to start than to
    // overwrite years of hunts with an empty book.
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } else {
    const hunt = makeHunt('Sample hunt', 2027, samplePages);
    data = {
      secret: crypto.randomBytes(32).toString('hex'),
      bookKey: crypto.randomBytes(12).toString('hex'),
      hunts: [hunt], activeId: hunt.id,
      run: 1, goto: { seq: 0, pageId: null },
      at: { pageId: null, state: 'title' }, live: [], quick: [],
    };
  }
  if (!data.quick) data.quick = []; // books made before quick messages
  const save = () => {
    const tmp = `${file}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    fs.writeSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fs.renameSync(tmp, file);
  };
  save();
  return { data, save };
}

function createApp({ dataDir, password, trustProxy = false }) {
  if (!password || password.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters');
  const { data, save } = openStore(dataDir);
  const bookStreams = new Set();
  const adminStreams = new Set();
  const failures = new Map();
  let lastSeen = 0;

  // --- what each side sees -------------------------------------------------
  const activeHunt = () => data.hunts.find((h) => h.id === data.activeId);
  const isOnline = () => bookStreams.size > 0 && Date.now() - lastSeen < 70000;
  const bookView = () => {
    const { id, title, year, font, pages } = activeHunt();
    return {
      hunt: { id, title, year, font: cleanFont(font), pages }, run: data.run, goto: data.goto, at: data.at.pageId,
      live: data.live.filter((m) => m.status === 'queued').map(({ id: mid, text }) => ({ id: mid, text })),
    };
  };
  const adminView = () => ({
    hunts: data.hunts, activeId: data.activeId, live: data.live, quick: data.quick,
    book: { online: isOnline(), ...data.at }, bookPath: `/b/${data.bookKey}`,
  });
  const send = (res, payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
  const tellAdmins = () => { const v = adminView(); for (const r of adminStreams) send(r, v); };
  const tellBooks = () => { const v = bookView(); for (const r of bookStreams) send(r, v); };
  const changed = () => { save(); tellBooks(); tellAdmins(); };

  let wasOnline = false;
  const ticker = setInterval(() => {
    for (const r of [...bookStreams, ...adminStreams]) send(r, { ping: 1 });
    if (isOnline() !== wasOnline) { wasOnline = isOnline(); tellAdmins(); }
    for (const [ip, f] of failures) if (f.until < Date.now()) failures.delete(ip);
  }, 15000);
  ticker.unref();

  function openStream(req, res, set, view, onClose) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no',
    });
    set.add(res);
    send(res, view);
    res.on('close', () => { set.delete(res); if (onClose) onClose(); });
  }

  // --- sessions -------------------------------------------------------------
  // The password is part of the signing key, so changing it signs everyone out.
  const sign = (exp) => crypto.createHmac('sha256', `${data.secret}:${password}`).update(String(exp)).digest('hex');
  const isAdmin = (req) => {
    const m = /(?:^|;\s*)session=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie || '');
    return Boolean(m) && Number(m[1]) > Date.now() && sameSecret(m[2], sign(m[1]));
  };
  const clientIp = (req) => {
    // The last hop is the one our own proxy added; earlier ones can be forged.
    const hops = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',') : [];
    return (hops.length && hops[hops.length - 1].trim()) || req.socket.remoteAddress;
  };
  const cookie = (req, value, maxAge) => {
    const https = trustProxy && req.headers['x-forwarded-proto'] === 'https';
    return `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${https ? '; Secure' : ''}`;
  };
  function login(req, res, body) {
    const ip = clientIp(req);
    const f = failures.get(ip);
    if (f && f.count >= 8 && f.until > Date.now()) throw new HttpError(429, 'Too many tries. Wait ten minutes.');
    if (!sameSecret(body.password || '', password)) {
      failures.set(ip, { count: (f ? f.count : 0) + 1, until: Date.now() + 600000 });
      throw new HttpError(401, 'That is not the password.');
    }
    failures.delete(ip);
    const exp = Date.now() + 90 * 86400000;
    res.setHeader('Set-Cookie', cookie(req, `${exp}.${sign(exp)}`, 90 * 86400));
  }

  // --- actions --------------------------------------------------------------
  function goTo(pageId) { data.goto = { seq: data.goto.seq + 1, pageId }; }
  function startOver() {
    data.run += 1;
    goTo(null);
    data.at = { pageId: null, state: 'title' };
    data.live = data.live.filter((m) => m.status !== 'queued');
  }
  function findHunt(id) {
    const hunt = data.hunts.find((h) => h.id === id);
    if (!hunt) throw new HttpError(404, 'That hunt no longer exists.');
    return hunt;
  }
  function cleanYear(y) {
    if (!Number.isInteger(y) || y < 2000 || y > 2200) throw new HttpError(400, 'Enter a four-digit year.');
    return y;
  }

  const adminRoutes = {
    'POST hunts': (id, body) => {
      if (data.hunts.length >= LIMITS.hunts) throw new HttpError(400, 'Too many hunts. Delete one first.');
      const source = body.from === undefined ? null : findHunt(body.from);
      const hunt = source
        ? makeHunt(`Copy of ${source.title}`.slice(0, LIMITS.title), source.year, source.pages.map(({ text, hold }) => ({ text, hold })), source.font)
        : makeHunt(cleanText(body.title, LIMITS.title, 'Title') || 'New hunt', cleanYear(body.year), [{ text: 'Hello, Tom.' }]);
      data.hunts.push(hunt);
      return { id: hunt.id };
    },
    'PUT hunts': (id, body) => {
      const hunt = findHunt(id);
      if (body.rev !== hunt.rev) throw new HttpError(409, 'Someone else saved this hunt while you were editing.');
      const pages = cleanPages(body.pages);
      if (!pages.length) throw new HttpError(400, 'A hunt needs at least one page.');
      const title = cleanText(body.title, LIMITS.title, 'Title') || 'Untitled hunt';
      Object.assign(hunt, { title, year: cleanYear(body.year), font: cleanFont(body.font), pages, rev: hunt.rev + 1 });
      return { rev: hunt.rev, pages };
    },
    'DELETE hunts': (id) => {
      findHunt(id);
      if (id === data.activeId) throw new HttpError(400, 'This hunt is in the book. Put another one in first.');
      data.hunts = data.hunts.filter((h) => h.id !== id);
    },
    'POST activate': (id, body) => {
      const hunt = findHunt(body.id);
      hunt.archived = false;
      data.activeId = hunt.id;
      startOver();
    },
    'POST archive': (id, body) => {
      const hunt = findHunt(body.id);
      if (body.archived === true && hunt.id === data.activeId) throw new HttpError(400, 'This hunt is in the book. Put another one in first.');
      hunt.archived = body.archived === true;
    },
    'POST restart': () => startOver(),
    'POST turn': (id, body) => {
      const { pages } = activeHunt();
      const here = pages.findIndex((p) => p.id === data.at.pageId);
      // Leaving a live message always returns to the clue underneath it.
      const target = data.at.state === 'live' ? here : here + (body.back === true ? -1 : 1);
      if (target >= pages.length) throw new HttpError(400, 'That was the last page.');
      goTo(target < 0 ? null : pages[target].id);
    },
    'POST live': (id, body) => {
      const text = cleanText(body.text, LIMITS.text, 'Message');
      if (!text) throw new HttpError(400, 'Write something first.');
      if (data.live.filter((m) => m.status === 'queued').length >= LIMITS.queued) {
        throw new HttpError(400, 'Too many messages are already waiting.');
      }
      data.live = [...data.live, { id: newId(), text, sentAt: Date.now(), status: 'queued' }].slice(-40);
    },
    // A waiting message is cancelled; one already shown leaves the list.
    'DELETE live': (id) => { data.live = data.live.filter((m) => m.id !== id); },
    'POST quick': (id, body) => {
      const text = cleanText(body.text, LIMITS.text, 'Message');
      if (!text) throw new HttpError(400, 'Write something first.');
      if (data.quick.length >= LIMITS.quick) throw new HttpError(400, 'Too many quick messages. Delete one first.');
      data.quick.push({ id: newId(), text });
    },
    'PUT quick': (id, body) => {
      const quick = data.quick.find((q) => q.id === id);
      if (!quick) throw new HttpError(404, 'That quick message no longer exists.');
      const text = cleanText(body.text, LIMITS.text, 'Message');
      if (!text) throw new HttpError(400, 'Write something first.');
      quick.text = text;
    },
    'DELETE quick': (id) => { data.quick = data.quick.filter((q) => q.id !== id); },
  };

  function bookStatus(body) {
    lastSeen = Date.now();
    let dirty = false;
    const shown = Array.isArray(body.shown) ? body.shown : [];
    for (const m of data.live) {
      if (m.status === 'queued' && shown.includes(m.id)) { m.status = 'shown'; dirty = true; }
    }
    const known = body.pageId === null || activeHunt().pages.some((p) => p.id === body.pageId);
    if (body.run === data.run && known && ['title', 'writing', 'ready', 'live'].includes(body.state)
      && (body.pageId !== data.at.pageId || body.state !== data.at.state)) {
      data.at = { pageId: body.pageId, state: body.state };
      dirty = true;
    }
    if (dirty) save();
    if (dirty || isOnline() !== wasOnline) { wasOnline = isOnline(); tellAdmins(); }
  }

  // --- http -----------------------------------------------------------------
  function readJson(req) {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Send JSON');
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > LIMITS.body) { reject(new HttpError(413, 'Too large')); req.destroy(); } else chunks.push(c);
      });
      req.on('error', reject);
      req.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!body || typeof body !== 'object') throw new Error();
          resolve(body);
        } catch { reject(new HttpError(400, 'Bad JSON')); }
      });
    });
  }
  function sendJson(res, status, payload) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
  }
  function sendFile(res, name) {
    const file = path.join(PUBLIC, name);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new HttpError(404, 'Not found');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  }

  async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const parts = new URL(req.url, 'http://x').pathname.split('/').filter(Boolean);
    const [a, b, c, d] = parts;
    const get = req.method === 'GET';

    if (get && !a) return sendFile(res, 'control.html');
    if (get && a === 'healthz') return sendJson(res, 200, { ok: true });
    if (get && a === 'sw.js') return sendFile(res, 'sw.js');
    if (get && a === 'static') return sendFile(res, parts.slice(1).join('/'));
    if (get && a === 'b' && b && sameSecret(b, data.bookKey)) return sendFile(res, 'book.html');
    if (get && a === 'preview') {
      if (isAdmin(req)) return sendFile(res, 'book.html');
      res.writeHead(302, { Location: '/' }); // signed out, or opened from a home screen icon
      return res.end();
    }

    if (a === 'api' && b === 'book' && c && sameSecret(c, data.bookKey)) {
      if (get && d === 'events') {
        lastSeen = Date.now();
        openStream(req, res, bookStreams, bookView(), () => {
          if (isOnline() !== wasOnline) { wasOnline = isOnline(); tellAdmins(); }
        });
        wasOnline = isOnline();
        return tellAdmins();
      }
      if (req.method === 'POST' && d === 'status') {
        bookStatus(await readJson(req));
        return sendJson(res, 200, { ok: true });
      }
    }
    if (a === 'api' && b === 'login' && req.method === 'POST') {
      login(req, res, await readJson(req));
      return sendJson(res, 200, { ok: true });
    }
    if (a === 'api' && b === 'admin') {
      if (!isAdmin(req)) throw new HttpError(401, 'Please sign in.');
      if (get && c === 'session') return sendJson(res, 200, { ok: true });
      if (get && c === 'events') return openStream(req, res, adminStreams, adminView());
      if (get && c === 'hunts') return sendJson(res, 200, findHunt(d));
      if (req.method === 'POST' && c === 'logout') {
        res.setHeader('Set-Cookie', cookie(req, '', 0));
        return sendJson(res, 200, { ok: true });
      }
      const key = `${req.method} ${c}`;
      if (Object.hasOwn(adminRoutes, key)) {
        const body = req.method === 'DELETE' ? {} : await readJson(req);
        const result = adminRoutes[key](d, body) || { ok: true };
        changed();
        return sendJson(res, 200, result);
      }
    }
    throw new HttpError(404, 'Not found');
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!err.status) console.error(err);
      if (res.headersSent) return res.destroy();
      return sendJson(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong.' });
    });
  });
  server.on('close', () => clearInterval(ticker));
  return { server, data };
}

module.exports = { createApp };

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const { server, data } = createApp({
    dataDir: process.env.DATA_DIR || path.join(__dirname, 'data'),
    password: process.env.ADMIN_PASSWORD,
    trustProxy: process.env.TRUST_PROXY === '1',
  });
  server.listen(port, () => {
    console.log(`Control page: http://localhost:${port}/`);
    console.log(`The book:     http://localhost:${port}/b/${data.bookKey}`);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
}
