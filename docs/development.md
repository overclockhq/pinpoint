# Development

## Layout

```
extension/            the Chrome extension (Manifest V3, no build step)
  manifest.json
  config.json         server port, read by the extension and the server
  background.js       service worker
  content.js          page UI (isolated world)
  main-world.js       window.__pinpoint (page world)
  sidepanel.html/.css/.js
  lib/model.js        shared with the server
  lib/selector.js
  lib/sync.js
  icons/
server/server.mjs     local HTTP server, no dependencies
scripts/claude-hook.* Claude Code hook that lists open comments
test/                 unit tests and the local test page
docs/
```

The `lib/` files are plain scripts that work both as browser globals (`PinpointModel`,
`PinpointSelector`, `PinpointSync`) and as Node modules, so the extension and the server share one
merge implementation, and the tests run the real code.

## Tests

```sh
npm install        # jsdom, for the DOM tests
npm test           # needs Node 18+
```

| File | Covers |
| --- | --- |
| `test/selector.test.js` | Selector priority, uniqueness, escaping, generated ids, the short CSS path, visible text |
| `test/reattach.test.js` | Reload, a re-sorted list, changed text, a removed element (detached), an SPA re-render, invalid selectors |
| `test/sync.test.js` | Offline then online, server replies reaching the extension, conflicting edits, the in-flight edit race, a rejected comment not blocking sync, `?status=` and `?url=`, the 127.0.0.1 binding, origin and host checks, delete (offline, over HTTP, no resurrection, delete beats a reply) |

The sync tests start a real server on a random port with a temporary data folder.

## The local test page

```sh
node test/page/serve.mjs          # http://127.0.0.1:5180
```

It is a small single-page app with pushState routes (`/`, `/pricing`, `/about`). It has elements with
a test id, an id and an aria-label; a list; and a banner you can remove to test detached pins.

## Trying a change

1. Edit the files. There is no build step.
2. Click **↻** on pinpoint's card in `chrome://extensions`. Open tabs pick up the new content script
   on their own.
3. If you changed the server or `lib/model.js`, restart `npm start` too.

To check which build a page is running: `document.querySelector('pinpoint-root').dataset.pinpointVersion`.
Bump `version` in `extension/manifest.json` when you change the extension.

## Debugging

- Service worker: `chrome://extensions` → pinpoint → **service worker** link.
- Content script: the page's DevTools console, then pick the *pinpoint* context in the dropdown.
- Store contents: in the service worker console, `chrome.storage.local.get(null, console.log)`.
- Server: `curl -s 127.0.0.1:7341/health`.

## Style

- No dependencies in the extension or the server.
- UI text goes in with `textContent`, never `innerHTML`.
- Colours: light and dark via `prefers-color-scheme`; no transitions or animations.
