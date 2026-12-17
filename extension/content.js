// pinpoint content script (isolated world): pick mode, pins, comment threads,
// re-attaching pins after reloads and SPA route changes, the page JSON for
// agents, and the bridge for window.__pinpoint calls from main-world.js.
(() => {
  const prev = window.__pinpointContent;
  if (prev && prev.alive()) return;
  if (prev) prev.teardown();

  const M = window.PinpointModel;
  const Sel = window.PinpointSelector;
  const STATUS_LABEL = { open: 'Open', working: 'Working', done: 'Done', wontfix: "Won't fix" };

  let pageUrl = location.href;
  let all = {};
  let page = [];
  let server = null;
  let picking = false;
  let hoverEl = null;
  let openId = null;
  let draft = null;
  const resolved = new Map();
  const pins = new Map();
  const timers = [];

  const alive = () => {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  };

  // ---- overlay root ----------------------------------------------------------

  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.pp {
  --bg: #ffffff; --fg: #1c1c1e; --muted: #5d5d66; --line: #e3e3e8; --field: #f4f4f6;
  --accent: #c2410c; --accent-soft: rgba(194, 65, 12, 0.07); --ink: #1c1c1e; --ink-fg: #ffffff;
  --shadow: 0 6px 24px rgba(16, 16, 20, 0.14), 0 1px 3px rgba(16, 16, 20, 0.10);
  font: 13px/1.45 ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  color: var(--fg); -webkit-font-smoothing: antialiased; letter-spacing: 0;
}
@media (prefers-color-scheme: dark) {
  .pp {
    --bg: #1e1e21; --fg: #ececef; --muted: #a3a3ad; --line: #36363c; --field: #29292d;
    --accent: #fb8c4b; --accent-soft: rgba(251, 140, 75, 0.10); --ink: #ececef; --ink-fg: #1e1e21;
    --shadow: 0 6px 24px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.4);
  }
}
.hover { position: fixed; pointer-events: none; border: 1.5px solid var(--accent); background: var(--accent-soft); border-radius: 3px; }
.hover-tag { position: absolute; left: -1.5px; bottom: 100%; margin-bottom: 3px; padding: 1px 6px; border-radius: 3px;
  background: var(--accent); color: #fff; font-size: 11px; line-height: 16px; white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (prefers-color-scheme: dark) { .hover-tag { color: #1e1e21; } }
.glass { position: fixed; inset: 0; cursor: crosshair; background: transparent; }
.hint { position: fixed; left: 50%; top: 12px; translate: -50% 0; padding: 6px 12px; border-radius: 6px;
  background: var(--bg); color: var(--fg); border: 1px solid var(--line); box-shadow: var(--shadow); font-size: 12px; pointer-events: none; }
.hint kbd { font: inherit; padding: 0 4px; border: 1px solid var(--line); border-radius: 3px; background: var(--field); }
.pop { position: fixed; width: 300px; max-width: calc(100vw - 16px); background: var(--bg); color: var(--fg);
  border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); padding: 12px; }
.row { display: flex; align-items: center; gap: 8px; }
.grow { flex: 1; min-width: 0; }
.num { font-weight: 600; font-variant-numeric: tabular-nums; }
.muted { color: var(--muted); }
.small { font-size: 11.5px; }
.quote { margin-top: 2px; color: var(--muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.body { margin: 10px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.notice { margin-top: 10px; padding: 8px 10px; border-radius: 6px; background: var(--field); font-size: 12px; }
.notice b { font-weight: 600; }
.seg { display: flex; gap: 2px; margin-top: 10px; padding: 2px; border-radius: 6px; background: var(--field); }
.seg button { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 24px; padding: 0 4px;
  border: 0; border-radius: 4px; background: transparent; color: var(--muted); font: inherit; font-size: 11.5px; cursor: pointer; white-space: nowrap; }
.seg button:hover { color: var(--fg); }
.seg button[aria-pressed="true"] { background: var(--bg); color: var(--fg); box-shadow: 0 0 0 1px var(--line); }
.dotmark { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.s-open { background: #c2410c; } .s-working { background: #1d4ed8; } .s-done { background: #15803d; } .s-wontfix { background: #63636b; }
.replies { margin-top: 10px; border-top: 1px solid var(--line); max-height: 220px; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
.reply { padding: 8px 0 0; }
.reply + .reply { border-top: 1px solid var(--line); margin-top: 8px; }
.who { font-weight: 600; font-size: 12px; }
.when { font-variant-numeric: tabular-nums; }
.reply .text { margin-top: 1px; white-space: pre-wrap; overflow-wrap: anywhere; }
textarea { display: block; width: 100%; margin-top: 10px; min-height: 56px; max-height: 160px; resize: vertical; padding: 7px 9px;
  border: 1px solid var(--line); border-radius: 6px; background: var(--field); color: var(--fg); font: inherit; caret-color: var(--accent); }
textarea::placeholder { color: var(--muted); }
textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; border-color: transparent; }
.actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; margin-top: 8px; }
.btn { height: 28px; padding: 0 12px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg);
  font: inherit; font-weight: 500; cursor: pointer; }
.btn:hover { background: var(--field); }
.btn.primary { background: var(--ink); color: var(--ink-fg); border-color: var(--ink); }
.btn.primary:hover { opacity: 0.88; }
.btn:disabled { opacity: 0.5; cursor: default; }
.btn.danger { color: #b91c1c; border-color: transparent; background: transparent; padding: 0 6px; }
.btn.danger:hover { background: var(--field); }
@media (prefers-color-scheme: dark) { .btn.danger { color: #f87171; } }
.icon { width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 4px;
  background: transparent; color: var(--muted); cursor: pointer; padding: 0; flex: none; }
.icon:hover { background: var(--field); color: var(--fg); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.foot { margin-top: 8px; display: flex; gap: 8px; justify-content: space-between; color: var(--muted); font-size: 11px; }
.link { border: 0; padding: 0; background: none; color: var(--muted); font: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.link:hover { color: var(--fg); }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; user-select: all; }
.err { color: #b91c1c; font-size: 11.5px; margin-top: 6px; }
@media (prefers-color-scheme: dark) { .err { color: #f87171; } }
::selection { background: var(--accent-soft); color: inherit; }
`;

  const PIN_CSS = `
:host { all: initial; }
.pin { display: inline-flex; align-items: center; gap: 6px; font: 600 11px/1 ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
.dot { width: 20px; height: 20px; border-radius: 50%; border: 2px solid #ffffff; color: #ffffff; display: inline-flex; align-items: center;
  justify-content: center; padding: 0; cursor: pointer; font: inherit; font-variant-numeric: tabular-nums;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); }
.dot:hover, .dot[aria-expanded="true"] { border-color: #1c1c1e; }
.dot:focus-visible { outline: 2px solid #c2410c; outline-offset: 2px; }
.s-open { background: #c2410c; } .s-working { background: #1d4ed8; } .s-done { background: #15803d; } .s-wontfix { background: #63636b; }
.label { max-width: 220px; padding: 3px 8px; border-radius: 4px; background: #ffffff; color: #3f3f46; border: 1px solid #e3e3e8;
  font-weight: 400; font-size: 11.5px; line-height: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }
.label b { font-weight: 600; color: #1c1c1e; }
@media (prefers-color-scheme: dark) {
  .dot { border-color: #1e1e21; }
  .dot:hover, .dot[aria-expanded="true"] { border-color: #ececef; }
  .label { background: #1e1e21; color: #a3a3ad; border-color: #36363c; }
  .label b { color: #ececef; }
}
`;

  const ICON_CLOSE =
    '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/></svg>';

  const root = document.createElement('pinpoint-root');
  root.setAttribute(
    'style',
    'all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important; display: block !important; contain: style !important;'
  );
  // The running build, so an agent can tell whether a reload took effect.
  root.setAttribute('data-pinpoint-version', chrome.runtime.getManifest().version);
  const shadow = root.attachShadow({ mode: 'open' });
  shadow.innerHTML =
    '<style>' + CSS + '</style>' +
    '<div class="pp">' +
    '<div class="glass" hidden></div>' +
    '<div class="hover" hidden><span class="hover-tag"></span></div>' +
    '<div class="hint" hidden role="status">Click an element to comment · <kbd>↑</kbd><kbd>↓</kbd> parent / child · <kbd>Esc</kbd> to stop</div>' +
    '<slot></slot>' +
    '<div class="pop" hidden role="dialog" aria-label="pinpoint comment"></div>' +
    '</div>';
  const $ = (s) => shadow.querySelector(s);
  const glass = $('.glass');
  const hoverBox = $('.hover');
  const hoverTag = $('.hover-tag');
  const hint = $('.hint');
  const pop = $('.pop');

  function ensureRoot() {
    if (!root.isConnected) document.documentElement.appendChild(root);
  }

  const isOurs = (n) =>
    !!n && (n === root || (n.nodeType === 1 && (n.tagName === 'PINPOINT-PIN' || n.id === 'pinpoint-comments')) || root.contains(n));

  // ---- messaging ---------------------------------------------------------------

  function send(msg) {
    return new Promise((resolve, reject) => {
      if (!alive()) return reject(new Error('pinpoint was reloaded; refresh this page'));
      chrome.runtime.sendMessage(msg, (res) => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(err.message));
        if (!res || !res.ok) return reject(new Error((res && res.error) || 'no answer'));
        resolve(res);
      });
    });
  }

  function putLocal(c) {
    all = Object.assign({}, all, { [c.id]: c });
    refresh();
  }

  // ---- page data for agents ------------------------------------------------------

  function pageJson() {
    return JSON.stringify(
      page.map((c, i) =>
        Object.assign(M.lite(c), { number: i + 1, attached: !!resolved.get(c.id), detached: !resolved.get(c.id) })
      ),
      null,
      1
    );
  }

  function writeJson() {
    let tag = document.getElementById('pinpoint-comments');
    if (!page.length) {
      if (tag) tag.remove();
      return;
    }
    if (!tag) {
      tag = document.createElement('script');
      tag.type = 'application/json';
      tag.id = 'pinpoint-comments';
      (document.head || document.documentElement).appendChild(tag);
    }
    const text = pageJson();
    if (tag.textContent !== text) tag.textContent = text;
  }

  // ---- re-attach -------------------------------------------------------------------

  function visible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }

  function reattach() {
    for (const c of page) {
      const hit = Sel.resolve(c, document);
      resolved.set(c.id, hit && visible(hit.el) ? hit.el : null);
    }
    for (const id of Array.from(resolved.keys())) if (!page.find((c) => c.id === id)) resolved.delete(id);
  }

  // ---- pins ------------------------------------------------------------------------

  function makePin(id) {
    const host = document.createElement('pinpoint-pin');
    host.setAttribute('data-pinpoint-id', id);
    host.setAttribute('style', 'all: initial !important; position: fixed !important; display: block !important; z-index: 1 !important;');
    const s = host.attachShadow({ mode: 'open' });
    s.innerHTML = '<style>' + PIN_CSS + '</style><span class="pin"><button class="dot" type="button"></button><span class="label" hidden></span></span>';
    const open = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (openId === id && !draft) closePop();
      else openThread(id);
    };
    s.querySelector('.dot').addEventListener('click', open);
    s.querySelector('.label').addEventListener('click', open);
    root.appendChild(host);
    pins.set(id, host);
    return host;
  }

  function renderPins() {
    for (const [id, host] of pins) {
      if (!page.find((c) => c.id === id)) {
        host.remove();
        pins.delete(id);
      }
    }
    page.forEach((c, i) => {
      const host = pins.get(c.id) || makePin(c.id);
      const el = resolved.get(c.id);
      const s = host.shadowRoot;
      const dot = s.querySelector('.dot');
      const label = s.querySelector('.label');
      const n = String(i + 1);
      const state = el ? 'attached' : 'detached';
      if (dot.textContent !== n) dot.textContent = n;
      dot.className = 'dot s-' + c.status;
      dot.setAttribute('aria-expanded', openId === c.id ? 'true' : 'false');
      const aria =
        'pinpoint comment ' + n + ' (' + STATUS_LABEL[c.status] + (el ? '' : ', detached') + '): ' + c.text;
      if (dot.getAttribute('aria-label') !== aria) dot.setAttribute('aria-label', aria);
      host.setAttribute('data-pinpoint-status', c.status);
      host.setAttribute('data-pinpoint-state', state);
      if (el) {
        label.hidden = true;
      } else {
        label.hidden = false;
        label.innerHTML = '';
        const b = document.createElement('b');
        b.textContent = 'Detached';
        label.append(b, ' · ' + (c.elementText ? '“' + c.elementText.slice(0, 60) + '”' : c.text.slice(0, 60)));
      }
    });
    positionPins();
  }

  function positionPins() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const perEl = new Map();
    let detachedRow = 0;
    page.forEach((c) => {
      const host = pins.get(c.id);
      if (!host) return;
      const el = resolved.get(c.id);
      let x;
      let y;
      let style_right = 16;
      let show = true;
      if (el && el.isConnected) {
        const r = el.getBoundingClientRect();
        const k = perEl.get(el) || 0;
        perEl.set(el, k + 1);
        x = Math.min(Math.max(r.right - 12 - k * 22, 2), vw - 24);
        y = Math.min(Math.max(r.top - 8, 2), vh - 24);
        show = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
      } else {
        const perCol = Math.max(1, Math.floor((vh - 24) / 30));
        const col = Math.floor(detachedRow / perCol);
        x = null;
        y = vh - 36 - (detachedRow % perCol) * 30;
        style_right = 16 + col * 250;
        detachedRow++;
      }
      const style = host.style;
      if (x === null) {
        style.setProperty('left', 'auto', 'important');
        style.setProperty('right', style_right + 'px', 'important');
      } else {
        style.setProperty('right', 'auto', 'important');
        style.setProperty('left', Math.round(x) + 'px', 'important');
      }
      style.setProperty('top', Math.round(y) + 'px', 'important');
      style.setProperty('visibility', show ? 'visible' : 'hidden', 'important');
    });
    if (!pop.hidden) placePop();
  }

  // ---- popover -----------------------------------------------------------------------

  function anchorRect() {
    if (draft) return draft.el.isConnected ? draft.el.getBoundingClientRect() : draft.rect;
    const host = openId && pins.get(openId);
    return host ? host.getBoundingClientRect() : null;
  }

  function placePop() {
    const a = anchorRect();
    if (!a) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = pop.offsetWidth || 300;
    const h = pop.offsetHeight || 200;
    let left = Math.min(Math.max(8, a.left), vw - w - 8);
    let top = a.bottom + 8;
    if (top + h > vh - 8) top = a.top - h - 8;
    if (top < 8) top = Math.max(8, Math.min(vh - h - 8, a.top + 8));
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function closeButton() {
    const b = el('button', 'icon');
    b.type = 'button';
    b.setAttribute('aria-label', 'Close');
    b.innerHTML = ICON_CLOSE;
    b.addEventListener('click', closePop);
    return b;
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function closePop() {
    pop.hidden = true;
    pop.innerHTML = '';
    const was = openId;
    openId = null;
    draft = null;
    if (was) renderPins();
  }

  function submitOnModEnter(textarea, fn) {
    textarea.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        fn();
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closePop();
      }
      ev.stopPropagation();
    });
    textarea.addEventListener('keyup', (ev) => ev.stopPropagation());
    textarea.addEventListener('keypress', (ev) => ev.stopPropagation());
  }

  function openDraft(target, noShot) {
    openId = null;
    const info = Sel.buildSelector(target, document);
    const r = target.getBoundingClientRect();
    draft = {
      el: target,
      info,
      text: Sel.visibleText(target),
      rect: {
        x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height),
        docX: Math.round(r.left + window.scrollX), docY: Math.round(r.top + window.scrollY),
        viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, devicePixelRatio: window.devicePixelRatio,
      },
      screenshot: '',
    };
    const d = draft;
    pop.innerHTML = '';
    const head = el('div', 'row');
    const title = el('div', 'grow');
    title.append(el('div', 'num', 'New comment'));
    title.append(el('div', 'quote', '<' + info.tag + '>' + (d.text ? ' “' + d.text + '”' : '')));
    head.append(title, closeButton());
    const ta = el('textarea');
    ta.placeholder = 'What should change here?';
    ta.setAttribute('aria-label', 'Comment');
    const actions = el('div', 'actions');
    const hintText = el('span', 'muted small grow', '⌘/Ctrl + Enter');
    const cancel = el('button', 'btn', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', closePop);
    const save = el('button', 'btn primary', 'Comment');
    save.type = 'button';
    const err = el('div', 'err');
    err.hidden = true;
    // Chrome only allows the capture after its own shortcut or a toolbar
    // click (activeTab); the in-page Alt+C fallback can't take one.
    const shotNote = el('div', 'muted small', 'No screenshot: Chrome allows one only via the toolbar button or its Alt+C shortcut.');
    shotNote.style.marginTop = '6px';
    shotNote.hidden = !noShot;
    const submit = async () => {
      const text = ta.value.trim();
      if (!text || draft !== d) return;
      save.disabled = true;
      const now = M.nowIso();
      const c = {
        id: M.newId(), url: location.href, pageTitle: document.title, selector: info.selector, selectorKind: info.kind,
        tag: info.tag, role: info.role, elementText: d.text, rect: d.rect, screenshot: await d.shot, text, author: 'you',
        status: 'open', statusAt: now, createdAt: now, updatedAt: now, replies: [],
      };
      try {
        await send({ type: 'create', comment: c });
        draft = null;
        putLocal(c);
        openThread(c.id);
      } catch (e) {
        save.disabled = false;
        err.hidden = false;
        err.textContent = 'Could not save: ' + e.message;
      }
    };
    save.addEventListener('click', submit);
    submitOnModEnter(ta, submit);
    actions.append(hintText, cancel, save);
    pop.append(head, ta, shotNote, err, actions);
    pop.hidden = false;
    placePop();
    ta.focus();
    return d;
  }

  function renderThread(c) {
    const prevTa = pop.querySelector('textarea');
    const keep = prevTa ? { value: prevTa.value, focused: shadow.activeElement === prevTa, s: prevTa.selectionStart, e: prevTa.selectionEnd } : null;
    const prevList = pop.querySelector('.replies');
    const prevScroll = prevList ? prevList.scrollTop : 0;
    const atBottom = prevList ? prevList.scrollTop + prevList.clientHeight >= prevList.scrollHeight - 4 : true;
    const n = page.indexOf(c) + 1;
    const attached = !!resolved.get(c.id);
    pop.innerHTML = '';

    const head = el('div', 'row');
    const title = el('div', 'grow');
    const t1 = el('div', 'row');
    t1.append(el('span', 'num', 'Comment ' + n), el('span', 'muted small', '· ' + c.author + ' · ' + fmtTime(c.createdAt)));
    title.append(t1, el('div', 'quote', '<' + (c.tag || '?') + '>' + (c.elementText ? ' “' + c.elementText + '”' : '')));
    head.append(title, closeButton());

    const body = el('p', 'body', c.text);
    const parts = [head, body];
    if (!attached) {
      const note = el('div', 'notice');
      const b = el('b', '', 'Detached. ');
      note.append(b, 'The element is no longer on this page. ' + (c.elementText ? 'Saved text: “' + c.elementText + '”' : 'It had no text.'));
      parts.push(note);
    }

    const seg = el('div', 'seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Status');
    for (const s of M.STATUSES) {
      const b = el('button');
      b.type = 'button';
      b.setAttribute('aria-pressed', c.status === s ? 'true' : 'false');
      b.append(el('span', 'dotmark s-' + s), STATUS_LABEL[s]);
      b.addEventListener('click', async () => {
        if (c.status === s) return;
        try {
          const r = await send({ type: 'status', id: c.id, status: s });
          putLocal(r.comment);
        } catch (e) {
          showErr(e);
        }
      });
      seg.append(b);
    }
    parts.push(seg);

    if (c.replies && c.replies.length) {
      const list = el('div', 'replies');
      list.setAttribute('aria-label', 'Replies');
      for (const r of c.replies) {
        const item = el('div', 'reply');
        item.setAttribute('data-reply-id', r.id);
        const meta = el('div', 'row');
        meta.append(el('span', 'who', r.author), el('span', 'muted small when', fmtTime(r.at)));
        item.append(meta, el('div', 'text', r.text));
        list.append(item);
      }
      parts.push(list);
    }

    const ta = el('textarea');
    ta.placeholder = 'Reply';
    ta.setAttribute('aria-label', 'Reply');
    ta.style.minHeight = '40px';
    const err = el('div', 'err');
    err.hidden = true;
    const showErr = (e) => {
      err.hidden = false;
      err.textContent = e.message;
    };
    const actions = el('div', 'actions');
    const del = el('button', 'btn danger', 'Delete');
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete this comment');
    let armed = false;
    del.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        del.textContent = 'Confirm delete';
        del.setAttribute('aria-label', 'Click again to delete this comment for good');
        return;
      }
      del.disabled = true;
      try {
        const r = await send({ type: 'delete', id: c.id });
        closePop();
        putLocal(r.comment);
      } catch (e) {
        del.disabled = false;
        showErr(e);
      }
    });
    del.addEventListener('blur', () => {
      armed = false;
      del.textContent = 'Delete';
      del.setAttribute('aria-label', 'Delete this comment');
    });
    actions.append(del, el('span', 'grow'));
    const send_ = el('button', 'btn primary', 'Reply');
    send_.type = 'button';
    const submit = async () => {
      const text = ta.value.trim();
      if (!text) return;
      send_.disabled = true;
      try {
        const r = await send({ type: 'reply', id: c.id, text, author: 'you' });
        ta.value = '';
        putLocal(r.comment);
      } catch (e) {
        send_.disabled = false;
        showErr(e);
      }
    };
    send_.addEventListener('click', submit);
    submitOnModEnter(ta, submit);
    actions.append(send_);

    const foot = el('div', 'foot');
    const sync = server && server.ok === false ? 'Saved here · server offline, will sync' : server && server.ok ? 'Synced' : '';
    const allLink = el('button', 'link', 'All comments');
    allLink.type = 'button';
    allLink.addEventListener('click', () => send({ type: 'open-panel' }).catch(showErr));
    foot.append(el('span', 'mono', c.id), el('span', '', sync), allLink);
    parts.push(ta, err, actions, foot);
    pop.append(...parts);
    pop.hidden = false;

    if (keep) {
      ta.value = keep.value;
      if (keep.focused) {
        ta.focus();
        ta.setSelectionRange(keep.s, keep.e);
      }
    }
    const list = pop.querySelector('.replies');
    if (list) list.scrollTop = atBottom ? list.scrollHeight : prevScroll;
    placePop();
  }

  function openThread(id) {
    const c = page.find((x) => x.id === id);
    if (!c) return false;
    draft = null;
    pop.innerHTML = '';
    openId = id;
    renderThread(c);
    renderPins();
    return true;
  }

  // ---- pick mode -----------------------------------------------------------------------

  function targetAt(x, y) {
    return Sel.pickAt(document, x, y, isOurs);
  }

  // Arrow keys in pick mode: up to the parent, down back to the child.
  let pickTrail = [];

  function showHover(target) {
    hoverEl = target;
    if (!target) {
      hoverBox.hidden = true;
      return;
    }
    const b = target.getBoundingClientRect();
    // Thin things (a straight connector line) get a padded outline so it shows.
    const padX = b.width < 6 ? (6 - b.width) / 2 : 0;
    const padY = b.height < 6 ? (6 - b.height) / 2 : 0;
    const r = { left: b.left - padX, top: b.top - padY, width: b.width + padX * 2, height: b.height + padY * 2 };
    hoverBox.hidden = false;
    hoverBox.style.left = r.left + 'px';
    hoverBox.style.top = r.top + 'px';
    hoverBox.style.width = r.width + 'px';
    hoverBox.style.height = r.height + 'px';
    hoverTag.textContent = target.tagName.toLowerCase() + '  ' + Math.round(b.width) + '×' + Math.round(b.height);
  }

  function setPicking(on) {
    picking = on;
    pressTarget = null;
    glass.hidden = !on;
    hint.hidden = !on;
    if (!on) showHover(null);
    root.setAttribute('data-picking', on ? 'true' : 'false');
  }

  let moveFrame = 0;
  let lastMove = null;
  glass.addEventListener('mousemove', (ev) => {
    lastMove = ev;
    if (moveFrame) return;
    moveFrame = requestAnimationFrame(() => {
      moveFrame = 0;
      pickTrail = [];
      showHover(targetAt(lastMove.clientX, lastMove.clientY));
    });
  });
  let pressTarget = null;
  const PRESS_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'contextmenu', 'dblclick'];
  // While picking, presses must not reach the page (an open menu would close
  // on pointerdown and the comment would land on whatever was underneath).
  function swallowPress(ev) {
    if (!picking || !ev.composedPath().includes(glass)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (ev.type === 'pointerdown' || ev.type === 'mousedown' || ev.type === 'touchstart') {
      const pt = ev.touches && ev.touches[0] ? ev.touches[0] : ev;
      if (!pressTarget) pressTarget = hoverEl || targetAt(pt.clientX, pt.clientY);
    }
  }
  glass.addEventListener('click', async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const target = hoverEl || pressTarget || targetAt(ev.clientX, ev.clientY);
    pressTarget = null;
    if (!target) return;
    setPicking(false);
    closePop();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const rect = target.getBoundingClientRect();
    const shot = send({
      type: 'capture',
      rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
      viewportWidth: window.innerWidth,
    })
      .then((r) => r.screenshot || '')
      .catch(() => '');
    // The popover is shown only after the capture, so it is not in the crop.
    const shotData = await shot;
    const d = openDraft(target, !shotData);
    d.shot = shot;
  });

  function editable(t) {
    return !!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
  }

  function onKey(ev) {
    // Alt+C also works from the page itself, for when Chrome's shortcut is
    // unassigned or taken by another extension. Skipped in text fields so
    // Option+C still types on macOS.
    if (ev.code === 'KeyC' && ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !editable(ev.composedPath()[0])) {
      ev.preventDefault();
      ev.stopPropagation();
      if (draft) closePop();
      setPicking(!picking);
      return;
    }
    if (picking && hoverEl && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === 'ArrowUp') {
        const up = hoverEl.parentElement;
        if (up && up !== document.body && up !== document.documentElement) {
          pickTrail.push(hoverEl);
          showHover(up);
        }
      } else if (pickTrail.length) {
        showHover(pickTrail.pop());
      }
      return;
    }
    if (ev.key === 'Escape') {
      if (picking) {
        setPicking(false);
        ev.preventDefault();
        ev.stopPropagation();
      } else if (!pop.hidden) closePop();
    }
  }

  function onDocClick(ev) {
    if (pop.hidden || picking) return;
    const path = ev.composedPath();
    if (path.includes(root) || path.some((n) => n && n.tagName === 'PINPOINT-PIN')) return;
    const ta = pop.querySelector('textarea');
    if (draft && ta && ta.value.trim()) return;
    closePop();
  }

  // ---- refresh loop --------------------------------------------------------------------

  function refresh() {
    ensureRoot();
    page = Object.values(all)
      .filter((c) => !c.deleted && M.sameUrl(c.url, location.href))
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    reattach();
    writeJson();
    renderPins();
    if (openId) {
      const c = page.find((x) => x.id === openId);
      if (c) renderThread(c);
      else closePop();
    }
  }

  let mutTimer = null;
  const observer = new MutationObserver((muts) => {
    if (muts.every((m) => isOurs(m.target) || (m.target === document.head && Array.from(m.addedNodes).concat(Array.from(m.removedNodes)).every(isOurs)))) {
      // A page that wipes <head> may take our JSON with it: write it back.
      if (page.length && !document.getElementById('pinpoint-comments')) writeJson();
      return;
    }
    clearTimeout(mutTimer);
    mutTimer = setTimeout(() => {
      const before = page.map((c) => !!resolved.get(c.id)).join();
      reattach();
      const after = page.map((c) => !!resolved.get(c.id)).join();
      if (before !== after || (page.length && !document.getElementById('pinpoint-comments'))) {
        writeJson();
        renderPins();
        if (openId) renderThread(page.find((x) => x.id === openId));
      } else positionPins();
      ensureRoot();
    }, 200);
  });

  let raf = 0;
  const schedulePosition = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      positionPins();
    });
  };

  function checkUrl() {
    if (location.href === pageUrl) return;
    const changed = !M.sameUrl(location.href, pageUrl);
    pageUrl = location.href;
    if (changed) {
      closePop();
      setPicking(false);
      refresh();
    }
  }

  function poll() {
    if (!alive()) return teardown();
    checkUrl();
    // A page that never stops mutating starves the debounced observer; retry here.
    if (page.some((c) => !resolved.get(c.id))) {
      const before = page.map((c) => !!resolved.get(c.id)).join();
      reattach();
      if (page.map((c) => !!resolved.get(c.id)).join() !== before) {
        writeJson();
        renderPins();
        if (openId) renderThread(page.find((x) => x.id === openId));
      }
    }
    if (document.visibilityState === 'visible') send({ type: 'sync' }).catch(() => {});
  }

  // ---- bridge for window.__pinpoint ---------------------------------------------------

  function answer(rid, ok, payload) {
    const detail = JSON.stringify(ok ? { rid, ok: true, result: payload } : { rid, ok: false, error: payload });
    window.dispatchEvent(new CustomEvent('pinpoint:result', { detail }));
  }

  async function onPageCall(ev) {
    let msg;
    try {
      msg = JSON.parse(ev.detail);
    } catch (e) {
      return;
    }
    const { rid, op, args } = msg || {};
    if (!rid) return;
    try {
      const a = args || {};
      if (!page.find((c) => c.id === a.id)) throw new Error('no comment ' + a.id + ' on this page');
      if (op === 'reply') {
        // Page scripts are untrusted: they may name themselves, but never as the user.
        let author = String(a.author || 'agent').trim().slice(0, 40) || 'agent';
        if (author.toLowerCase() === 'you') author = 'agent';
        const r = await send({ type: 'reply', id: a.id, text: String(a.text), author, via: 'page', pageUrl: location.href });
        putLocal(r.comment);
        return answer(rid, true, M.lite(r.comment));
      }
      if (op === 'status') {
        const r = await send({ type: 'status', id: a.id, status: a.status, pageUrl: location.href });
        putLocal(r.comment);
        return answer(rid, true, M.lite(r.comment));
      }
      if (op === 'remove') {
        const r = await send({ type: 'delete', id: a.id, pageUrl: location.href });
        if (openId === a.id) closePop();
        putLocal(r.comment);
        return answer(rid, true, { id: a.id, deleted: true });
      }
      if (op === 'focus') return answer(rid, true, focusComment(a.id));
      throw new Error('unknown call ' + op);
    } catch (e) {
      answer(rid, false, e.message);
    }
  }

  function focusComment(id) {
    const c = page.find((x) => x.id === id);
    if (!c) return { ok: false, error: 'no comment ' + id + ' on this page' };
    const target = resolved.get(id);
    if (target) target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    positionPins();
    openThread(id);
    return { ok: true, attached: !!target };
  }

  function onMessage(msg, sender, sendResponse) {
    if (!msg) return false;
    if (msg.type === 'toggle-pick') {
      if (draft) closePop();
      setPicking(!picking);
      sendResponse({ ok: true, picking });
    } else if (msg.type === 'focus') {
      refresh();
      sendResponse(focusComment(msg.id));
    } else if (msg.type === 'ping') {
      sendResponse({ ok: true });
    } else return false;
    return false;
  }

  function onStorage(changes, area) {
    if (area !== 'local') return;
    if (changes.server) server = changes.server.newValue;
    if (changes.comments) {
      all = changes.comments.newValue || {};
      refresh();
    } else if (changes.server && openId) {
      const c = page.find((x) => x.id === openId);
      if (c) renderThread(c);
    }
  }

  // ---- start / stop ------------------------------------------------------------------------

  function teardown() {
    timers.forEach(clearInterval);
    observer.disconnect();
    window.removeEventListener('keydown', onKey, true);
    for (const t of PRESS_EVENTS) window.removeEventListener(t, swallowPress, true);
    document.removeEventListener('click', onDocClick, true);
    window.removeEventListener('scroll', schedulePosition, true);
    window.removeEventListener('resize', schedulePosition);
    window.removeEventListener('pinpoint:call', onPageCall);
    window.removeEventListener('popstate', checkUrl);
    window.removeEventListener('hashchange', checkUrl);
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onStorage);
    } catch (e) {
      /* context already gone */
    }
    root.remove();
    const tag = document.getElementById('pinpoint-comments');
    if (tag) tag.remove();
  }

  window.__pinpointContent = { alive, teardown };

  ensureRoot();
  window.addEventListener('keydown', onKey, true);
  for (const t of PRESS_EVENTS) window.addEventListener(t, swallowPress, { capture: true, passive: false });
  document.addEventListener('click', onDocClick, true);
  window.addEventListener('scroll', schedulePosition, { capture: true, passive: true });
  window.addEventListener('resize', schedulePosition, { passive: true });
  window.addEventListener('pinpoint:call', onPageCall);
  window.addEventListener('popstate', checkUrl);
  window.addEventListener('hashchange', checkUrl);
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorage);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  timers.push(setInterval(poll, 1000), setInterval(checkUrl, 250), setInterval(schedulePosition, 500));

  chrome.storage.local.get(['comments', 'server'], (s) => {
    all = s.comments || {};
    server = s.server || null;
    refresh();
    poll();
  });
})();
