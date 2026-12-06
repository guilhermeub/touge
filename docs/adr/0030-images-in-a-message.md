# ADR 0030: Images in a message

- **Status:** accepted
- **Date:** 2026-12-06

## Context

What a user sees is often the fastest way to say what is wrong: an error on the screen, a layout that broke. A message to an agent was text and links to files (ADR 0029), so a picture had to be put into words.

ACP lets a message carry an image as a block with its kind and its bytes in base64, and only to an agent that says, when the connection starts, that it takes images.

Three things stood in the way. The conversation is a log in the database, read whole when a task is opened (ADR 0003). The content policy of the window let the page show no image that was not part of the app. And Tauri takes files dropped on a window for its own events by default, so the page never gets them.

## Decision

1. **Pasted or dropped.** An image pasted into the message field, or an image file dropped on it, is attached to the message. There is no button for it: the field gets no more controls.
2. **Four kinds, a size and a count.** PNG, JPEG, GIF and WebP, at most 5 MB each and 8 in a message. Anything else is refused with the reason. Touge does not resize or convert an image: that would take a dependency or image code of our own. The screen checks first, and the backend checks again.
3. **A file for each image, a name in the log.** An image is kept in an `images` folder next to the database, under its task's number, named after a hash of its bytes and its kind. The message's event keeps only the names. The same image sent twice in a task is one file.
4. **Only names that Touge gave are read.** The command that reads an image takes the task and a name, and refuses any name that is not sixteen hexadecimal digits and one of the four endings. Nothing else on the disk can be read through it.
5. **Deleted with the task.** Deleting a task deletes its folder of images. Cleaning up a delivered task keeps them, like the rest of its conversation.
6. **Sent as image blocks after the text**, before the links to files.
7. **Only to an agent that takes them.** The session says whether its agent takes images, as it says its commands and modes, and the answer is remembered for each kind of agent. The field refuses an image for an agent that said no. When no agent of that kind has said yet, the image is attached, and a message with images to an agent that then says no fails without being sent, with the reason.
8. **Shown from memory.** The page gets an image's bytes from the backend and shows them from memory. The content policy gains `img-src 'self' blob:`, which allows that and nothing from the network.
9. **The page takes dropped files.** The window's `dragDropEnabled` is off, as Tauri's docs ask for HTML drag and drop to work on Windows. Touge used none of Tauri's own drop events.
10. **No new dependency.** Base64 is a small module of our own, with tests.

## Consequences

- An image goes over the app's internal channel as base64 text, a third larger than the file. At 5 MB and 8 images that is acceptable; it would not be for video.
- The images are outside the database, so a copy of `touge.db` alone has conversations whose images are missing. The conversation says so in the image's place.
- A screenshot from a large screen can pass 5 MB as a PNG and be refused. The user has to crop it or save it as JPEG.
- A drop of several files of which one is not an image attaches none, and says why.
- Images that an agent sends back, audio and other attachments are still left out.
