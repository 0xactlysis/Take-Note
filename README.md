# Take-Note

A lightweight GNOME Shell top-bar extension for creating, searching, and editing plain-text (`.txt`) notes directly from the system panel. Notes are stored locally as standard UTF-8 `.txt` files—no databases, no proprietary formats, and no external dependencies.

## Features

* **Top-Bar Popover Access:** Adds an edit icon to the GNOME Shell status area that opens a compact note manager without leaving your current window.
* **Plain-Text Local Storage:** Saves all notes as standard `.txt` files in `~/.local/share/take-note/`, sorted by most recently modified.
* **Instant Search & Previews:** Filter notes in real time by filename, with a single-line content preview shown under each entry.
* **Debounced Auto-Save:** Automatically saves changes 500ms after you stop typing, and flushes any pending changes when navigating back, closing the popover, or disabling the extension.
* **Built-In Editor Shortcuts:** Full keyboard support inside the monospace multi-line editor:
  * `Ctrl+Z` — Undo (up to 100 steps per session)
  * `Ctrl+A` — Select all
  * `Ctrl+C` / `Ctrl+X` / `Ctrl+V` — Copy, cut, and paste via system clipboard
  * `Shift + Arrow / Home / End` — Keyboard text selection
* **Safe Filename Handling:** Automatically appends `.txt` if omitted and rejects invalid names or path traversal characters (`/`, `\`, `..`).

## Architecture

* **`extension.js`** — Registers the GNOME Shell panel indicator (`TakeNoteIndicator`), manages the list and editor views, handles keyboard shortcuts, undo history, cursor auto-scrolling, and debounced saving.
* **`fileManager.js`** — Encapsulates filesystem operations (`NoteFileManager`) via `Gio` and `GLib`, handling directory creation, filename sanitization, modification-time sorting, and UTF-8 read/write/delete operations.

## Requirements

* GNOME Shell 45 or newer (ESM extension format)

## Storage Location

All notes are stored as plain `.txt` files at:

```text
~/.local/share/take-note/
