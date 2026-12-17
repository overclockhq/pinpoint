# Using pinpoint

## Shortcuts

| Action | How |
| --- | --- |
| Pick mode on / off | **Alt+C** (Option+C on macOS), or the toolbar button |
| Leave pick mode, close a thread | **Esc** |
| In pick mode: outline the parent / back to the child | **↑** / **↓** |
| Save a comment or reply | **⌘+Enter** / **Ctrl+Enter** |
| Open the side panel | **Alt+Shift+C**, the **All comments** link in any thread, or Chrome's side-panel menu |

Change the shortcuts at `chrome://extensions/shortcuts`. Alt+C also works when Chrome's own shortcut
is unassigned, except while you are typing in a text field, where Option+C still types "ç".

## Pick mode

While pick mode is on, a transparent layer covers the page:

- The element under the mouse gets an outline with its tag and size. Nothing on the page moves.
- pinpoint outlines the **smallest** element under the mouse, even text inside diagrams and canvases
  that sit under a transparent pan/zoom layer or ignore the mouse.
- Connector lines and arrows (SVG lines and paths) are picked when the mouse is within 5 px of the
  line itself; their outline is padded so even a 1 px line shows.
- Want something bigger, like the whole card around a label? Press **↑** to move the outline to the
  parent element, **↓** to go back.
- Clicks, presses and taps go to pinpoint, not the page. An open menu or dropdown stays open, so you
  can comment on its items.
- Scrolling still works.
- Clicking an element saves a screenshot of it first, then opens the comment box.

![Pick mode: the hovered button is outlined and labelled with its tag and size](images/pick-mode.png)

![The comment box opens next to the picked element](images/new-comment.png)

## Pins

Each comment on the page has a small numbered dot. Its colour shows the status:

| Colour | Status |
| --- | --- |
| Orange | Open |
| Blue | Working (an agent or person is on it) |
| Green | Done |
| Grey | Won't fix |

When several comments are on one element, their pins sit side by side. A pin is hidden while its
element is scrolled out of view.

## Threads

Click a pin to open its thread:

- **Header**: the comment number, who wrote it and when, and the element it is on (tag and text).
- **Status**: Open, Working, Done or Won't fix. Click to change it.
- **Replies**: every reply, with author and time. Replies from agents appear here within a second,
  without reloading.
- **Reply box**: type and press **⌘/Ctrl+Enter** or click **Reply**.
- **Delete**: click **Delete**, then **Confirm delete**. Clicking elsewhere cancels.
- **Footer**: the comment id (agents use it), the sync state, and **All comments**.

![A thread: the comment, its status, and two replies from an agent](images/thread.png)

## Detached pins

pinpoint finds the element again after a reload or a route change. If it can't (the element was
removed, or the page changed beyond recognition), the pin moves to the bottom-right corner of the
window, labelled **Detached** with the element's saved text. Its thread works as usual and also says
the element is gone.

![A detached pin in the corner, with its thread explaining the element is gone](images/detached.png)

A detached pin re-attaches on its own if the element comes back. pinpoint never deletes a comment
because its element is missing.

## The side panel

Open it with **Alt+Shift+C**. It lists every comment from every tab, newest activity first:

- **Status filter**: All, Open, Working, Done, Won't fix.
- **Page filter**: one entry per page, with its comment count.
- **Search**: matches URL, page title, comment text and element text.
- **Each row**: the comment, its status, last activity, reply count, page, latest reply and the
  element screenshot.
- **Click a row** to jump to the element: pinpoint switches to the page's tab (or opens it), scrolls to
  the element and opens the thread.
- **Delete** on a row, then **Confirm delete**.
- **Top right**: sync state. *Synced · 127.0.0.1:7341*, *Offline · will sync*, *Synced · some
  rejected*, or *Storage full*.

## Which page a comment belongs to

A comment belongs to the page's URL without its `#anchor`, so `/docs#intro` and `/docs` share
comments. Hash routes (`#/inbox`, `#!/inbox`) count as different pages, because single-page apps use
them as routes. Query strings count too: `/search?q=a` and `/search?q=b` are different pages.

## Deleting

A delete removes the comment everywhere: this tab, other tabs, the side panel, the server, and
agents' views. It syncs like any other change, so a delete made offline reaches the server later. A
deleted comment can't be restored.

If you only want it out of the way, set it to **Done** or **Won't fix** instead.

## Where it works

Any `http`, `https` page. Not on `chrome://` pages or the Chrome Web Store (Chrome forbids
extensions there). For `file://` pages, turn on **Allow access to file URLs** on pinpoint's details
page. Elements inside cross-origin iframes can't be pinned.
