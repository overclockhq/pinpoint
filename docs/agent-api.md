# Agent API

An agent can work with comments in two ways:

- **In the page**, when it drives the browser (Claude in Chrome, Playwright, DevTools): read the page's
  comments and call `window.__pinpoint`.
- **Over HTTP**, from any process on the same machine: the local server at `http://127.0.0.1:7341`.

Both reach the same comments, and a change made through one shows up in the other, and in the pin's
thread, within about a second.

## The usual loop

1. List open comments.
2. Set one to `working`, so the person sees it has been picked up.
3. Make the change in the code.
4. Reply with what changed.
5. Set it to `done` (or `wontfix`, with a reply saying why).

## In the page

### Reading

Every page with pins has a hidden element with that page's comments, kept current:

```html
<script type="application/json" id="pinpoint-comments">[ ...comments... ]</script>
```

```js
JSON.parse(document.getElementById('pinpoint-comments').textContent)
```

Screenshots are left out to keep it small (`hasScreenshot: true` says one exists; fetch it over
HTTP). Each comment also gets:

| Field | Meaning |
| --- | --- |
| `number` | The number shown on the pin |
| `attached` / `detached` | Whether the element was found on the page |

Each pin is an element:

```html
<pinpoint-pin data-pinpoint-id="pp_…" data-pinpoint-status="open" data-pinpoint-state="attached">
```

Its button's accessible name is `pinpoint comment 2 (Open): <comment text>`, so accessibility-tree
readers (Claude in Chrome's `read_page` and `find`) see pins as buttons.

### `window.__pinpoint`

It is defined on every page (it runs in the page's own JavaScript world).

```js
window.__pinpoint.list()                          // comments on this page
window.__pinpoint.list({ status: 'open' })        // only open ones
window.__pinpoint.get('pp_mbx3k2a1qz9ab')         // one comment, or null

await window.__pinpoint.setStatus('pp_mbx3k2a1qz9ab', 'working')
await window.__pinpoint.reply('pp_mbx3k2a1qz9ab', 'Made it the primary button in Header.tsx', 'claude')
await window.__pinpoint.setStatus('pp_mbx3k2a1qz9ab', 'done')

await window.__pinpoint.focus('pp_mbx3k2a1qz9ab') // scroll to the element and open its thread
await window.__pinpoint.remove('pp_mbx3k2a1qz9ab') // delete for good -> { id, deleted: true }

window.__pinpoint.help                            // one-line summary
window.__pinpoint.statuses                        // ['open', 'working', 'done', 'wontfix']
```

| Call | Returns | Notes |
| --- | --- | --- |
| `list(filter?)` | array, synchronously | `filter.status` narrows it |
| `get(id)` | comment or `null` | |
| `reply(id, text, author?)` | Promise → updated comment | `author` defaults to `agent`; it can't be `you` |
| `setStatus(id, status)` | Promise → updated comment | `open`, `working`, `done` or `wontfix` |
| `remove(id)` | Promise → `{ id, deleted: true }` | |
| `focus(id)` | Promise → `{ ok, attached }` | |

The promises reject with a clear message on a bad id, an empty reply, a bad status, or a comment
that belongs to another page. All calls only reach comments on the **current page**; to work across
pages, use HTTP.

Replies made here are tagged `"via": "page"`, because any script on the page could make them.

## Over HTTP

Base URL: `http://127.0.0.1:7341` (the port is in `extension/config.json`). Responses are JSON.

### Read

```sh
curl -s 'http://127.0.0.1:7341/comments'                       # every comment
curl -s 'http://127.0.0.1:7341/comments?status=open'           # by status
curl -s 'http://127.0.0.1:7341/comments?status=open,working'   # several statuses
curl -s 'http://127.0.0.1:7341/comments?url=https%3A%2F%2Fapp.example.com%2Fsettings'  # one page
curl -s 'http://127.0.0.1:7341/comments?status=open&lite=1'    # without screenshots (much smaller)
curl -s 'http://127.0.0.1:7341/comments?deleted=1'             # include deleted (tombstones)
curl -s 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab'      # one comment
curl -s -o shot.jpg 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab/screenshot'   # the JPEG
curl -s 'http://127.0.0.1:7341/health'                         # { ok, comments, file }
```

`?url=` matches pages the way the extension does: the `#anchor` is ignored, hash routes count.

### Reply, change status

```sh
curl -s -X PATCH 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab' \
  -H 'Content-Type: application/json' \
  -d '{"status": "working"}'

curl -s -X PATCH 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab' \
  -H 'Content-Type: application/json' \
  -d '{"reply": {"text": "Made it the primary button in Header.tsx", "author": "claude"}, "status": "done"}'
```

- Send `status`, `reply`, or both. `reply` can also be a plain string; `author` defaults to `agent`.
- `PATCH /comments` with `"id"` in the body works too.
- Replies made here are tagged `"via": "http"`.

### Create

```sh
curl -s -X POST 'http://127.0.0.1:7341/comments' \
  -H 'Content-Type: application/json' \
  -d '{"url": "https://app.example.com/settings", "text": "Check the empty state"}'
```

`url` and `text` are required. The rest gets defaults (`status: open`, a new `id`). A comment created
this way has no selector, so on the page it shows as a detached pin unless you also send `selector`,
`tag` and `elementText` (see [Data model](data-model.md)). POSTing an existing `id` merges into it.

### Delete

```sh
curl -s -X DELETE 'http://127.0.0.1:7341/comments/pp_mbx3k2a1qz9ab'
```

The comment becomes a tombstone and disappears from normal lists and from the page. Later `PATCH`
calls on it get `410 Gone`.

### Status codes

| Code | When |
| --- | --- |
| 200 / 201 | OK / created |
| 400 | Invalid JSON, missing `url` or `text`, bad status, text over 4000 characters |
| 403 | The request came from a web page (`Origin` header) or a foreign `Host` |
| 404 | No such comment |
| 410 | The comment was deleted |
| 413 | Body over 8 MB |

## Picking the right tool

| You want to | Use |
| --- | --- |
| See comments while looking at the page | The page JSON or `list()` |
| Work through every open comment across sites | `GET /comments?status=open&lite=1` |
| See what the person saw | `GET /comments/<id>/screenshot`, or `focus(id)` and take a screenshot |
| Find the element in the code | `selector`, `elementText`, `tag` and `url` from the comment |
