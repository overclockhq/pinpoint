# Troubleshooting

## Alt+C does nothing

- Click on the page first, so it has keyboard focus (not the address bar).
- Check `chrome://extensions/shortcuts`. If another extension took Alt+C, pick another key for
  "Turn pick mode on or off". The in-page Alt+C still works as a fallback.
- On a page you opened before installing or reloading pinpoint, click the toolbar button once.
- It can't work on `chrome://` pages or the Chrome Web Store.

## My changes to the extension don't show up

Chrome runs the copy it loaded. Click **↻** on pinpoint's card in `chrome://extensions`. If you use
several Chrome profiles, do it in the profile where you test; each profile loads extensions
separately. To check the running build on a page:

```js
document.querySelector('pinpoint-root').dataset.pinpointVersion
```

## A comment has no screenshot

Chrome only lets pinpoint capture the tab right after you use **its** shortcut (Alt+C as set in
`chrome://extensions/shortcuts`) or click the toolbar button. If Chrome's shortcut is unassigned and
pick mode was started by pinpoint's in-page Alt+C fallback, the comment is saved without a screenshot
and the comment box says so. Assign the shortcut, or start pick mode from the toolbar button.

## The side panel says "Offline · will sync"

The extension can't reach the server.

- Is it running? `curl -s 127.0.0.1:7341/health`
- Same port? Compare `extension/config.json` with the port the server printed. After changing it,
  restart the server and reload the extension.
- If an agent's sandbox started the server, Chrome may not be able to connect to it. Start it from a
  normal terminal.

Your comments are safe; they sync as soon as the server is up.

## "Synced · some rejected"

The server refused one or more comments, usually because they are too long (4000 characters). They
stay in the extension; everything else syncs. Hover over the label for the reason.

## "Storage full"

The extension's storage (10 MB) is full, mostly with screenshots. Delete comments you no longer need,
from the side panel or a thread.

## A pin shows "Detached"

pinpoint couldn't find the element. It was removed, renamed beyond recognition, or hasn't rendered
yet. It re-attaches on its own if the element comes back. If it's gone for good, act on the saved text
in the thread, then set the comment to done or delete it.

## Pick mode outlines a big area instead of the text I want

Move the mouse slightly, or use **↓** to walk back down after **↑**. pinpoint picks the smallest
element under the cursor, including labels under a diagram's overlay. If a page draws text on a
`<canvas>`, there is no element for that text; pin the canvas and say which label in the comment.

## A pin sits on the wrong element

This can happen when the element had no test id, id or aria-label and the page changed a lot. Adding
`data-testid` to elements you comment on often makes pins rock solid.

## `window.__pinpoint` is undefined

- The page was opened before pinpoint was installed or reloaded: reload the page.
- The extension is loaded in another Chrome profile than the one your agent drives.
- Chrome doesn't run extensions on `chrome://` pages, the Web Store, or `file://` pages unless
  **Allow access to file URLs** is on.

## The server won't start: `EADDRINUSE`

Something already uses the port. Stop the other pinpoint server, or change `port` in
`extension/config.json` and reload the extension.
