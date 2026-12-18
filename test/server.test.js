'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');

const password = 'correct horse battery';
let dir, app, base, cookie;

async function call(method, url, body, headers = {}) {
  const res = await fetch(base + url, {
    method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}
const admin = (method, route, body) => call(method, `/api/admin/${route}`, body);
const book = (body) => call('POST', `/api/book/${app.data.bookKey}/status`, body);

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tom-book-'));
  app = createApp({ dataDir: dir, password });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
  cookie = '';
  const res = await call('POST', '/api/login', { password });
  cookie = res.headers.get('set-cookie').split(';')[0];
});
afterEach(() => { app.server.closeAllConnections(); app.server.close(); fs.rmSync(dir, { recursive: true }); });

test('strangers are kept out', async () => {
  const good = cookie;
  cookie = '';
  assert.equal((await admin('POST', 'live', { text: 'x' })).status, 401);
  assert.equal((await admin('GET', 'events')).status, 401);
  assert.equal((await call('GET', '/b/wrong')).status, 404);
  assert.equal((await call('GET', '/api/book/wrong/events')).status, 404);
  const preview = await fetch(`${base}/preview/x`, { redirect: 'manual' });
  assert.deepEqual([preview.status, preview.headers.get('location')], [302, '/']);
  assert.equal((await call('GET', '/static/..%2fserver.js')).status, 404);
  cookie = good.replace(/\d/, (d) => (d === '9' ? '8' : '9'));
  assert.equal((await admin('GET', 'session')).status, 401);
  cookie = good;
  assert.equal((await admin('GET', 'session')).status, 200);
});

test('password guessing is slowed down', async () => {
  for (let i = 0; i < 8; i++) assert.equal((await call('POST', '/api/login', { password: 'nope' })).status, 401);
  assert.equal((await call('POST', '/api/login', { password })).status, 429);
});

test('a live message waits until the book has shown it', async () => {
  await admin('POST', 'live', { text: '  Warmer!  ' });
  const [m] = app.data.live;
  assert.deepEqual([m.text, m.status], ['Warmer!', 'queued']);
  await book({ run: 1, pageId: null, state: 'live', shown: [m.id] });
  assert.equal(app.data.live[0].status, 'shown');
  assert.equal((await admin('POST', 'live', { text: ' ' })).status, 400);
  assert.equal((await admin('POST', 'live', { text: 'x'.repeat(601) })).status, 400);
});

test('turning: forward, back, from a live message, and past the end', async () => {
  const { pages } = app.data.hunts[0];
  await admin('POST', 'turn', {});
  assert.equal(app.data.goto.pageId, pages[0].id);
  await admin('POST', 'turn', {}); // a double click must not skip a clue
  assert.equal(app.data.goto.pageId, pages[0].id);
  await book({ run: 1, pageId: pages[3].id, state: 'live' });
  await admin('POST', 'turn', {});
  assert.equal(app.data.goto.pageId, pages[3].id);
  await book({ run: 1, pageId: pages[0].id, state: 'ready' });
  await admin('POST', 'turn', { back: true });
  assert.equal(app.data.goto.pageId, null);
  await book({ run: 1, pageId: pages.at(-1).id, state: 'ready' });
  assert.equal((await admin('POST', 'turn', {})).status, 400);
});

test('two people cannot overwrite each other', async () => {
  const hunt = app.data.hunts[0];
  const edit = { title: 'A', year: 2027, rev: hunt.rev, pages: [{ id: hunt.pages[0].id, text: 'Hi', hold: true }, { text: 'New' }] };
  const saved = await admin('PUT', `hunts/${hunt.id}`, edit);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.pages[0].id, edit.pages[0].id);
  assert.match(saved.body.pages[1].id, /^[a-f0-9]{16}$/);
  assert.equal((await admin('PUT', `hunts/${hunt.id}`, { ...edit, title: 'B' })).status, 409);
  assert.equal(hunt.title, 'A');
});

test('a new hunt goes in the book, and starting over ignores old reports', async () => {
  const { body } = await admin('POST', 'hunts', { title: 'Next', year: 2028 });
  assert.equal((await admin('DELETE', `hunts/${app.data.activeId}`)).status, 400);
  await admin('POST', 'activate', { id: body.id });
  assert.equal(app.data.activeId, body.id);
  assert.equal(app.data.run, 2);
  await book({ run: 1, pageId: app.data.hunts[1].pages[0].id, state: 'ready' });
  assert.equal(app.data.at.pageId, null);
});

test('a copy has the same pages but is a separate hunt', async () => {
  const [hunt] = app.data.hunts;
  const { body } = await admin('POST', 'hunts', { from: hunt.id });
  const copy = app.data.hunts.find((h) => h.id === body.id);
  assert.equal(copy.title, `Copy of ${hunt.title}`);
  assert.deepEqual(copy.pages.map((p) => [p.text, p.hold]), hunt.pages.map((p) => [p.text, p.hold]));
  assert.ok(copy.pages.every((p) => !hunt.pages.some((q) => q.id === p.id)));
  assert.equal((await admin('POST', 'hunts', { from: 'missing' })).status, 404);
});

test('archiving keeps a hunt, but never the one in the book', async () => {
  const { body: { id } } = await admin('POST', 'hunts', { title: 'Old', year: 2026 });
  const old = app.data.hunts.find((h) => h.id === id);
  assert.equal((await admin('POST', 'archive', { id: app.data.activeId, archived: true })).status, 400);
  await admin('POST', 'archive', { id, archived: true });
  assert.equal(old.archived, true);
  await admin('POST', 'archive', { id, archived: false });
  assert.equal(old.archived, false);
  await admin('POST', 'archive', { id, archived: true });
  await admin('POST', 'activate', { id });
  assert.deepEqual([old.archived, app.data.activeId], [false, id]);
});

test('quick messages can be saved, changed and deleted', async () => {
  await admin('POST', 'quick', { text: ' Warmer! ' });
  const [quick] = app.data.quick;
  assert.equal(quick.text, 'Warmer!');
  await admin('PUT', `quick/${quick.id}`, { text: 'Colder!' });
  assert.equal(app.data.quick[0].text, 'Colder!');
  assert.equal((await admin('PUT', 'quick/missing', { text: 'x' })).status, 404);
  assert.equal((await admin('POST', 'quick', { text: '' })).status, 400);
  await admin('DELETE', `quick/${quick.id}`);
  assert.equal(app.data.quick.length, 0);
});

test('each hunt has a handwriting, and the book is told which', async () => {
  const hunt = app.data.hunts[0];
  assert.equal(hunt.font, 'dancing');
  await admin('PUT', `hunts/${hunt.id}`, { ...hunt, font: 'kalam' });
  assert.equal(hunt.font, 'kalam');
  await admin('PUT', `hunts/${hunt.id}`, { ...hunt, font: 'comic sans' });
  assert.equal(hunt.font, 'dancing');
  const res = await fetch(`${base}/api/book/${app.data.bookKey}/events`);
  const reader = res.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  reader.cancel();
  assert.equal(JSON.parse(first.replace(/^data: /, '')).hunt.font, 'dancing');
});

test('sent messages can be cleared from the list', async () => {
  await admin('POST', 'live', { text: 'Hi' });
  const [m] = app.data.live;
  await book({ run: 1, pageId: null, state: 'live', shown: [m.id] });
  await admin('DELETE', `live/${m.id}`);
  assert.equal(app.data.live.length, 0);
});

test('everything survives a restart, and a damaged file is never overwritten', async () => {
  await admin('POST', 'live', { text: 'Remember me' });
  const again = createApp({ dataDir: dir, password });
  assert.equal(again.data.live[0].text, 'Remember me');
  assert.equal(again.data.bookKey, app.data.bookKey);
  const file = path.join(dir, 'book.json');
  fs.writeFileSync(file, '{broken');
  assert.throws(() => createApp({ dataDir: dir, password }));
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
});
