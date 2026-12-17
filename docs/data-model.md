# Data model

## A comment

As stored in `~/.pinpoint/comments.json` (under `comments`) and returned by `GET /comments`:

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
    { "id": "r_mbx3m0c7k2p1d", "author": "claude", "text": "Done, it uses the primary style now.",
      "at": "2026-12-15T07:12:30.000Z", "via": "http" }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `id` | Unique id, `pp_` + time + random |
| `url` | The tab's full URL when the comment was made |
| `pageTitle` | The page's `<title>` then |
| `selector` | A CSS selector for the element (see below) |
| `selectorKind` | Which rule made it: `testid`, `id`, `aria` or `css` |
| `tag`, `role` | The element's tag name and ARIA role (explicit or implied) |
| `elementText` | The element's visible text, whitespace collapsed, at most 300 characters |
| `rect` | Bounding box at pick time: viewport `x`/`y`, document `docX`/`docY`, size, viewport size, pixel ratio |
| `screenshot` | JPEG crop of the element from the visible viewport, at most 480×360, as a data URL |
| `text` | The comment, at most 4000 characters |
| `author` | `you` for comments made in the extension; `agent` by default over HTTP |
| `status` | `open`, `working`, `done` or `wontfix` |
| `statusAt` | When the status last changed |
| `createdAt`, `updatedAt` | ISO 8601 timestamps |
| `replies` | The thread, oldest first |

A reply has `id`, `author`, `text` (at most 4000 characters), `at`, and `via` when it didn't come
from the extension's own reply box: `page` (from `window.__pinpoint`) or `http` (from the server).

## Selectors

pinpoint picks the first of these that matches exactly one element:

1. A test id: `data-testid`, `data-test-id`, `data-test`, `data-cy` or `data-qa`, giving
   `[data-testid="save"]`.
2. The element's `id`, giving `#save`. Ids that look generated (`:r3:`, long numbers, UUIDs, `ember123`,
   `radix-…`) are skipped, because they change between page loads.
3. `aria-label` plus role: `[role="tab"][aria-label="Billing"]`, or `button[aria-label="Close"]` when
   the role is implied by the tag.
4. A short CSS path, such as `#pricing > ul > li:nth-of-type(2) > span`. It is anchored on the nearest
   ancestor with a test id or a stable id, and stops as soon as it is unique.

## Finding the element again

On every load, route change and DOM change, each comment looks for its element:

1. Run the selector. For `testid`, `id` and `aria` selectors a match is accepted as is. A `css`
   match is accepted only if its text still resembles `elementText`, because a list that was
   re-sorted would otherwise put the pin on the wrong item.
2. Otherwise, look for an element with the same tag and exactly the saved text. If several match, take
   the one closest to the saved position.
3. Otherwise the pin is **detached**.

## Merging

The extension and the server each hold a copy, and both can change while apart (offline, or an agent
replying over HTTP). When copies meet:

- Replies are combined by id, so no reply is lost.
- The status with the later `statusAt` wins.
- Descriptive fields (text, selector, …) are set once and never edited.
- A delete wins over everything (see below).

The result is the same whichever copy is merged into which.

## Deletes

Deleting turns a comment into a tombstone:

```json
{ "id": "pp_mbx3k2a1qz9ab", "url": "https://app.example.com/settings", "deleted": true,
  "deletedAt": "2026-12-16T10:00:00.000Z", "createdAt": "…", "updatedAt": "…" }
```

Text, replies and screenshot are gone. The tombstone syncs like any other change, so a stale copy
that turns up later (another tab, an offline client) can't bring the comment back. `GET /comments`
leaves tombstones out unless you add `?deleted=1`.

## The file

`~/.pinpoint/comments.json`:

```json
{ "version": 1, "comments": [ ...comments and tombstones... ] }
```

It is written whole on each change (to a temporary file, then renamed), so it is never half-written.
Back it up by copying it. If you delete it, the extension sends its comments again on the next sync.
