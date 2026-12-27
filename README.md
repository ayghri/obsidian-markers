# Vim Markers

Show your Vim marks next to the line numbers in [Obsidian](https://obsidian.md).

![Bookmark-shaped markers next to the line numbers](images/screenshot.png)

The plugin works with Obsidian's built-in Vim mode and doesn't add any key bindings.
Press `ma` and a small bookmark with an `a` appears beside the line.

## Usage

1. Turn on **Settings → Editor → Vim key bindings**.
2. Set a mark with `m` followed by a letter, digit or `_`.
3. Jump back to it with `` ` `` or `'` followed by the same character.

## Commands

- **Clear marks in current note**: removes every mark in the note, local and global.
- **Clear marks in all notes**: removes every mark in the vault, local and global.

Run these from the command palette, or give them a hotkey in **Settings → Hotkeys**. They can't be undone.

## Saved marks

Lowercase letters, digits and `_` are per-note local marks. Capital letters are global marks that allow to jump across notes. You can change which characters are local or global in the settings.

This plugin tracks marks across notes using Obsidian's local storage (outside sync), including after a restart.

## Settings

| Setting                        | What it does                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| **Local marks**                | Characters or ranges for marks that belong to one note. Add `<>` to show the ends of the last visual selection.     |
| **Global marks**               | Characters or ranges for marks shared by all notes.                                                                 |
| **Format**                     | Text to show. `%m` is the mark, so `[%m]` shows `[a]`.                                                              |
| **Shape**                      | A bookmark, or plain text.                                                                                          |
| **Position**                   | Left of the line number, right of it, or in its place. If line numbers are off, markers are always on the left.     |
| **Offset**                     | Gap from the line number, in pixels.                                                                                |
| **Marks per line**             | How many marks to show on one line before `…`.                                                                      |
| **Mark colors**                | Any CSS color, for local and global marks. By default, local marks use your accent color and global marks are blue. |
| **Bookmark text color**        | Any CSS color.                                                                                                      |
| **Font**, **size**, **weight** | Any CSS value. `inherit` matches the line numbers.                                                                  |
| **Extra CSS**                  | More CSS for the marker, such as `opacity: 0.8`. It overrides the other style settings.                             |

To style markers from a CSS snippet, use the `.vim-markers-label` class, with `.is-local` or `.is-global`.

## Limitations

- Jumping to a global mark in another note goes to its exact position, with both `` ` `` and `'`. Commands that use one, such as ``d`A``, only open the note.
- If a note is edited outside Obsidian, its marks keep their old line numbers: a mark past the end of the note is hidden until the note is long enough again.
- Wide markers can be cut off at the edge of a narrow pane.

## Installation

- **Community plugins**: In Obsidian, go to **Settings → Community plugins → Browse** and search for "Vim Markers".

- **Manual**: download `main.js`, `manifest.json` and `styles.css` from the latest release into `<your vault>/.obsidian/plugins/vim-markers/`, then turn the plugin on in **Settings → Community plugins**.

## License

[MIT](LICENSE)
