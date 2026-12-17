// pinpoint service worker: owns the comment store (chrome.storage.local),
// syncs it with the local server, captures element screenshots, and routes
// toolbar / keyboard / side-panel actions to tabs.
importScripts('lib/model.js', 'lib/sync.js');

const M = self.PinpointModel;
const S = self.PinpointSync;

let configPromise = null;
function config() {
  if (!configPromise) {
    configPromise = fetch(chrome.runtime.getURL('config.json'))
      .then((r) => r.json())
      .then((c) => ({ base: 'http://127.0.0.1:' + Number(c.port) }));
  }
  return configPromise;
}

// ---- store -----------------------------------------------------------------

let chain = Promise.resolve();
function locked(fn) {
  const p = chain.then(fn);
  chain = p.catch(() => {});
  return p;
}

async function load() {
  const s = await chrome.storage.local.get(['comments', 'pending']);
  return { comments: s.comments || {}, pending: s.pending || [] };
}

async function save(state) {
  try {
    await chrome.storage.local.set({ comments: state.comments, pending: state.pending });
  } catch (e) {
    const full = /quota/i.test(e.message);
    throw new Error(full ? 'pinpoint storage is full; mark old comments done and clear them, or free space' : e.message);
  }
}

function mutate(id, fn) {
  return locked(async () => {
    const st = await load();
    const before = st.comments[id];
    if (!before) throw new Error('no comment ' + id);
    const after = fn(before);
    st.comments[id] = after;
    if (!st.pending.includes(id)) st.pending.push(id);
    await save(st);
    return after;
  });
}

// ---- sync ------------------------------------------------------------------

let syncing = null;
let lastSync = 0;
let lastServer = null;

async function setServerState(next) {
  if (lastServer && lastServer.ok === next.ok && lastServer.error === next.error) return;
  lastServer = next;
  await chrome.storage.local.set({ server: next });
}

function requestSync() {
  if (syncing) return syncing;
  if (Date.now() - lastSync < 700) return Promise.resolve(lastServer);
  syncing = (async () => {
    const { base } = await config();
    try {
      const snapshot = await load();
      const result = await S.pushPull(snapshot, fetch, base);
      await locked(async () => {
        const r = S.applySync(await load(), result);
        if (r.changed) await save(r.state);
      });
      const failed = result.failed.length ? result.failed.length + ' comment(s) rejected by the server: ' + result.failed[0].error : '';
      await setServerState({ ok: true, base, error: failed });
    } catch (e) {
      const storage = /storage/.test(e.message);
      await setServerState({ ok: false, base, error: storage ? e.message : 'server not reachable at ' + base });
    } finally {
      lastSync = Date.now();
      syncing = null;
    }
    return lastServer;
  })();
  return syncing;
}

// ---- screenshot crop ---------------------------------------------------------

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function captureCrop(windowId, rect, viewportWidth) {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const scale = bmp.width / viewportWidth;
  const pad = 8;
  const sx = Math.max(0, Math.floor((rect.x - pad) * scale));
  const sy = Math.max(0, Math.floor((rect.y - pad) * scale));
  const sw = Math.min(bmp.width - sx, Math.ceil((rect.width + pad * 2) * scale));
  const sh = Math.min(bmp.height - sy, Math.ceil((rect.height + pad * 2) * scale));
  if (sw <= 0 || sh <= 0) return '';
  const k = Math.min(1, 480 / sw, 360 / sh);
  const ow = Math.max(1, Math.round(sw * k));
  const oh = Math.max(1, Math.round(sh * k));
  const canvas = new OffscreenCanvas(ow, oh);
  canvas.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, ow, oh);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  return 'data:image/jpeg;base64,' + toBase64(new Uint8Array(await blob.arrayBuffer()));
}

// ---- tabs --------------------------------------------------------------------

async function injectInto(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['main-world.js'], world: 'MAIN' });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/model.js', 'lib/selector.js', 'content.js'] });
}

async function sendToTab(tabId, msg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch (e) {
    // Tab was open before the extension loaded: inject, then retry once.
    await injectInto(tabId);
    return chrome.tabs.sendMessage(tabId, msg);
  }
}

async function togglePick(tab) {
  if (!tab || !tab.id) return;
  try {
    await sendToTab(tab.id, { type: 'toggle-pick' });
  } catch (e) {
    console.warn('pinpoint: cannot run on this page', tab.url, e.message);
  }
}

function waitForComplete(tabId) {
  return new Promise((resolve) => {
    const done = () => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') done();
    };
    chrome.tabs.onUpdated.addListener(listener);
    setTimeout(done, 15000);
  });
}

async function jump(id) {
  const { comments } = await load();
  const c = comments[id];
  if (!c) throw new Error('no comment ' + id);
  const tabs = await chrome.tabs.query({});
  let tab = tabs.find((t) => t.url && M.sameUrl(t.url, c.url));
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    tab = await chrome.tabs.create({ url: c.url, active: true });
    await waitForComplete(tab.id);
  }
  for (let i = 0; i < 20; i++) {
    try {
      const r = await sendToTab(tab.id, { type: 'focus', id });
      if (r && r.ok) return r;
    } catch (e) {
      /* content script not ready yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { ok: false, error: 'page did not answer' };
}

// ---- events ------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async () => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  // Tabs open before install or reload get no content script on their own.
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  for (const t of tabs) injectInto(t.id).catch(() => {});
});

chrome.action.onClicked.addListener((tab) => togglePick(tab));

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'toggle-pick') togglePick(tab);
  if (command === 'open-panel' && tab) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
});

const handlers = {
  async create(msg) {
    const c = msg.comment;
    const err = M.validate(c);
    if (err) throw new Error(err);
    await locked(async () => {
      const st = await load();
      st.comments[c.id] = c;
      if (!st.pending.includes(c.id)) st.pending.push(c.id);
      await save(st);
    });
    requestSync();
    return { comment: c };
  },
  async reply(msg) {
    const text = String(msg.text || '').trim();
    if (!text) throw new Error('reply text is empty');
    const c = await mutate(msg.id, (c) => {
      if (msg.pageUrl && !M.sameUrl(c.url, msg.pageUrl)) throw new Error('comment ' + msg.id + ' is not on this page');
      return M.addReply(c, text, msg.author || 'you', msg.via);
    });
    requestSync();
    return { comment: c };
  },
  async status(msg) {
    const c = await mutate(msg.id, (c) => {
      if (msg.pageUrl && !M.sameUrl(c.url, msg.pageUrl)) throw new Error('comment ' + msg.id + ' is not on this page');
      return M.setStatus(c, msg.status);
    });
    requestSync();
    return { comment: c };
  },
  async delete(msg) {
    const c = await mutate(msg.id, (c) => {
      if (msg.pageUrl && !M.sameUrl(c.url, msg.pageUrl)) throw new Error('comment ' + msg.id + ' is not on this page');
      return M.markDeleted(c);
    });
    requestSync();
    return { comment: c };
  },
  async capture(msg, sender) {
    const shot = await captureCrop(sender.tab.windowId, msg.rect, msg.viewportWidth);
    return { screenshot: shot };
  },
  async sync() {
    return { server: await requestSync() };
  },
  async jump(msg) {
    return jump(msg.id);
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'open-panel' && sender.tab) {
    // Called synchronously so the click that sent it still counts as a user gesture.
    chrome.sidePanel.open({ tabId: sender.tab.id }).then(
      () => sendResponse({ ok: true }),
      (e) => sendResponse({ ok: false, error: e.message })
    );
    return true;
  }
  const h = msg && handlers[msg.type];
  if (!h) return false;
  Promise.resolve()
    .then(() => h(msg, sender))
    .then((r) => sendResponse(Object.assign({ ok: true }, r)))
    .catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
});

requestSync();
