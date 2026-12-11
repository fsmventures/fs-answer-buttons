# Changelog

All notable changes to this plugin. Versions follow [semantic versioning](https://semver.org).

## 1.4.1, 2026-12-11

- A question answered on its own line, like `**Do you get e-mails?** Yes, …`, draws no buttons. A line asks only when it ends with its "?".

## Renamed, 2026-12-11

The repository is now `markussmueller/claude-answer-buttons-mod`, so its name says it is a Claude mod. The plugin stays `answer-buttons` and the marketplace stays `claude-answer-buttons`, so existing installs keep working and updating; only the install address changed. GitHub redirects the old address.

## Moved, 2026-12-11

The repository moved from `fsmventures/fs-answer-buttons` to `markussmueller/claude-answer-buttons`, and the plugin is now `answer-buttons` (marketplace `claude-answer-buttons`). The code is 1.4.0 unchanged apart from the name. GitHub redirects the old address. To switch an existing install, see "Installed it as fs-answer-buttons?" in the README.

## 1.4.0, 2026-12-10

- Lists of open points and quoted drafts draw no buttons. Only questions do.

## 1.3.7, 2026-12-10

- A long choice's button shows its label, the text before the colon, instead of a sentence cut in half.

## 1.3.6, 2026-12-10

- The caption above an unnumbered question's row is the question alone, without its inline choices or "(recommended)".

## 1.3.5, 2026-12-09

- The ✕ on the reply bar stays at the top right in a narrow window.

## 1.3.4, 2026-12-09

- The hover Reply is a ↩ icon at the bottom right of a reply.

## 1.3.3, 2026-12-09

- The ↩ line above a sent reply is stored by the sent message's id, so two equal messages never show each other's quote.

## 1.3.2, 2026-12-09

- The ↩ line no longer squeezes the sent message.

## 1.3.1, 2026-12-09

- A sent reply shows what it replied to in a dim ↩ line above it again. The app itself shows the quote only for messages queued while Claude works.

## 1.3.0, 2026-12-09

- Desktop: point at a reply to get a Reply control.
- Options with blank lines between them all get buttons.
- No second Reply where the questions already have one.

## 1.2.0, 2026-12-09

- Desktop: right-click a reply to reply to all of it, like in a messenger.

## 1.1.0, 2026-12-09

- The plugin tells Claude how to write questions, so its questions get buttons.

## 1.0.0, 2026-12-09

- First release: Yes and No under yes-or-no questions, one button per option, and Reply.
