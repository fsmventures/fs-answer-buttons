# Answer buttons, a Claude mod

When a Claude Code reply asks you something, this Claude mod puts answer buttons under it. Tap **Yes**, **No** or one of the options, and your answer goes out as your next message. **Reply** puts a draft that names the question into the message box, so you can write a longer answer.

![Answer buttons under a reply in the Claude desktop app](docs/desktop.png)

![The same reply in a terminal session](docs/terminal.png)

Once answered, each row keeps your answer, with a way to change it:

![Answered questions in the desktop app](docs/desktop-answered.png)

## What you get

- **Yes and No** under a yes-or-no question.
- **One button per option** when the question lists choices (A, B, C or 1, 2, 3). An option marked `(recommended)` becomes the main button.
- **Reply** to answer in your own words: it fills the message box with the question it answers.
- **What a tap sends** names the question, so Claude knows what you answered, even several replies later:
  `1 «Merge the image fix now?»: yes`
- **Buttons stay** under every reply until you answer them, also after newer replies come in, so you can work through a long list at your own pace.
- **Answered questions stay answered**: the row then reads `✓ Yes` with **Change** beside it, also after you close and resume the chat.
- **Every row says which question it answers**: the question's number, as the reply shows it. A question without a number shows its own words above its buttons.
- **Reply like in a messenger** (desktop app): point at a reply without questions and a quiet **↩** shows at its bottom right, or right-click any reply and pick **Reply**. A *Reply to Claude* bar shows above the message box, with ✕ to cancel, and your next message goes out quoting it; above your sent message a dim ↩ line shows what it replied to. No need to select anything first; the menu also lists each question in that reply, and right-clicking a selection gives *Reply to this*, *Yes to this* and *No to this*.

It draws in the terminal, the desktop app, VS Code and the mobile apps.

## What counts as a question

The mod reads Claude's reply as it is written, and it tells Claude how to ask so the buttons can read it: each question as a numbered or bold line ending in "?", options on their own lines below (a blank line between them is fine), the recommended one marked `(recommended)`. Ask Claude to *show you some answer buttons* to try it.

In detail:

- a numbered line that asks: `2. Send the draft today?`
- a question on its own bold line: `**Shall I send Lena the draft?**`
- options on the lines below: `A. Mountain at dawn`, `**B** Team photo`, `- C: later`, or `1.` `2.` `3.` under a question without a number of its own
- options in one line: `Which name: 1 acme-live, 2 acme-collab?` or, on the next line, `A: Send it · B: Wait`
- a ticket id in the question (`WEB-212`) goes out with the answer, so Claude knows which ticket you mean

A line that goes on after its "?" asks nothing: `**Do you get e-mails?** Yes, at the main address.` is a lead-in Claude answers right there, so it gets no row. A reason for a real question goes on the line below it.

Open questions (*which*, *what*, *how* … and *this or that?*) get no Yes and No; without written options they get no row at all, since you answer them by typing. Quotes, code blocks and tables are left alone: they hold drafts and material for someone else. English and German questions are both understood.

## Requirements

Claude Code with plugin support: the terminal, the desktop app's Code tab, VS Code or the mobile apps. `claude plugin test .` runs the tests in `tests/`. Nothing else to install.

## Install

Paste this into Claude Code (a terminal session or the desktop app's Code tab) and Claude installs it for you:

```text
Install the Claude mod "answer-buttons" for me. Run `claude plugin install answer-buttons --marketplace markussmueller/claude-answer-buttons-mod --scope user -y`, then tell me to type /reload-plugins (new chats pick it up on their own).
```

Or run it yourself from a shell:

```bash
claude plugin install answer-buttons --marketplace markussmueller/claude-answer-buttons-mod --scope user
```

At the prompt of a Claude Code terminal session, the same is `/plugin install answer-buttons --marketplace markussmueller/claude-answer-buttons-mod`: answer `y` to add the marketplace, then pick **user** so it works in every project, the desktop app's sessions included.

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `markussmueller/claude-answer-buttons-mod`, then **Add plugin**.

## Remove

```bash
claude plugin uninstall answer-buttons@claude-answer-buttons
claude plugin marketplace remove claude-answer-buttons
```

`claude plugin disable answer-buttons@claude-answer-buttons` switches it off and keeps it installed.

### Installed it as fs-answer-buttons?

Until 11 Dec 2026 this plugin was `fs-answer-buttons` in `fsmventures/fs-answer-buttons`. That copy keeps working but gets no updates. To move over:

```bash
claude plugin uninstall fs-answer-buttons@fs-answer-buttons
claude plugin marketplace remove fs-answer-buttons
claude plugin install answer-buttons --marketplace markussmueller/claude-answer-buttons-mod --scope user
```

Rows you had already answered show their buttons again, because the answers were stored under the old name.

## Limits

- It only reads questions written the way "What counts as a question" describes. Claude follows that most of the time because the plugin tells it how to ask, but a question buried in a paragraph gets no row.
- Open questions without written options get no buttons: you type those answers.
- The messenger-style Reply (right-click, the ↩ on hover, the bar above the message box) is desktop-app only. The terminal and the other surfaces show the buttons and the per-question Reply.
- Plugins cannot add to the app's own icon row under a reply, so the buttons sit below the reply text.
- It keeps the last 300 answered questions per chat.

## Privacy

The mod runs inside Claude Code on your machine and sends nothing anywhere of its own. It adds one short paragraph to Claude's instructions, the one on how to ask questions, which goes out with your chat like the rest of them. A tap does one thing: it sends your answer as a message in the chat you tapped in. It remembers which questions you answered (up to 300) in that chat's own state.

## Development

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

```bash
claude --plugin-dir .
```

The code is in `hooks/`: `points.ts` finds the questions, `register.tsx` draws the buttons. `claude plugin test .` runs the tests in `tests/`.

## Problems

Open an issue on GitHub with your Claude Code version, the question Claude asked and what the buttons showed. A security problem goes privately through **Report a vulnerability** on the repository's Security tab, not into a public issue.

## License

MIT © 2026 Markus Müller. See [LICENSE](LICENSE) and [CHANGELOG.md](CHANGELOG.md).
