# pinpoint

Comment on any element in any Chrome tab. A local agent (Claude in Chrome, or anything that
speaks HTTP) reads the comments, replies in the thread, and marks them done.

- `extension/`: the Chrome extension (Manifest V3)
- `server/server.mjs`: the local server (Node, no dependencies, binds to 127.0.0.1 only)
- `test/`: unit tests (selector builder, re-attach, sync) and a local SPA test page

## Install

1. **Load the extension.** Open `chrome://extensions`, switch on **Developer mode** (top right), click
   **Load unpacked**, and pick the `extension/` folder. Load it in the **same Chrome profile** that
   Claude in Chrome is connected to; each profile has its own extensions.
2. **Start the server** (Node 16 or newer):

   ```sh
   npm start            # same as: node server/server.mjs
   ```

   It prints `pinpoint server on http://127.0.0.1:7341  data: ~/.pinpoint/comments.json`.
   The port lives in `extension/config.json` (`{"port": 7341}`). The extension and the server both
   read that file. After changing it, restart the server and click the reload icon on the extension's card.
3. Optional: check the shortcuts at `chrome://extensions/shortcuts`.

The extension works without the server. Comments are kept in the extension's own storage and pushed
when the server comes back. The side panel shows "Offline · will sync" until then.

## Use

| Action | How |
| --- | --- |
| Pick mode on/off | **Alt+C** (Option+C on macOS), or click the toolbar button |
| Comment on an element | In pick mode, hover (outline) and click. Type, then **⌘/Ctrl+Enter** or **Comment** |
| Open a thread | Click the numbered pin |
| Change status | Open / Working / Done / Won't fix in the thread |
| Delete a comment | **Delete** in the thread or on its side-panel row, then **Confirm delete** |
| All comments | **Alt+Shift+C** opens the side panel (or use Chrome's side panel menu) |
| Leave pick mode / close a thread | **Esc** |

Pins re-attach after a reload and after SPA route changes (pushState, popstate and hash routes are
watched). If the element is gone, the pin moves to the bottom-right corner, labelled **Detached**,
with the element's saved text. Pinpoint never drops a comment on its own; only an explicit delete
removes one.

A delete leaves a small tombstone (`id`, `url`, `deleted: true`, `deletedAt`, no text or screenshot)
that syncs like any other change. A delete made offline, in another tab, or over HTTP therefore
reaches every side, and a stale copy pushed later cannot bring the comment back.

Pick mode draws on a fixed overlay, so the page never shifts, and presses go to the overlay, not the
page, so open menus stay open. The extension never touches the page's localStorage or cookies, and
it sends nothing anywhere except 127.0.0.1.

**What the page can see.** For agents to read comments, a page with pins carries their text (and any
replies) in its DOM, and `window.__pinpoint` is callable from the page's own scripts. A third-party
script on that page can therefore read those comments, and could post replies through
`window.__pinpoint`. Such replies are always attributed to an agent, never to "you", and are tagged
`"via": "page"`, so an agent reading over HTTP can tell them apart. Avoid commenting secrets on
third-party sites.

## Data model

One comment (as stored in `~/.pinpoint/comments.json` under `comments`, and returned by `GET /comments`):

```json
{
  "id": "pp_mbx3k2a1qz9ab",
  "url": "https://app.example.com/settings",
  "pageTitle": "Settings",
  "selector": "[data-testid=\"save\"]",
  "selectorKind": "testid",
  "tag": "button",
  "role": "button",
  "elementText": "Save changes",
  "rect": { "x": 812, "y": 540, "width": 120, "height": 36, "docX": 812, "docY": 1340,
            "viewportWidth": 1440, "viewportHeight": 900, "devicePixelRatio": 2 },
  "screenshot": "data:image/jpeg;base64,...",
  "text": "Make this the primary button",
  "author": "you",
  "status": "open",
  "statusAt": "2026-12-15T07:10:00.000Z",
  "createdAt": "2026-12-15T07:10:00.000Z",
  "updatedAt": "2026-12-15T07:12:30.000Z",
  "replies": [
    { "id": "r_mbx3m0c7k2p1d", "author": "claude", "text": "Done, it uses the primary style now.", "at": "2026-12-15T07:12:30.000Z", "via": "http" }
  ]
}
```

- `selector` follows this priority: `data-testid` (also `data-test-id`, `data-test`, `data-cy`, `data-qa`),
  then `#id` (generated ids such as `:r3:` are skipped), then `aria-label` + role, then a short CSS path.
  `selectorKind` says which rule was used.
- `elementText` is the element's visible text, whitespace collapsed, at most 300 characters.
- `rect` is the bounding box at pick time, in viewport (`x`, `y`) and document (`docX`, `docY`) pixels.
- `screenshot` is a JPEG crop of the element from the visible viewport, at most 480×360.
- `status` is one of `open`, `working`, `done`, `wontfix`.
- A reply's `via` says where it came from when it wasn't typed in the extension: `page`
  (`window.__pinpoint`) or `http` (the server). Comment and reply text is capped at 4000 characters.
- Merging: replies are united by id, and the most recent `statusAt` wins.

## Agent API: in the page (Claude in Chrome)

Every page with pins has a hidden `<script type="application/json" id="pinpoint-comments">`.
It holds that page's comments, always current, without the screenshot. Each comment gains `number`,
`attached`, `detached` and `hasScreenshot` fields. Each pin is a `<pinpoint-pin data-pinpoint-id="…"
data-pinpoint-status="…" data-pinpoint-state="attached|detached">` element. Its button has the
accessible name `pinpoint comment N (Open): <text>`, so `read_page` and `find` can see it.

With `javascript_tool` (it runs in the page's own world):

```js
window.__pinpoint.list()                         // comments on this page
window.__pinpoint.list({ status: 'open' })       // only open ones
window.__pinpoint.get('pp_mbx3k2a1qz9ab')        // one comment
await window.__pinpoint.reply('pp_mbx3k2a1qz9ab', 'Fixed in header.tsx', 'claude')  // -> updated comment
await window.__pinpoint.setStatus('pp_mbx3k2a1qz9ab', 'done')                       // -> updated comment
await window.__pinpoint.remove('pp_mbx3k2a1qz9ab')                                 // -> { id, deleted: true }
await window.__pinpoint.focus('pp_mbx3k2a1qz9ab')  // scroll to the element and open its thread
window.__pinpoint.help                             // one-line summary
JSON.parse(document.getElementById('pinpoint-comments').textContent)  // same data, no API needed
document.querySelector('[data-pinpoint-id="pp_mbx3k2a1qz9ab"]')       // the pin element
```

`reply`, `setStatus` and `remove` only work on comments that belong to the current page. The pin's thread
shows the change straight away. A page-side reply can't use the author name `you`; it becomes `agent`.

A typical loop for an agent: `list({status:'open'})`, then `setStatus(id,'working')`. Make the change
in code, then `reply(id, 'what changed')` and `setStatus(id,'done')`.

## Agent API: HTTP (any process on this machine)

Base URL `http://127.0.0.1:7341`. Requests that carry a web page's `Origin` are refused, and so is
any `Host` other than `127.0.0.1` or `localhost`.

```sh
curl -s 'http://127.0.0.1:7341/comments'                       # all comments
curl -s 'http://127.0.0.1:7341/comments?status=open'           # by status (comma list ok: open,working)
curl -s 'http://127.0.0.1:7341/comments?url=https%3A%2F%2Fapp.example.com%2Fsettings'  # by page
curl -s 'http://127.0.0.1:7341/comments?status=open&lite=1'    # without screenshots
curl -s 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab'      # one comment
curl -s -o shot.jpg 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab/screenshot'

# reply and/or change status
curl -s -X PATCH 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab' \
  -H 'Content-Type: application/json' \
  -d '{"reply": {"text": "Fixed in header.tsx", "author": "claude"}, "status": "done"}'
# the same with the id in the body
curl -s -X PATCH 'http://127.0.0.1:7341/comments' -H 'Content-Type: application/json' \
  -d '{"id": "pp_mbx3k2a1qz9ab", "status": "working"}'

# create (or merge, if the id exists); url and text are required
curl -s -X POST 'http://127.0.0.1:7341/comments' -H 'Content-Type: application/json' \
  -d '{"url": "https://app.example.com/settings", "text": "Check the empty state"}'

# delete (leaves a tombstone; later PATCHes get 410)
curl -s -X DELETE 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab'
curl -s 'http://127.0.0.1:7341/comments?deleted=1'             # include tombstones

curl -s 'http://127.0.0.1:7341/health'
```

`?url=` matches the page as the extension does: the `#anchor` is ignored, but hash routes
(`#/inbox`, `#!/inbox`) count. `reply` may be a plain string. `author` defaults to `agent`.

Replies and status changes made over HTTP show up in the open pin's thread within about a second.
Visible tabs and the open side panel sync every second.

## Making a Claude session aware of comments

A Claude session only knows about comments if something tells it. Three ways, from manual to automatic:

1. **Ask it.** For example: "Read pinpoint/README.md, list open pinpoint comments
   (`GET /comments?status=open`), and for each one set it to working, fix it, reply with what changed,
   and set it to done."
2. **Project instructions.** Add a line to the project's `CLAUDE.md`: "Before UI work, run
   `curl -s 'http://127.0.0.1:7341/comments?status=open&lite=1'` and handle open pinpoint comments."
3. **A hook (automatic).** `scripts/claude-hook.sh` prints a short list of open and working comments,
   with the calls to answer them, and nothing when there are none or the server is down. Claude Code
   adds a hook's output to the session's context. Add it to `~/.claude/settings.json` (all projects)
   or a project's `.claude/settings.json`:

   ```json
   {
     "hooks": {
       "SessionStart": [{ "hooks": [{ "type": "command", "command": "~/Desktop/github/Claude/claude/pinpoint/scripts/claude-hook.sh" }] }],
       "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/Desktop/github/Claude/claude/pinpoint/scripts/claude-hook.sh" }] }]
     }
   }
   ```

   With `UserPromptSubmit`, a comment you pin while a session is open shows up with your next message.

## Tests

```sh
npm install          # jsdom, for the DOM tests
npm test             # node --test (needs Node 18+)
node test/page/serve.mjs   # SPA test page on http://127.0.0.1:5180 (/, /pricing, /about)
```

- `test/selector.test.js`: selector priority, uniqueness, escaping, generated ids, the short CSS path
- `test/reattach.test.js`: reload, reordered lists, changed text, removed elements (detached), SPA re-render
- `test/sync.test.js`: offline then online, server-side replies reaching the extension, conflicting
  edits, the in-flight edit race, `?status=` and `?url=`, the 127.0.0.1 binding, origin and host checks,
  a rejected comment not blocking sync, and delete (offline, over HTTP, no resurrection, delete beats a reply)

## Permissions

`activeTab`, `scripting`, `storage` and `sidePanel`, plus content scripts on `<all_urls>` (so pins come
back after a reload). The content-script match also lets the service worker reach the local server.
The element screenshot uses `activeTab`, which Chrome grants when you press Alt+C or click the
toolbar button. There is no `tabs`, `cookies`, `history` or `webRequest` permission.

## Limits

- Comments live in `chrome.storage.local`, whose quota is 10 MB. Screenshots are about 20–40 KB each,
  so that is a few hundred comments. When it is full, the side panel says "Storage full" and new
  comments fail to save.
- A comment the server rejects (too large, invalid) stays pending; it never blocks the others. The
  side panel then shows "Synced · some rejected".
- Chrome blocks content scripts on `chrome://` pages and the Web Store. `file://` pages need
  "Allow access to file URLs" on the extension's details page.
- Pins inside cross-origin iframes are not supported.
