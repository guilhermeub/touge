# ADR 0038: A question that sends the user to a page

- **Status:** accepted
- **Date:** 2026-12-07

## Context

ADR 0035 took only one of the two ways in which an agent asks the user something through ACP: a form. The other is a page. The agent sends `elicitation/create` in URL mode, with a message, an address and an id of its own, and the user does what is asked there: allows access to a service, signs in, gives a secret. What they give goes to the page and never through the client, the agent's messages or the model. The protocol requires agents to ask for anything sensitive this way, and never with a form, so an agent that needed it had no way to ask through Touge.

The protocol asks much of the client here. It must show the whole address and the host before the user decides, must not load the address or open it without the user's consent, and must open it where neither the client nor the agent's model can read the page. It should show the agent's message, make the host stand out, and warn of a name that may pass for another, such as one in Punycode. Accepting means only that the user agreed to go there. The agent may say later, with `elicitation/complete` and the same id, that what it asked for is done. It does not have to, and the client must ignore an id that it does not know or that is already done.

## Decision

1. **Touge declares URL mode**, next to form mode.
2. **The question is a box in the conversation, where it came**, like a form: the agent's name, its message, a line that says what is asked, the whole address as text with the host in a stronger color, and two buttons, one that opens the page and one that refuses. The address is never a link: only the button opens it.
3. **Touge opens only a page over HTTPS, or over HTTP on this computer** (`localhost`, `127.0.0.1`, `::1`), and none whose address carries a user name or a password. The address is read with the parser that Tauri already brings, and shown and opened as that parser writes it, so that what the user reads is where the browser goes. For any other address the agent gets the protocol's error for parameters that are not valid, and the conversation says that Touge refused the question, with the address as the agent wrote it.
4. **The page opens in the system's browser, when the user presses the button and at no other time.** Touge starts the system's own program for it (`open`, `xdg-open`, or `rundll32` with the URL handler on Windows) with the address as one argument, and no shell. It never opens the page in the app preview, which the agent's task could look into, and never loads it itself. The address is checked again where the program is started.
5. **The answer is sent when the page was handed to the browser**: accepted, with no values. If the browser could not be started, the question says why and keeps waiting.
6. **A warning in the attention color under the address** when a part of the host's name is in Punycode. It does not stop the user from opening the page.
7. **After the answer, the box says that the user agreed to go, and whether the agent said that it is done.** Until the agent says so, it says that the agent has not said. If the agent says that it is done while the question still waits, Touge answers the question as cancelled and says that it was done before the user answered here.
8. **The rest is as for a form** (ADR 0035) **and for subagents** (ADR 0037): the task waits for the user, with a notification and a line in the list of what waits; stopping the turn answers the question as cancelled; a subagent's question is answered to the subagent, in its block.
9. **The question, its address and its answer are stored** with the task's events.
10. **No new dependency.**

## Consequences

- An agent does not have to say that it is done, so a question may say for good that the agent has not said.
- Touge does not know what the user did at the page, or whether they did anything. It says only that they agreed to go.
- The protocol does not say what becomes of such a question when the turn is stopped. Touge closes it as it closes a form. If the agent says later that it is done, that is ignored.
- A page over plain HTTP that is not on this computer is refused, even in development. The protocol only asks agents to prefer HTTPS.
- The warning covers Punycode only. A name written in plain letters that resembles another, such as one with `rn` for `m`, has no warning: the host in a stronger color is what the user has to go by.
- Starting the browser was run on macOS only. On Windows and Linux it is built and its checks are run, and nothing more.
