# ADR 0025: The preview of a task's app

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Touge runs a task's app with the repository's run command (ADR 0006) and shows what it prints. To see the app, the user copied its address into a browser, away from the diff and the evidence. The review asks "does it work?", and for a web app the answer is a page.

Showing that page inside Touge means running code that an agent wrote inside the window that can read the repository, start agents and run commands. Tauri gives two ways to show another page: a second webview placed inside the window, or an `<iframe>` in the interface. In Tauri 2.13 the first needs the `unstable` feature, and a native webview is drawn above everything in the window, the dialogs and the palette included.

## Decision

1. **The preview is an `<iframe>` in the Run view**, next to the app's output. There is no fifth view. It has an address field, a button that loads the page again and one that copies the address.
2. **Touge finds the address.** It is the first local address in what the run command printed. A repository whose command prints none can set one with its commands (ADR 0006). The address that was set comes first.
3. **Only local addresses.** `http` and `https` on `localhost`, `127.0.0.1` and `[::1]`, on any port. `0.0.0.0` is read as `localhost`. Another address typed in the field is refused with a message. The window's content security policy names the same hosts in `frame-src`, so a link in the page that leads elsewhere does not load.
4. **The frame is sandboxed.** It may run scripts, send forms, open the page's own dialogs and keep its own origin, which a local app needs to work. It may not navigate the window around it or open another window.
5. **The page gets none of Touge.** No capability names the local addresses, so Tauri answers no command from them, and the frame has no Tauri object to call.
6. **The preview is shown only while the task's app runs.** One app runs at a time (ADR 0006), so there is one preview.
7. **The evidence says whether the app runs.** The evidence panel has a line with the state of the task's app, its address, and a button that opens the Run view. It is a fact about now and is not saved with the task.
8. **No unstable feature and no new dependency.**

## Consequences

- The user sees the change working beside its output, without leaving the task.
- An app that forbids being framed, with `X-Frame-Options` or `frame-ancestors`, shows an empty preview. Its address can be copied to a browser.
- Touge cannot read a frame of another origin: the address field does not follow the links that the user clicks in the page, and loading again goes back to the address in the field.
- A page with no color scheme of its own is drawn as on a white page, whatever Touge's theme.
- The preview shares the webview's storage rules for its own origin, `localhost` and its port. Two tasks that run the same app on the same port share cookies and local storage, as they would in a browser.
- Tauri's documentation says that on Linux and Android it cannot tell a request made by an `<iframe>` from one made by the window. Nothing in the frame has the Tauri object, and the content security policy keeps other origins out, but on Linux the separation rests on those two and not on Tauri's own check. This was not tested on Linux or on Windows.
- Only the first address found is shown. An app that serves on several ports needs the address set in the commands, or typed in the field.
- Apps that are not web apps have only their output, as before.
