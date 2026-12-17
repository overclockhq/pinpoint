// Runs in the page's own JavaScript world so that agents driving the page
// (Claude in Chrome's javascript_tool, DevTools, Playwright) can call
// window.__pinpoint. It holds no data itself: list() reads the
// <script id="pinpoint-comments"> JSON that the content script keeps current,
// and writes are forwarded to the content script as DOM events.
(function () {
  if (window.__pinpoint && window.__pinpoint.version) return;
  const STATUSES = ['open', 'working', 'done', 'wontfix'];
  let seq = 0;
  const waiting = new Map();

  window.addEventListener('pinpoint:result', (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.detail);
    } catch (e) {
      return;
    }
    const w = waiting.get(msg.rid);
    if (!w) return;
    waiting.delete(msg.rid);
    clearTimeout(w.timer);
    if (msg.ok) w.resolve(msg.result);
    else w.reject(new Error(msg.error || 'pinpoint call failed'));
  });

  function call(op, args) {
    const rid = 'c' + ++seq + '_' + Date.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(rid);
        reject(new Error('pinpoint: no answer from the extension (is it enabled on this page?)'));
      }, 5000);
      waiting.set(rid, { resolve, reject, timer });
      window.dispatchEvent(new CustomEvent('pinpoint:call', { detail: JSON.stringify({ rid, op, args }) }));
    });
  }

  function read() {
    const el = document.getElementById('pinpoint-comments');
    if (!el) return [];
    try {
      const data = JSON.parse(el.textContent || '[]');
      return Array.isArray(data) ? data : data.comments || [];
    } catch (e) {
      return [];
    }
  }

  window.__pinpoint = Object.freeze({
    version: 1,
    statuses: STATUSES.slice(),
    // Comments pinned on this page. Optional filter: { status: 'open' }.
    list(filter) {
      const all = read();
      if (filter && filter.status) return all.filter((c) => c.status === filter.status);
      return all;
    },
    get(id) {
      return read().find((c) => c.id === id) || null;
    },
    // Adds a reply to the comment's thread. Resolves to the updated comment.
    reply(id, text, author) {
      if (typeof text !== 'string' || !text.trim()) return Promise.reject(new Error('reply text is empty'));
      return call('reply', { id, text, author: author || 'agent' });
    },
    // status: 'open' | 'working' | 'done' | 'wontfix'. Resolves to the updated comment.
    setStatus(id, status) {
      if (!STATUSES.includes(status)) return Promise.reject(new Error('status must be one of ' + STATUSES.join(', ')));
      return call('status', { id, status });
    },
    // Deletes the comment (everywhere, after sync). Resolves to { id, deleted: true }.
    remove(id) {
      return call('remove', { id });
    },
    // Scrolls to the pinned element and opens its thread.
    focus(id) {
      return call('focus', { id });
    },
    help:
      'window.__pinpoint: list(filter?) -> comments on this page; get(id); reply(id, text, author?) -> Promise; ' +
      'setStatus(id, "open"|"working"|"done"|"wontfix") -> Promise; remove(id) -> Promise; focus(id) -> Promise. ' +
      'Same data as <script type="application/json" id="pinpoint-comments">. Pins carry data-pinpoint-id.',
  });
})();
