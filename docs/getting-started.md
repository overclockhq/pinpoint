# Getting started

## 1. Get the code

```sh
git clone https://github.com/overclockhq/pinpoint.git
cd pinpoint
```

## 2. Start the server

```sh
npm start            # same as: node server/server.mjs
```

It prints:

```
pinpoint server on http://127.0.0.1:7341  data: /Users/you/.pinpoint/comments.json
```

- It needs Node 16 or newer and has no dependencies, so there is nothing to install first.
- It listens on `127.0.0.1` only.
- Comments are saved in `~/.pinpoint/comments.json`. Set `PINPOINT_DATA=/some/dir` to use another folder.
- The port comes from `extension/config.json`:

  ```json
  { "host": "127.0.0.1", "port": 7341 }
  ```

  The extension reads the same file, so after changing the port, restart the server and reload the
  extension (step 3).

The server is optional. Without it, pinpoint keeps comments in the extension and syncs them as soon
as the server is running. Agents that use HTTP do need it.

To keep it running in the background:

```sh
nohup npm start > ~/.pinpoint/server.log 2>&1 &
```

## 3. Load the extension

1. Open `chrome://extensions`.
2. Switch on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension/` folder of this repo.
4. A **pinpoint** card appears. If it shows a red **Errors** button, see
   [Troubleshooting](troubleshooting.md).

Chrome profiles each have their own extensions. If an agent drives your browser (for example Claude
in Chrome), load pinpoint in the **same profile** that the agent is connected to.

Optional: pin pinpoint to the toolbar (puzzle-piece menu → pin), and check its shortcuts at
`chrome://extensions/shortcuts`.

## 4. Leave your first comment

1. Open any web page.
2. Press **Alt+C** (Option+C on macOS), or click the pinpoint toolbar button. A hint appears at the
   top: *Click an element to comment*.
3. Move the mouse. The element under it gets an orange outline with its tag name and size.
4. Click. A comment box opens next to the element.
5. Type, then press **⌘+Enter** / **Ctrl+Enter** or click **Comment**.

A numbered dot (the pin) now sits on the element's top-right corner. Click it to open the thread.

## 5. Let an agent answer

See [Working with Claude](claude.md) for ready-made prompts and the automatic hook, or
[Agent API](agent-api.md) for the raw calls.

## Updating

```sh
git pull
```

Then restart the server, and click the **↻** reload arrow on pinpoint's card in `chrome://extensions`.
Chrome only picks up new extension code when you reload it. Already-open tabs get the new version
automatically after the reload.
