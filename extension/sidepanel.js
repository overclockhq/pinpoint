// Side panel: every comment from every tab, filterable by status and page,
// click to jump to the pinned element.
(() => {
  const M = window.PinpointModel;
  const STATUS_LABEL = { open: 'Open', working: 'Working', done: 'Done', wontfix: "Won't fix" };
  const $ = (s) => document.querySelector(s);
  const list = $('#list');
  const empty = $('#empty');
  const count = $('#count');
  const urlFilter = $('#url-filter');
  const textFilter = $('#text-filter');
  const serverEl = $('#server');

  let comments = {};
  let status = '';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function shortUrl(u) {
    try {
      const x = new URL(u);
      return x.host + x.pathname + x.search + (/^#[!/]/.test(x.hash) ? x.hash : '');
    } catch (e) {
      return u;
    }
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function live() {
    return Object.values(comments).filter((c) => !c.deleted);
  }

  function renderUrlOptions() {
    const current = urlFilter.value;
    const pages = new Map();
    for (const c of live()) {
      const key = M.normalizeUrl(c.url);
      const p = pages.get(key) || { title: c.pageTitle, n: 0 };
      p.n++;
      pages.set(key, p);
    }
    urlFilter.innerHTML = '';
    urlFilter.append(new Option('All pages (' + live().length + ')', ''));
    for (const [key, p] of Array.from(pages).sort()) {
      urlFilter.append(new Option((p.title ? p.title + ' — ' : '') + shortUrl(key) + ' (' + p.n + ')', key));
    }
    urlFilter.value = pages.has(current) ? current : '';
  }

  function render() {
    const q = textFilter.value.trim().toLowerCase();
    const page = urlFilter.value;
    const items = live()
      .filter((c) => !status || c.status === status)
      .filter((c) => !page || M.normalizeUrl(c.url) === page)
      .filter((c) => !q || (c.url + ' ' + c.pageTitle + ' ' + c.text + ' ' + c.elementText).toLowerCase().includes(q))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    list.innerHTML = '';
    for (const c of items) {
      const li = el('li', 'item');
      li.tabIndex = 0;
      li.setAttribute('role', 'button');
      li.dataset.id = c.id;
      li.setAttribute('aria-label', STATUS_LABEL[c.status] + ' comment: ' + c.text + '. Jump to element.');
      li.append(el('span', 'dotmark s-' + c.status), el('div', 'text', c.text));
      const meta = el('div', 'meta');
      meta.append(
        el('span', '', STATUS_LABEL[c.status]),
        el('span', '', '·'),
        el('span', '', fmtTime(c.updatedAt)),
        el('span', '', '·'),
        el('span', '', (c.replies || []).length + ((c.replies || []).length === 1 ? ' reply' : ' replies'))
      );
      li.append(meta);
      const pg = el('div', 'page', (c.pageTitle ? c.pageTitle + ' · ' : '') + shortUrl(c.url));
      pg.title = c.url;
      li.append(pg);
      const replies = Array.isArray(c.replies) ? c.replies : [];
      const last = replies[replies.length - 1];
      if (last) {
        const lr = el('div', 'last');
        lr.append(el('b', '', last.author + ': '), last.text);
        li.append(lr);
      }
      if (c.screenshot) {
        const img = el('img', 'shot');
        img.src = c.screenshot;
        img.alt = 'Element when the comment was made';
        li.append(img);
      }
      const jump = async () => {
        const old = li.querySelector('.jumperr');
        if (old) old.remove();
        const r = await chrome.runtime.sendMessage({ type: 'jump', id: c.id }).catch((e) => ({ ok: false, error: e.message }));
        if (!r || !r.ok) li.append(el('div', 'jumperr', 'Could not open it: ' + ((r && r.error) || 'no answer')));
        else if (r.attached === false) li.append(el('div', 'jumperr', 'Opened. The element is detached; its thread is open.'));
      };
      const del = el('button', 'del', 'Delete');
      del.type = 'button';
      del.setAttribute('aria-label', 'Delete this comment');
      let armed = false;
      del.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (!armed) {
          armed = true;
          del.textContent = 'Confirm delete';
          del.setAttribute('aria-label', 'Click again to delete this comment for good');
          return;
        }
        del.disabled = true;
        const r = await chrome.runtime.sendMessage({ type: 'delete', id: c.id }).catch((e) => ({ ok: false, error: e.message }));
        if (!r || !r.ok) {
          del.disabled = false;
          li.append(el('div', 'jumperr', 'Could not delete: ' + ((r && r.error) || 'no answer')));
        }
      });
      del.addEventListener('blur', () => {
        armed = false;
        del.textContent = 'Delete';
      });
      del.addEventListener('keydown', (ev) => ev.stopPropagation());
      meta.append(el('span', 'grow'), del);
      li.addEventListener('click', jump);
      li.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          jump();
        }
      });
      list.append(li);
    }
    const total = live().length;
    count.textContent = items.length === total ? total + ' comments' : items.length + ' of ' + total + ' comments';
    count.hidden = total === 0;
    empty.hidden = items.length > 0;
    if (!total) {
      empty.innerHTML = 'No comments yet. Press <kbd>Alt</kbd>+<kbd>C</kbd> on a page, or click the toolbar button, then click an element.';
    } else if (!items.length) {
      empty.textContent = 'No comments match these filters.';
    }
  }

  function renderServer(s) {
    if (!s) {
      serverEl.textContent = '';
      return;
    }
    const host = s.base.replace('http://', '');
    serverEl.textContent = !s.ok ? (/storage/.test(s.error) ? 'Storage full' : 'Offline · will sync') : s.error ? 'Synced · some rejected' : 'Synced · ' + host;
    serverEl.title = s.error || 'Local server is reachable';
    serverEl.classList.toggle('off', !s.ok || !!s.error);
  }

  $('#status-filter').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    status = b.dataset.status;
    for (const x of document.querySelectorAll('#status-filter button')) x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
    render();
  });
  urlFilter.addEventListener('change', render);
  textFilter.addEventListener('input', render);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.comments) {
      comments = changes.comments.newValue || {};
      renderUrlOptions();
      render();
    }
    if (changes.server) renderServer(changes.server.newValue);
  });

  chrome.storage.local.get(['comments', 'server'], (s) => {
    comments = s.comments || {};
    renderUrlOptions();
    render();
    renderServer(s.server);
  });

  // Keep server replies flowing in while the panel is open.
  setInterval(() => chrome.runtime.sendMessage({ type: 'sync' }).catch(() => {}), 1000);
})();
