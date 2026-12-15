// Shared data model for pinpoint comments: ids, URL keys, validation and merge.
// Loaded as a classic script in the extension (content script, service worker,
// side panel) and with require() in the Node server and tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PinpointModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const STATUSES = ['open', 'working', 'done', 'wontfix'];
  const TEXT_LIMIT = 300;

  function rand(n) {
    const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let s = '';
    for (let i = 0; i < n; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  }

  function newId(prefix) {
    return (prefix || 'pp_') + Date.now().toString(36) + rand(5);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  // The key that decides which page a comment belongs to. The hash is dropped
  // unless it looks like a hash-router route (#/... or #!...), so in-page
  // anchors don't split one page into many.
  function normalizeUrl(raw) {
    if (!raw) return '';
    let u;
    try {
      u = new URL(raw);
    } catch (e) {
      return String(raw);
    }
    const hash = u.hash && /^#[!/]/.test(u.hash) ? u.hash : '';
    let path = u.pathname || '/';
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    const origin = u.origin && u.origin !== 'null' ? u.origin : u.protocol + '//' + u.host;
    return origin + path + u.search + hash;
  }

  function sameUrl(a, b) {
    return normalizeUrl(a) === normalizeUrl(b);
  }

  function trimText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().slice(0, TEXT_LIMIT);
  }

  function laterIso(a, b) {
    if (!a) return b || '';
    if (!b) return a;
    return a >= b ? a : b;
  }

  function earlierIso(a, b) {
    if (!a) return b || '';
    if (!b) return a;
    return a <= b ? a : b;
  }

  function present(v) {
    return v !== undefined && v !== null && v !== '';
  }

  function mergeReplies(a, b) {
    const byId = new Map();
    for (const r of (a || []).concat(b || [])) {
      if (r && r.id && !byId.has(r.id)) byId.set(r.id, r);
    }
    return Array.from(byId.values()).sort((x, y) =>
      x.at === y.at ? (x.id < y.id ? -1 : 1) : x.at < y.at ? -1 : 1
    );
  }

  // Merge two copies of the same comment. Replies are unioned by id, the most
  // recent status change wins, and descriptive fields keep the first non-empty
  // value. The result does not depend on which side is "local".
  function mergeComment(a, b) {
    if (!a) return b ? JSON.parse(JSON.stringify(b)) : a;
    if (!b) return JSON.parse(JSON.stringify(a));
    const pick = (k) => (present(a[k]) ? a[k] : b[k]);
    const as = a.statusAt || '';
    const bs = b.statusAt || '';
    let statusSide = a;
    if (bs > as || (bs === as && STATUSES.indexOf(b.status) > STATUSES.indexOf(a.status))) statusSide = b;
    const replies = mergeReplies(a.replies, b.replies);
    let updatedAt = laterIso(a.updatedAt, b.updatedAt);
    for (const r of replies) updatedAt = laterIso(updatedAt, r.at);
    return {
      id: a.id || b.id,
      url: pick('url'),
      pageTitle: pick('pageTitle'),
      selector: pick('selector'),
      selectorKind: pick('selectorKind'),
      tag: pick('tag'),
      role: pick('role'),
      elementText: present(a.elementText) ? a.elementText : b.elementText || '',
      rect: pick('rect'),
      screenshot: pick('screenshot'),
      text: pick('text'),
      author: pick('author'),
      status: statusSide.status || 'open',
      statusAt: laterIso(as, bs),
      createdAt: earlierIso(a.createdAt, b.createdAt),
      updatedAt,
      replies,
    };
  }

  function sameComment(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // Returns an error string, or '' when the comment is acceptable.
  function validate(c) {
    if (!c || typeof c !== 'object') return 'comment must be an object';
    if (!present(c.id)) return 'id is required';
    if (!present(c.url)) return 'url is required';
    if (typeof c.text !== 'string') return 'text must be a string';
    if (c.status && STATUSES.indexOf(c.status) < 0) return 'status must be one of ' + STATUSES.join(', ');
    if (c.replies && !Array.isArray(c.replies)) return 'replies must be an array';
    return '';
  }

  function makeReply(text, author) {
    return { id: newId('r_'), author: author || 'agent', text: String(text), at: nowIso() };
  }

  function addReply(c, text, author) {
    const reply = makeReply(text, author);
    const out = JSON.parse(JSON.stringify(c));
    out.replies = (out.replies || []).concat([reply]);
    out.updatedAt = reply.at;
    return out;
  }

  function setStatus(c, status) {
    if (STATUSES.indexOf(status) < 0) throw new Error('status must be one of ' + STATUSES.join(', '));
    const out = JSON.parse(JSON.stringify(c));
    out.status = status;
    out.statusAt = nowIso();
    out.updatedAt = out.statusAt;
    return out;
  }

  // The copy of a comment written into pages and returned to page scripts:
  // the screenshot is replaced by a flag to keep the page JSON small.
  function lite(c) {
    const out = Object.assign({}, c);
    out.hasScreenshot = present(c.screenshot);
    delete out.screenshot;
    return out;
  }

  return {
    STATUSES,
    TEXT_LIMIT,
    newId,
    nowIso,
    normalizeUrl,
    sameUrl,
    trimText,
    mergeComment,
    mergeReplies,
    sameComment,
    validate,
    makeReply,
    addReply,
    setStatus,
    lite,
  };
});
