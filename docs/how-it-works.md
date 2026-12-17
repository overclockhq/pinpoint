# How it works

## Parts

```
 Web page                                   Extension                         Your machine
┌──────────────────────────────┐   ┌──────────────────────────────┐   ┌─────────────────────────┐
│ main-world.js                │   │ background.js (service worker)│   │ server/server.mjs       │
│  window.__pinpoint ──events──┼──▶│  comment store                │──▶│  127.0.0.1:7341         │
│                              │   │  (chrome.storage.local)       │◀──│  ~/.pinpoint/           │
│ content.js (isolated world)  │◀─▶│  sync every second            │   │    comments.json        │
│  pick mode, pins, threads    │   │  screenshot crop, jump        │   └───────────▲─────────────┘
│  <script id=pinpoint-comments>│   │ sidepanel.html / .js          │               │ HTTP
└──────────────────────────────┘   └──────────────────────────────┘          agents (curl, Claude)
```

| File | Job |
| --- | --- |
| `extension/content.js` | Runs in each page, in Chrome's isolated world. Pick mode, pins, threads, re-attaching, the page JSON, and relaying `window.__pinpoint` calls. |
| `extension/main-world.js` | Runs in the page's own world so page-driving agents can call `window.__pinpoint`. It holds no data: it reads the page JSON and sends writes to `content.js` as DOM events. |
| `extension/background.js` | The service worker. Owns the comment store, syncs with the server, crops screenshots, opens the side panel, jumps to comments. |
| `extension/sidepanel.*` | The list of all comments. |
| `extension/lib/model.js` | The comment model: URL keys, validation, merging, tombstones. Shared with the server. |
| `extension/lib/selector.js` | Builds selectors and finds elements again. |
| `extension/lib/sync.js` | Push and pull with the server. |
| `server/server.mjs` | The HTTP server and the JSON file store. |

## Pick mode without moving the page

All pinpoint UI lives in one `<pinpoint-root>` element appended to `<html>`. It is fixed-position and
zero-size, with its own shadow DOM, so page CSS can't reach it and it can't push page content around.
Pick mode adds a transparent full-window layer inside it; the outline is a fixed box drawn over the
element. pinpoint stops presses (pointer, mouse, touch) on that layer at the window, so the page
never sees them.

Pins are `<pinpoint-pin>` elements in the light DOM, so `document.querySelector('[data-pinpoint-id]')`
finds them. They are slotted into the root and styled by their own shadow DOM. They are repositioned on
scroll, resize and every half second.

## Screenshots

When you click an element in pick mode, pinpoint hides its overlay, waits two frames, and asks the
service worker to capture the visible tab. The worker crops the element (plus 8 px), scales it to at
most 480×360 and stores it as a JPEG. The comment box opens only after the capture, so it is never in
the picture. Capturing uses Chrome's `activeTab` grant, which comes with Alt+C or the toolbar click.

## Sync

The extension's store is the source of truth for the extension. Each change is saved locally and
marked pending. About once a second, while a tab is visible or the side panel is open, the service
worker:

1. Sends each pending comment with `POST /comments`. The server merges it with its own copy and
   returns the result.
2. Pulls every comment, without screenshots, with `GET /comments?lite=1&deleted=1`.
3. Merges both into the store (see [Data model](data-model.md#merging)).

The rules:

- A comment changed while its push was in flight stays pending.
- A comment the server rejects stays pending and is reported, but never blocks the others.
- A comment the server has never seen (for example, its file was deleted) is pushed again.
- If the server is down, nothing is lost; the side panel shows *Offline · will sync*.

Every tab's content script listens for store changes, so a reply that arrives from the server reaches
the open thread at once.

## Re-attaching pins

- On load, pinpoint finds each comment's element (see [Data model](data-model.md#finding-the-element-again)).
- A `MutationObserver` re-checks 200 ms after the page's DOM changes.
- On pages that change all the time (a ticking clock), the once-a-second check retries detached pins.
- Route changes are caught by watching `location.href` (every 250 ms), `popstate` and `hashchange`.
  The page's comment list is rebuilt for the new URL.

## Security

### The server

- It binds to `127.0.0.1` only.
- It answers 403 to any request with an `Origin` header that isn't a Chrome extension, so web pages
  can't read or change comments even though they can reach localhost.
- It answers 403 to any `Host` other than `127.0.0.1:<port>` or `localhost:<port>`, which blocks DNS
  rebinding.
- Bodies over 8 MB are refused, and text is capped at 4000 characters.

Any other Chrome extension you have installed could call the server, as could any program on your
machine.

### What a page can see

So that agents driving the browser can read comments, a page with pins carries:

- the `<script id="pinpoint-comments">` JSON (comment text and replies, no screenshots), and
- the pins, with comment text in their accessible names,

and `window.__pinpoint` is callable by the page's own scripts. A third-party script on that page can
therefore read those comments and reply to them. pinpoint limits that:

- Calls from the page only reach comments on that page.
- A reply from the page can't claim to be from `you`; it is tagged `"via": "page"`, so agents can tell
  it apart from your own words.

Avoid putting secrets in comments on third-party sites.

### The page itself

pinpoint never reads or writes the page's cookies or localStorage, and changes nothing in the page
except adding its own root, its pins and the JSON element.

## Permissions

| Permission | Why |
| --- | --- |
| `activeTab` | Capture the element screenshot after Alt+C or a toolbar click |
| `scripting` | Inject pinpoint into tabs that were open before it was installed or reloaded |
| `storage` | Keep comments in the extension |
| `sidePanel` | The comments list |
| Content scripts on `<all_urls>` | Show pins on every page, including after a reload. This also lets the service worker reach the local server. |

There is no `tabs`, `cookies`, `history`, `webRequest` or `unlimitedStorage` permission.
