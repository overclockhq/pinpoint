const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../extension/lib/model.js');
const S = require('../extension/lib/sync.js');

let createServer;
test.before(async () => {
  ({ createServer } = await import('../server/server.mjs'));
});

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pinpoint-test-'));
}

function comment(over) {
  const now = M.nowIso();
  return Object.assign(
    {
      id: M.newId(), url: 'http://localhost:5173/settings#billing', pageTitle: 'Settings', selector: '#save', selectorKind: 'id',
      tag: 'button', role: 'button', elementText: 'Save', rect: { x: 1, y: 2, width: 3, height: 4 },
      screenshot: 'data:image/jpeg;base64,AAAA', text: 'Make this primary', author: 'you',
      status: 'open', statusAt: now, createdAt: now, updatedAt: now, replies: [],
    },
    over
  );
}

async function sync(state, base) {
  const result = await S.pushPull(state, fetch, base);
  return S.applySync(state, result).state;
}

async function withServer(fn) {
  const dataDir = tmpDir();
  const server = await createServer({ dataDir, port: 0 });
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    await fn({ server, base, dataDir });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('server binds to 127.0.0.1 only', async () => {
  await withServer(async ({ server }) => {
    assert.equal(server.address().address, '127.0.0.1');
  });
});

test('offline: the push fails, the comment stays pending, then syncs when the server is up', async () => {
  const c = comment();
  let state = { comments: { [c.id]: c }, pending: [c.id] };
  await assert.rejects(S.pushPull(state, fetch, 'http://127.0.0.1:1'));
  assert.deepEqual(state.pending, [c.id]);

  await withServer(async ({ base, dataDir }) => {
    state = await sync(state, base);
    assert.deepEqual(state.pending, []);
    const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'comments.json'), 'utf8'));
    assert.equal(onDisk.comments[0].id, c.id);
    assert.equal(onDisk.comments[0].screenshot, c.screenshot);
  });
});

test('a reply and status made on the server reach the extension on the next sync', async () => {
  await withServer(async ({ base }) => {
    const c = comment();
    let state = await sync({ comments: { [c.id]: c }, pending: [c.id] }, base);
    let r = await fetch(base + '/comments/' + c.id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reply: 'On it', status: 'working' }),
    });
    assert.equal(r.status, 200);
    state = await sync(state, base);
    assert.equal(state.comments[c.id].status, 'working');
    assert.equal(state.comments[c.id].replies.length, 1);
    assert.equal(state.comments[c.id].replies[0].text, 'On it');
    assert.equal(state.comments[c.id].replies[0].author, 'agent');
    // The pull is "lite", but the local screenshot is kept.
    assert.equal(state.comments[c.id].screenshot, c.screenshot);
  });
});

test('replies made on both sides while apart are all kept; the later status wins', async () => {
  await withServer(async ({ base }) => {
    const c = comment();
    let state = await sync({ comments: { [c.id]: c }, pending: [c.id] }, base);
    await fetch(base + '/comments/' + c.id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reply: { text: 'from agent', author: 'claude' } }),
    });
    await new Promise((r) => setTimeout(r, 5));
    let local = M.addReply(state.comments[c.id], 'from user', 'you');
    local = M.setStatus(local, 'done');
    state = { comments: { [c.id]: local }, pending: [c.id] };
    state = await sync(state, base);
    const texts = state.comments[c.id].replies.map((r) => r.text).sort();
    assert.deepEqual(texts, ['from agent', 'from user']);
    assert.equal(state.comments[c.id].status, 'done');
    const server = await (await fetch(base + '/comments/' + c.id)).json();
    assert.equal(server.replies.length, 2);
    assert.equal(server.status, 'done');
  });
});

test('a comment changed while its push was in flight stays pending', async () => {
  const c = comment();
  const state = { comments: { [c.id]: c }, pending: [c.id] };
  const changed = M.addReply(c, 'typed during sync', 'you');
  const result = { pushed: [{ id: c.id, sent: c, server: c }], remote: [M.lite(c)] };
  const next = S.applySync({ comments: { [c.id]: changed }, pending: [c.id] }, result).state;
  assert.deepEqual(next.pending, [c.id]);
  assert.equal(next.comments[c.id].replies.length, 1);
  assert.equal(S.applySync(state, result).state.pending.length, 0);
});

test('a local comment missing on the server (file reset) is queued again', () => {
  const c = comment();
  const next = S.applySync({ comments: { [c.id]: c }, pending: [] }, { pushed: [], remote: [] }).state;
  assert.deepEqual(next.pending, [c.id]);
});

test('GET /comments filters by ?status= and ?url= (hash anchors ignored, hash routes kept)', async () => {
  await withServer(async ({ base }) => {
    const a = comment({ url: 'https://example.com/docs#intro' });
    const b = comment({ url: 'https://example.com/docs', status: 'done' });
    const d = comment({ url: 'https://app.test/#/inbox' });
    await sync({ comments: { [a.id]: a, [b.id]: b, [d.id]: d }, pending: [a.id, b.id, d.id] }, base);
    const get = async (q) => (await fetch(base + '/comments' + q)).json();
    assert.deepEqual((await get('?status=open')).map((c) => c.id).sort(), [a.id, d.id].sort());
    assert.deepEqual((await get('?url=' + encodeURIComponent('https://example.com/docs'))).map((c) => c.id).sort(), [a.id, b.id].sort());
    assert.deepEqual((await get('?url=' + encodeURIComponent('https://app.test/#/inbox'))).map((c) => c.id), [d.id]);
    assert.deepEqual((await get('?url=' + encodeURIComponent('https://app.test/#/sent'))), []);
    const lite = await get('?lite=1');
    assert.equal(lite[0].screenshot, undefined);
    assert.equal(lite[0].hasScreenshot, true);
  });
});

test('POST validates and PATCH rejects bad status; unknown ids are 404', async () => {
  await withServer(async ({ base }) => {
    const post = (body) => fetch(base + '/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post({ text: 'no url' })).status, 400);
    const created = await post({ url: 'http://localhost/x', text: 'from an agent' });
    assert.equal(created.status, 201);
    const c = await created.json();
    assert.equal(c.status, 'open');
    const patch = (id, body) => fetch(base + '/comments/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await patch(c.id, { status: 'finished' })).status, 400);
    assert.equal((await patch('nope', { status: 'done' })).status, 404);
    // PATCH /comments with the id in the body also works.
    const r = await fetch(base + '/comments', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, status: 'wontfix' }) });
    assert.equal((await r.json()).status, 'wontfix');
  });
});

test('requests from web pages and rebinding hosts are refused', async () => {
  await withServer(async ({ server, base }) => {
    const port = server.address().port;
    const http = require('node:http');
    const status = (headers) =>
      new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: '/comments', headers }, (res) => {
          res.resume();
          resolve(res.statusCode);
        }).on('error', reject);
      });
    assert.equal(await status({ Origin: 'https://evil.example' }), 403);
    assert.equal(await status({ Host: 'evil.example:' + port }), 403);
    assert.equal(await status({ Origin: 'chrome-extension://abcdef' }), 200);
    assert.equal((await fetch(base + '/comments')).status, 200);
  });
});

test('mergeComment is order independent', () => {
  const c = comment();
  const x = M.setStatus(M.addReply(c, 'one', 'a'), 'working');
  const y = M.addReply(c, 'two', 'b');
  assert.deepEqual(M.mergeComment(x, y), M.mergeComment(y, x));
});

test('normalizeUrl', () => {
  assert.equal(M.normalizeUrl('https://a.com/x/#top'), 'https://a.com/x');
  assert.equal(M.normalizeUrl('https://a.com/#/route?q=1'), 'https://a.com/#/route?q=1');
  assert.equal(M.normalizeUrl('https://a.com/p?q=1'), 'https://a.com/p?q=1');
  assert.equal(M.normalizeUrl('file:///tmp/a.html'), 'file:///tmp/a.html');
});

test('one comment the server rejects does not block the others or the pull', async () => {
  await withServer(async ({ base }) => {
    const good = comment();
    const bad = comment({ text: 'x'.repeat(M.MAX_TEXT + 1) });
    // The server already holds an agent reply on `good` that must come down.
    await fetch(base + '/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(good) });
    await fetch(base + '/comments/' + good.id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reply: 'pulled anyway' }),
    });
    const state = { comments: { [bad.id]: bad, [good.id]: good }, pending: [bad.id, good.id] };
    const result = await S.pushPull(state, fetch, base);
    assert.deepEqual(result.failed.map((f) => f.id), [bad.id]);
    const next = S.applySync(state, result).state;
    assert.deepEqual(next.pending, [bad.id]);
    assert.equal(next.comments[good.id].replies[0].text, 'pulled anyway');
  });
});

test('HTTP replies are tagged via=http; oversized replies are refused', async () => {
  await withServer(async ({ base }) => {
    const c = comment();
    await fetch(base + '/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) });
    const patch = (body) => fetch(base + '/comments/' + c.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const ok = await (await patch({ reply: { text: 'hi', author: 'claude' } })).json();
    assert.equal(ok.replies[0].via, 'http');
    assert.equal(ok.replies[0].author, 'claude');
    assert.equal((await patch({ reply: 'y'.repeat(M.MAX_TEXT + 1) })).status, 400);
  });
});

test('POST repairs replies: null becomes [], replies without ids get ids and survive a merge', async () => {
  await withServer(async ({ base }) => {
    const post = async (body) =>
      (await fetch(base + '/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    const a = await post({ url: 'http://localhost/a', text: 'null replies', replies: null });
    assert.deepEqual(a.replies, []);
    const b = await post({ url: 'http://localhost/b', text: 'no ids', replies: [{ author: 'claude', text: 'first' }] });
    assert.equal(b.replies.length, 1);
    assert.ok(b.replies[0].id);
    const again = await post({ id: b.id, url: b.url, text: b.text });
    assert.equal(again.replies.length, 1);
  });
});

test('mergeComment: status and replies are order independent even when descriptive fields differ', () => {
  const c = comment();
  const x = M.setStatus(M.addReply(Object.assign({}, c, { pageTitle: 'A' }), 'one', 'a'), 'working');
  const y = M.addReply(Object.assign({}, c, { pageTitle: 'B' }), 'two', 'b');
  const xy = M.mergeComment(x, y);
  const yx = M.mergeComment(y, x);
  assert.equal(xy.status, yx.status);
  assert.deepEqual(xy.replies, yx.replies);
  assert.equal(xy.status, 'working');
});

test('delete in the extension while offline: the server copy becomes a tombstone and never comes back', async () => {
  await withServer(async ({ base }) => {
    const c = comment();
    let state = await sync({ comments: { [c.id]: c }, pending: [c.id] }, base);
    // Offline delete: stored locally, pending.
    state = { comments: { [c.id]: M.markDeleted(state.comments[c.id]) }, pending: [c.id] };
    await assert.rejects(S.pushPull(state, fetch, 'http://127.0.0.1:1'));
    state = await sync(state, base);
    assert.equal(state.comments[c.id].deleted, true);
    assert.equal(state.comments[c.id].text, undefined);
    assert.deepEqual(state.pending, []);
    // Hidden from agents by default, visible with ?deleted=1.
    assert.deepEqual(await (await fetch(base + '/comments')).json(), []);
    const all = await (await fetch(base + '/comments?deleted=1')).json();
    assert.equal(all[0].deleted, true);
    // A stale copy pushed again (another tab, an old client) cannot resurrect it.
    const r = await (await fetch(base + '/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) })).json();
    assert.equal(r.deleted, true);
    assert.equal(r.text, undefined);
  });
});

test('DELETE over HTTP reaches the extension; the deleted comment is not re-pushed', async () => {
  await withServer(async ({ base }) => {
    const c = comment();
    let state = await sync({ comments: { [c.id]: c }, pending: [c.id] }, base);
    const del = await fetch(base + '/comments/' + c.id, { method: 'DELETE' });
    assert.equal(del.status, 200);
    state = await sync(state, base);
    assert.equal(state.comments[c.id].deleted, true);
    assert.deepEqual(state.pending, []);
    assert.equal(state.comments[c.id].screenshot, undefined);
    // Replies and status changes on a deleted comment are refused.
    const p = await fetch(base + '/comments/' + c.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reply: 'late' }) });
    assert.equal(p.status, 410);
    assert.equal((await fetch(base + '/comments/nope', { method: 'DELETE' })).status, 404);
  });
});

test('a delete wins over a concurrent reply, whichever side merges first', () => {
  const c = comment();
  const replied = M.addReply(c, 'late reply', 'claude');
  const gone = M.markDeleted(c);
  assert.deepEqual(M.mergeComment(replied, gone), M.mergeComment(gone, replied));
  assert.equal(M.mergeComment(replied, gone).deleted, true);
});
