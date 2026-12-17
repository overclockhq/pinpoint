# Working with Claude

A Claude session only knows about your comments if something tells it. There are three ways, from
manual to automatic. They work together.

## 1. Ask it

Paste a prompt like this into Claude Code (adjust the path):

> Read `<path-to-pinpoint>/docs/agent-api.md`. List the open pinpoint comments with
> `curl -s 'http://127.0.0.1:7341/comments?status=open&lite=1'`. For each one that belongs to this
> project: set it to working, find the element in the code from its url, selector and element text,
> make the change, reply with what you changed (author "claude"), and set it to done. If one isn't
> for this project or you disagree, reply with why and leave it open.

With Claude in Chrome, Claude can also read comments straight from the page:

> On the current tab, run `window.__pinpoint.list({status: 'open'})`. Work through each comment as
> above, then reply with `window.__pinpoint.reply(id, text, 'claude')` and close it with
> `window.__pinpoint.setStatus(id, 'done')`.

## 2. Project instructions

Add this to the project's `CLAUDE.md` so every session in that project checks for comments:

```markdown
## pinpoint comments
Before UI work, run `curl -s 'http://127.0.0.1:7341/comments?status=open&lite=1'`.
Handle comments whose url belongs to this app: set working, fix, reply with what changed, set done.
API: <path-to-pinpoint>/docs/agent-api.md
```

## 3. A hook (automatic)

`scripts/claude-hook.sh` prints a short summary of open and working comments, with the calls to
answer them. It prints nothing when there are none or the server isn't running, so it costs nothing
when idle. Claude Code adds a hook's output to the session's context.

Add it to `~/.claude/settings.json` (every project) or a project's `.claude/settings.json`, using the
full path to your clone:

```json
{
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "<path-to-pinpoint>/scripts/claude-hook.sh" }] }
    ],
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "command": "<path-to-pinpoint>/scripts/claude-hook.sh" }] }
    ]
  }
}
```

- `SessionStart`: a new session starts knowing what is open.
- `UserPromptSubmit`: a comment you pin while a session is open reaches it with your next message.

What the session sees:

```
pinpoint: 1 open comment(s) on page elements (server http://127.0.0.1:7341).
- pp_mxodsmhnny11y [open] http://localhost:4410/docs <h1> "Developer docs": Make the title shorter
Handle them when relevant: set working, make the change, reply with what changed, set done.
  curl -s -X PATCH http://127.0.0.1:7341/comments/<id> ... -d '{"status":"working"}'
  ...
```

Try it by hand first: `./scripts/claude-hook.sh`.

## Claude in Chrome tips

- Load pinpoint in the **same Chrome profile** Claude in Chrome is connected to.
- `read_page` and `find` see pins as buttons named `pinpoint comment N (Status): …`.
- `javascript_tool` runs in the page's own world, so `window.__pinpoint` works there directly.
- `focus(id)` scrolls to the element and opens its thread, which is handy before a screenshot.
- Replies appear in the thread within a second, so the person watching the page sees the answer arrive.
