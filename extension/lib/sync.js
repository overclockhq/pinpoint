// Sync between the extension's store and the local pinpoint server.
// The network part (pushPull) and the state part (applySync) are split so the
// service worker can run the network calls outside its write lock and then
// merge the result into whatever the store holds by then.
(function (root, factory) {
  const model = typeof module === 'object' && module.exports ? require('./model.js') : root.PinpointModel;
  const api = factory(model);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PinpointSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (model) {
  async function request(fetchImpl, url, opts, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 2000) : null;
    try {
      const res = await fetchImpl(url, Object.assign({}, opts, ctrl ? { signal: ctrl.signal } : {}));
      if (!res.ok) throw new Error(opts && opts.method ? opts.method + ' ' + url + ': ' + res.status : 'GET ' + url + ': ' + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Push every pending comment, then pull the server's list (without
  // screenshots). A comment the server rejects is reported in `failed` and
  // stays pending; it never blocks the others or the pull. Throws only when
  // the server cannot be reached at all.
  async function pushPull(snapshot, fetchImpl, base) {
    const pushed = [];
    const failed = [];
    for (const id of snapshot.pending || []) {
      const c = snapshot.comments[id];
      if (!c) continue;
      try {
        const server = await request(fetchImpl, base + '/comments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(c),
        });
        pushed.push({ id, sent: c, server });
      } catch (e) {
        failed.push({ id, error: e.message });
      }
    }
    // deleted=1: tombstones must come down too, or a delete made over HTTP
    // would look like a reset server file and the comment would be re-pushed.
    const remote = await request(fetchImpl, base + '/comments?lite=1&deleted=1', { method: 'GET' });
    return { pushed, remote, failed };
  }

  // Merge a pushPull result into the current state. A pushed id leaves the
  // pending list only if it did not change locally while the push was in
  // flight. A local comment the server does not have (its file was reset) is
  // queued to be pushed again.
  function applySync(state, result) {
    const comments = Object.assign({}, state.comments);
    const pending = new Set(state.pending || []);
    let changed = false;
    for (const p of result.pushed) {
      const before = comments[p.id];
      const merged = model.mergeComment(before, p.server);
      if (!before || !model.sameComment(before, merged)) {
        comments[p.id] = merged;
        changed = true;
      }
      if (before && p.sent && model.sameComment(before, p.sent)) pending.delete(p.id);
    }
    const seen = new Set();
    for (const r of result.remote) {
      seen.add(r.id);
      const before = comments[r.id];
      const merged = model.mergeComment(before, r);
      if (merged.hasScreenshot !== undefined) delete merged.hasScreenshot;
      if (!before || !model.sameComment(before, merged)) {
        comments[r.id] = merged;
        changed = true;
      }
    }
    for (const id of Object.keys(comments)) {
      if (!seen.has(id) && !pending.has(id)) {
        pending.add(id);
        changed = true;
      }
    }
    return { state: { comments, pending: Array.from(pending) }, changed };
  }

  return { pushPull, applySync };
});
