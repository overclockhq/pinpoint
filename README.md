# pinpoint

Pin comments to any element on any web page, and let a coding agent read them, answer them, and
mark them done.

You point at the thing that is wrong ("this button should be primary", "this table overflows on
narrow screens") and pinpoint saves exactly which element you meant: a stable selector, its text, its
position and a screenshot of it. An agent such as Claude, working in your codebase, picks the comment
up, makes the change, replies in the pin's thread and closes it. You see the reply on the page.

Everything stays on your machine. The extension talks only to a small server on `127.0.0.1`.

![Pin a comment, an agent replies, the comment is closed](docs/images/pin-reply-done.gif)

| Pick an element | Write the comment | The agent answers in the thread |
| --- | --- | --- |
| ![Pick mode outlines the element under the mouse](docs/images/pick-mode.png) | ![The comment box opens next to the element](docs/images/new-comment.png) | ![A thread with two agent replies, marked done](docs/images/thread.png) |

## What it does

- **Pick and pin.** Press **Alt+C** (Option+C on macOS) or click the toolbar button, hover to
  outline an element, click it, and type. The page never shifts while you pick.
- **Threads with status.** Each pin has a reply thread and a status: open, working, done or won't fix.
- **Pins that stay put.** Pins find their element again after a reload and after single-page-app
  route changes. If the element is gone, the pin shows as **Detached** with the text it had. Comments
  are never dropped on their own.
- **One list for every tab.** A side panel lists every comment, filterable by status and page. Click
  one to jump to its element.
- **Agent-readable.** Agents read and answer comments from inside the page (`window.__pinpoint`) or
  over HTTP (`GET/POST/PATCH/DELETE /comments`). Replies show up in the pin's thread within a second.
- **Works offline.** Comments are kept in the extension and synced when the server is running.

## Quick start

```sh
git clone https://github.com/overclockhq/pinpoint.git
cd pinpoint
npm start                 # local server on http://127.0.0.1:7341 (Node 16+)
```

Then in Chrome: open `chrome://extensions`, switch on **Developer mode**, click **Load unpacked** and
choose the `extension/` folder. Open any page, press **Alt+C**, and click an element.

To have an agent answer, tell it to read [docs/agent-api.md](docs/agent-api.md), or set up the
[Claude Code hook](docs/claude.md#3-a-hook-automatic) so every session sees open comments by itself.

## Using it with Claude

Claude works on your comments in a simple loop: list the open ones, mark one **working**, change the
code, reply with what changed, and mark it **done**. You watch the reply appear on the pin.

**Claude Code** (in your terminal) talks to the local server:

```sh
curl -s 'http://127.0.0.1:7341/comments?status=open&lite=1'          # what's open
curl -s -X PATCH http://127.0.0.1:7341/comments/<id> -H 'Content-Type: application/json' \
  -d '{"reply": {"text": "Made it the primary button in Hero.tsx", "author": "claude"}, "status": "done"}'
```

**Claude in Chrome** (driving your browser) reads the comments straight from the page:

```js
window.__pinpoint.list({ status: 'open' })
await window.__pinpoint.reply(id, 'Made it the primary button in Hero.tsx', 'claude')
await window.__pinpoint.setStatus(id, 'done')
```

Three ways to get Claude to pick comments up:

1. **Ask it.** Paste: *"Read `<path-to-pinpoint>/docs/agent-api.md`, list open pinpoint comments,
   and for each one: set it to working, make the change, reply with what you changed, set it to done."*
2. **Add a line to your project's `CLAUDE.md`**: *"Before UI work, check
   `curl -s 'http://127.0.0.1:7341/comments?status=open&lite=1'` and handle open pinpoint comments."*
3. **Automatic, with a hook.** `scripts/claude-hook.sh` adds a short list of open comments to every
   Claude Code session (and stays silent when there are none). Add it to `~/.claude/settings.json`:

   ```json
   {
     "hooks": {
       "SessionStart":     [{ "hooks": [{ "type": "command", "command": "<path-to-pinpoint>/scripts/claude-hook.sh" }] }],
       "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "<path-to-pinpoint>/scripts/claude-hook.sh" }] }]
     }
   }
   ```

More prompts and tips: [docs/claude.md](docs/claude.md). Every call: [docs/agent-api.md](docs/agent-api.md).

## Documentation

| Guide | What's in it |
| --- | --- |
| [Getting started](docs/getting-started.md) | Install, start the server, first comment, updating |
| [Using pinpoint](docs/using.md) | Pick mode, threads, status, delete, side panel, detached pins, shortcuts |
| [Agent API](docs/agent-api.md) | The exact `window.__pinpoint` and HTTP calls an agent uses |
| [Working with Claude](docs/claude.md) | Claude in Chrome, Claude Code, the automatic hook, ready-made prompts |
| [Data model](docs/data-model.md) | Every field of a comment, selectors, merging and deletes |
| [How it works](docs/how-it-works.md) | Architecture, sync, re-attach, security and permissions |
| [Development](docs/development.md) | Repo layout, tests, the local test page, releasing changes |
| [Troubleshooting](docs/troubleshooting.md) | Shortcut does nothing, server offline, wrong profile, storage full |

## Privacy

- The server listens on `127.0.0.1` only, and refuses requests from web pages (any `Origin` other
  than a Chrome extension) and DNS-rebinding hosts.
- The extension never reads or writes the page's cookies or localStorage, and has no `tabs`,
  `cookies`, `history` or `webRequest` permission.
- So that agents can read them, a page with pins carries its comments in its DOM. Scripts on that
  page can see them, so avoid writing secrets in comments on third-party sites. See
  [How it works](docs/how-it-works.md#what-a-page-can-see).

## Requirements

Chrome 116 or newer. Node 16 or newer for the server; Node 18 or newer to run the tests.
