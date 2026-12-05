import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {NoteFileManager} from './fileManager.js';

const AUTO_SAVE_DELAY_MS = 500;
const MAX_UNDO_STEPS = 100;

const TakeNoteIndicator = GObject.registerClass(
class TakeNoteIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'Take-note');

        this._fileManager = new NoteFileManager();
        this._activeFilename = null;
        this._searchQuery = '';
        this._autoSaveTimeoutId = null;
        this._isLoadingNote = false;
        this._isApplyingUndo = false;
        this._hasUnsavedChanges = false;
        this._undoStack = [];
        this._lastRecordedText = '';

        const topBarBox = new St.BoxLayout({
            style_class: 'panel-status-menu-box'
        });

        const topBarIcon = new St.Icon({
            icon_name: 'document-edit-symbolic',
            style_class: 'system-status-icon'
        });

        topBarBox.add_child(topBarIcon);
        this.add_child(topBarBox);

        this._buildPopoverLayout();
        this._showListView();

        this.menu.connect('open-state-changed', (_menu, isOpen) => {
            if (isOpen) {
                this._showListView();
            } else {
                this._flushAutoSave();
            }
        });
    }

    _buildPopoverLayout() {
        const containerItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false
        });

        this._rootBox = new St.BoxLayout({
            vertical: true,
            style_class: 'take-note-container'
        });

        containerItem.add_child(this._rootBox);
        this.menu.addMenuItem(containerItem);

        this._buildListViewWidgets();
        this._buildEditorViewWidgets();
    }

    _buildListViewWidgets() {
        this._listViewBox = new St.BoxLayout({
            vertical: true,
            style_class: 'take-note-view'
        });

        const headerBox = new St.BoxLayout({
            style_class: 'take-note-header'
        });

        const titleLabel = new St.Label({
            text: 'Take-note',
            style_class: 'take-note-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER
        });

        const newNoteButton = new St.Button({
            label: '+ New Note',
            style_class: 'take-note-primary-btn'
        });
        newNoteButton.connect('clicked', () => {
            this._toggleNewFileRow();
        });

        headerBox.add_child(titleLabel);
        headerBox.add_child(newNoteButton);
        this._listViewBox.add_child(headerBox);

        this._newFileBox = new St.BoxLayout({
            style_class: 'take-note-new-row',
            visible: false
        });

        this._newFileEntry = new St.Entry({
            hint_text: 'filename.txt',
            style_class: 'take-note-entry',
            x_expand: true,
            can_focus: true
        });

        this._newFileEntry.clutter_text.connect('activate', () => {
            this._handleCreateFile();
        });

        const createConfirmButton = new St.Button({
            label: 'Create',
            style_class: 'take-note-primary-btn'
        });
        createConfirmButton.connect('clicked', () => {
            this._handleCreateFile();
        });

        this._newFileBox.add_child(this._newFileEntry);
        this._newFileBox.add_child(createConfirmButton);
        this._listViewBox.add_child(this._newFileBox);

        this._searchEntry = new St.Entry({
            hint_text: 'Filter .txt notes...',
            style_class: 'take-note-search-entry',
            can_focus: true
        });

        this._searchEntry.clutter_text.connect('text-changed', () => {
            this._searchQuery = this._searchEntry.get_text().toLowerCase();
            this._refreshNotesList();
        });

        this._listViewBox.add_child(this._searchEntry);

        this._notesScrollView = new St.ScrollView({
            style_class: 'take-note-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            enable_mouse_scrolling: true
        });

        this._notesListContainer = new St.BoxLayout({
            vertical: true,
            style_class: 'take-note-list'
        });

        this._notesScrollView.add_child(this._notesListContainer);
        this._listViewBox.add_child(this._notesScrollView);

        const footerLabel = new St.Label({
            text: '~/.local/share/take-note/',
            style_class: 'take-note-footer'
        });
        this._listViewBox.add_child(footerLabel);

        this._rootBox.add_child(this._listViewBox);
    }

    _buildEditorViewWidgets() {
        this._editorViewBox = new St.BoxLayout({
            vertical: true,
            style_class: 'take-note-view',
            visible: false
        });

        const editorHeader = new St.BoxLayout({
            style_class: 'take-note-header'
        });

        const backButton = new St.Button({
            label: '← Back',
            style_class: 'take-note-secondary-btn'
        });
        backButton.connect('clicked', () => {
            this._flushAutoSave();
            this._showListView();
        });

        this._editorFilenameLabel = new St.Label({
            text: '',
            style_class: 'take-note-editor-title',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER
        });

        const deleteButton = new St.Button({
            label: 'Delete',
            style_class: 'take-note-danger-btn'
        });
        deleteButton.connect('clicked', () => {
            this._handleDeleteActiveNote();
        });

        editorHeader.add_child(backButton);
        editorHeader.add_child(this._editorFilenameLabel);
        editorHeader.add_child(deleteButton);
        this._editorViewBox.add_child(editorHeader);

        this._editorScrollView = new St.ScrollView({
            style_class: 'take-note-editor-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: false,
            enable_mouse_scrolling: true,
            reactive: true
        });

        this._editorContentBox = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_expand: true,
            reactive: true
        });

        const textColor = new Clutter.Color({
            red: 255,
            green: 255,
            blue: 255,
            alpha: 255
        });

        const selectionBgColor = new Clutter.Color({
            red: 53,
            green: 132,
            blue: 228,
            alpha: 200
        });

        this._editorText = new Clutter.Text({
            editable: true,
            selectable: true,
            reactive: true,
            single_line_mode: false,
            activatable: false,
            line_wrap: true,
            line_wrap_mode: Pango.WrapMode.WORD_CHAR,
            ellipsize: Pango.EllipsizeMode.NONE,
            font_name: 'Monospace 10',
            color: textColor,
            cursor_color: textColor,
            selected_text_color: textColor,
            selection_color: selectionBgColor,
            x_expand: true,
            y_expand: false,
            y_align: Clutter.ActorAlign.START
        });

        this._editorText.connect('cursor-changed', () => {
            this._scrollCursorIntoView();
        });

        this._editorText.connect('text-changed', () => {
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._scrollCursorIntoView();
                return GLib.SOURCE_REMOVE;
            });

            if (this._isLoadingNote) {
                return;
            }
            if (this._activeFilename === null) {
                return;
            }

            if (!this._isApplyingUndo) {
                this._recordUndoSnapshot(this._lastRecordedText);
                this._lastRecordedText = this._editorText.get_text();
            }

            this._scheduleAutoSave();
        });

        this._editorText.connect('key-press-event', (_actor, event) => {
            return this._handleEditorShortcutKeyPress(event);
        });

        this._editorContentBox.connect('key-press-event', (_actor, event) => {
            const symbol = event.get_key_symbol();
            const isNavigationKey = this._isEditorNavigationKey(symbol);
            if (isNavigationKey) {
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this._editorContentBox.add_child(this._editorText);
        this._editorScrollView.add_child(this._editorContentBox);
        this._editorViewBox.add_child(this._editorScrollView);

        this._editorScrollView.connect('button-press-event', () => {
            this._editorText.grab_key_focus();
            return Clutter.EVENT_PROPAGATE;
        });

        const editorFooter = new St.BoxLayout({
            style_class: 'take-note-editor-footer'
        });

        this._statusLabel = new St.Label({
            text: 'Auto-save enabled',
            style_class: 'take-note-footer',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER
        });

        editorFooter.add_child(this._statusLabel);
        this._editorViewBox.add_child(editorFooter);

        this._rootBox.add_child(this._editorViewBox);
    }

    _handleEditorShortcutKeyPress(event) {
        const symbol = event.get_key_symbol();
        const state = event.get_state();
        const hasCtrl = (state & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const hasShift = (state & Clutter.ModifierType.SHIFT_MASK) !== 0;

        if (hasCtrl) {
            if (symbol === Clutter.KEY_a) {
                this._selectAllText();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_A) {
                this._selectAllText();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_c) {
                this._copySelectionToClipboard();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_C) {
                this._copySelectionToClipboard();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_x) {
                this._cutSelectionToClipboard();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_X) {
                this._cutSelectionToClipboard();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_v) {
                this._pasteFromClipboard();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_V) {
                this._pasteFromClipboard();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_z) {
                this._undoLastChange();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_Z) {
                this._undoLastChange();
                return Clutter.EVENT_STOP;
            }
        }

        if (hasShift) {
            const isSelectionKey = this._isSelectionDirectionKey(symbol);
            if (isSelectionKey) {
                this._moveCursorWithSelection(symbol);
                return Clutter.EVENT_STOP;
            }
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _isSelectionDirectionKey(symbol) {
        if (symbol === Clutter.KEY_Left) {
            return true;
        }
        if (symbol === Clutter.KEY_Right) {
            return true;
        }
        if (symbol === Clutter.KEY_Up) {
            return true;
        }
        if (symbol === Clutter.KEY_Down) {
            return true;
        }
        if (symbol === Clutter.KEY_Home) {
            return true;
        }
        if (symbol === Clutter.KEY_End) {
            return true;
        }
        return false;
    }

    _normalizeCursorIndex(rawIndex, totalLength) {
        if (rawIndex === null) {
            return totalLength;
        }
        if (rawIndex === undefined) {
            return totalLength;
        }
        if (rawIndex < 0) {
            return totalLength;
        }
        if (rawIndex > totalLength) {
            return totalLength;
        }
        return rawIndex;
    }

    _moveCursorWithSelection(symbol) {
        const currentText = this._editorText.get_text();
        const totalChars = currentText.length;

        const rawCursorPos = this._editorText.get_cursor_position();
        const currentPos = this._normalizeCursorIndex(rawCursorPos, totalChars);

        const rawAnchorPos = this._editorText.get_selection_bound();
        const anchorPos = this._normalizeCursorIndex(rawAnchorPos, totalChars);

        let nextPos = currentPos;

        if (symbol === Clutter.KEY_Left) {
            if (currentPos > 0) {
                nextPos = currentPos - 1;
            }
        } else if (symbol === Clutter.KEY_Right) {
            if (currentPos < totalChars) {
                nextPos = currentPos + 1;
            }
        } else if (symbol === Clutter.KEY_Home) {
            const lineStart = currentText.lastIndexOf('\n', currentPos - 1);
            if (lineStart === -1) {
                nextPos = 0;
            } else {
                nextPos = lineStart + 1;
            }
        } else if (symbol === Clutter.KEY_End) {
            const lineEnd = currentText.indexOf('\n', currentPos);
            if (lineEnd === -1) {
                nextPos = totalChars;
            } else {
                nextPos = lineEnd;
            }
        } else if (symbol === Clutter.KEY_Up) {
            const prevLineBreak = currentText.lastIndexOf('\n', currentPos - 1);
            if (prevLineBreak !== -1) {
                const currentLineStart = prevLineBreak + 1;
                const columnOffset = currentPos - currentLineStart;
                const prevLineStart = currentText.lastIndexOf('\n', prevLineBreak - 1) + 1;
                const prevLineLength = prevLineBreak - prevLineStart;
                const targetOffset = Math.min(columnOffset, prevLineLength);
                nextPos = prevLineStart + targetOffset;
            } else {
                nextPos = 0;
            }
        } else if (symbol === Clutter.KEY_Down) {
            const nextLineBreak = currentText.indexOf('\n', currentPos);
            if (nextLineBreak !== -1) {
                const prevLineBreak = currentText.lastIndexOf('\n', currentPos - 1);
                const currentLineStart = prevLineBreak + 1;
                const columnOffset = currentPos - currentLineStart;
                const nextLineStart = nextLineBreak + 1;
                const followingBreak = currentText.indexOf('\n', nextLineStart);
                let nextLineEnd = totalChars;
                if (followingBreak !== -1) {
                    nextLineEnd = followingBreak;
                }
                const nextLineLength = nextLineEnd - nextLineStart;
                const targetOffset = Math.min(columnOffset, nextLineLength);
                nextPos = nextLineStart + targetOffset;
            } else {
                nextPos = totalChars;
            }
        }

        this._editorText.set_cursor_position(nextPos);
        this._editorText.set_selection_bound(anchorPos);
        this._scrollCursorIntoView();
    }

    _selectAllText() {
        const fullText = this._editorText.get_text();
        const textLength = fullText.length;
        this._editorText.set_cursor_position(textLength);
        this._editorText.set_selection_bound(0);
    }

    _recordUndoSnapshot(previousText) {
        if (typeof previousText !== 'string') {
            return;
        }

        if (this._undoStack.length > 0) {
            const topItem = this._undoStack[this._undoStack.length - 1];
            if (topItem === previousText) {
                return;
            }
        }

        this._undoStack.push(previousText);
        if (this._undoStack.length > MAX_UNDO_STEPS) {
            this._undoStack.shift();
        }
    }

    _undoLastChange() {
        if (!this._editorViewBox.visible) {
            return;
        }
        if (this._activeFilename === null) {
            return;
        }
        if (this._undoStack.length === 0) {
            return;
        }

        const restoredText = this._undoStack.pop();
        this._isApplyingUndo = true;
        this._editorText.set_text(restoredText);
        this._editorText.set_cursor_position(restoredText.length);
        this._lastRecordedText = restoredText;
        this._isApplyingUndo = false;

        this._statusLabel.set_text('Undid change');
        this._scheduleAutoSave();
    }

    _copySelectionToClipboard() {
        if (!this._editorViewBox.visible) {
            return;
        }

        const selectedText = this._editorText.get_selection();
        if (selectedText === null) {
            return;
        }
        if (selectedText === undefined) {
            return;
        }
        if (selectedText.length === 0) {
            return;
        }

        const clipboard = St.Clipboard.get_default();
        clipboard.set_text(St.ClipboardType.CLIPBOARD, selectedText);
        this._statusLabel.set_text('Copied');
    }

    _cutSelectionToClipboard() {
        if (!this._editorViewBox.visible) {
            return;
        }
        if (this._activeFilename === null) {
            return;
        }

        const selectedText = this._editorText.get_selection();
        if (selectedText === null) {
            return;
        }
        if (selectedText === undefined) {
            return;
        }
        if (selectedText.length === 0) {
            return;
        }

        const clipboard = St.Clipboard.get_default();
        clipboard.set_text(St.ClipboardType.CLIPBOARD, selectedText);

        this._recordUndoSnapshot(this._editorText.get_text());
        this._editorText.delete_selection();
        this._lastRecordedText = this._editorText.get_text();
        this._statusLabel.set_text('Cut');
        this._scheduleAutoSave();
    }

    _pasteFromClipboard() {
        if (!this._editorViewBox.visible) {
            return;
        }
        if (this._activeFilename === null) {
            return;
        }

        const clipboard = St.Clipboard.get_default();
        clipboard.get_text(St.ClipboardType.CLIPBOARD, (_clipboard, text) => {
            if (text === null) {
                return;
            }
            if (text === undefined) {
                return;
            }
            if (text.length === 0) {
                return;
            }

            this._recordUndoSnapshot(this._editorText.get_text());
            this._editorText.delete_selection();
            const cursorPos = this._editorText.get_cursor_position();
            this._editorText.insert_text(text, cursorPos);
            this._lastRecordedText = this._editorText.get_text();

            if (!this._isLoadingNote) {
                if (this._activeFilename !== null) {
                    this._scheduleAutoSave();
                }
            }

            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._scrollCursorIntoView();
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    _cancelAutoSaveTimer() {
        if (this._autoSaveTimeoutId !== null) {
            GLib.source_remove(this._autoSaveTimeoutId);
            this._autoSaveTimeoutId = null;
        }
    }

    _scheduleAutoSave() {
        this._hasUnsavedChanges = true;
        this._statusLabel.set_text('Saving...');
        this._cancelAutoSaveTimer();

        this._autoSaveTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            AUTO_SAVE_DELAY_MS,
            () => {
                this._autoSaveTimeoutId = null;
                this._saveActiveNote();
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _flushAutoSave() {
        this._cancelAutoSaveTimer();
        if (this._hasUnsavedChanges) {
            this._saveActiveNote();
        }
    }

    _saveActiveNote() {
        if (this._activeFilename === null) {
            return;
        }

        const updatedText = this._editorText.get_text();
        const saved = this._fileManager.saveNote(this._activeFilename, updatedText);
        if (saved) {
            this._hasUnsavedChanges = false;
            this._statusLabel.set_text('Saved');
        } else {
            this._statusLabel.set_text('Error saving file');
        }
    }

    _isEditorNavigationKey(symbol) {
        if (symbol === Clutter.KEY_Up) {
            return true;
        }
        if (symbol === Clutter.KEY_Down) {
            return true;
        }
        if (symbol === Clutter.KEY_Left) {
            return true;
        }
        if (symbol === Clutter.KEY_Right) {
            return true;
        }
        if (symbol === Clutter.KEY_Return) {
            return true;
        }
        if (symbol === Clutter.KEY_KP_Enter) {
            return true;
        }
        if (symbol === Clutter.KEY_Home) {
            return true;
        }
        if (symbol === Clutter.KEY_End) {
            return true;
        }
        if (symbol === Clutter.KEY_Page_Up) {
            return true;
        }
        if (symbol === Clutter.KEY_Page_Down) {
            return true;
        }
        return false;
    }

    _scrollCursorIntoView() {
        if (!this._editorViewBox.visible) {
            return;
        }

        const vadj = this._editorScrollView.vadjustment;
        if (vadj === null) {
            return;
        }
        if (vadj === undefined) {
            return;
        }

        const cursorPosition = this._editorText.get_cursor_position();
        const [found, _cursorX, cursorY, lineHeight] = this._editorText.position_to_coords(cursorPosition);
        if (!found) {
            return;
        }

        const padding = 8;
        const cursorTop = cursorY;
        const cursorBottom = cursorY + lineHeight + padding;
        const visibleBottom = vadj.value + vadj.page_size;

        if (cursorBottom > visibleBottom) {
            vadj.value = cursorBottom - vadj.page_size;
        } else if (cursorTop < vadj.value) {
            const nextValue = cursorTop - padding;
            if (nextValue < 0) {
                vadj.value = 0;
            } else {
                vadj.value = nextValue;
            }
        }
    }

    _toggleNewFileRow() {
        const nextVisibility = !this._newFileBox.visible;
        this._newFileBox.visible = nextVisibility;
        if (nextVisibility) {
            this._newFileEntry.set_text('');
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                if (this._newFileBox.visible) {
                    this._newFileEntry.grab_key_focus();
                }
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _handleCreateFile() {
        const rawName = this._newFileEntry.get_text();
        const validFilename = this._fileManager.sanitizeFilename(rawName);
        if (validFilename === null) {
            return;
        }

        const existingContent = this._fileManager.readNote(validFilename);
        if (existingContent === '') {
            this._fileManager.saveNote(validFilename, '');
        }

        this._newFileBox.visible = false;
        this._openEditorForNote(validFilename);
    }

    _refreshNotesList() {
        this._notesListContainer.destroy_all_children();

        const allNotes = this._fileManager.listNotes();
        let renderedCount = 0;

        for (let index = 0; index < allNotes.length; index++) {
            const noteItem = allNotes[index];
            const matchesQuery = noteItem.name.toLowerCase().includes(this._searchQuery);

            if (matchesQuery) {
                const rowButton = this._createNoteRowWidget(noteItem.name);
                this._notesListContainer.add_child(rowButton);
                renderedCount += 1;
            }
        }

        if (renderedCount === 0) {
            const emptyLabel = new St.Label({
                text: 'No matching .txt files found.',
                style_class: 'take-note-empty'
            });
            this._notesListContainer.add_child(emptyLabel);
        }
    }

    _createNoteRowWidget(filename) {
        const rawContent = this._fileManager.readNote(filename);
        const firstLine = rawContent.split('\n')[0].trim();
        let previewText = 'Empty file';
        if (firstLine.length > 0) {
            previewText = firstLine;
        }

        const rowButton = new St.Button({
            style_class: 'take-note-row-btn',
            x_expand: true
        });

        const rowBox = new St.BoxLayout({
            vertical: true,
            x_expand: true
        });

        const nameLabel = new St.Label({
            text: filename,
            style_class: 'take-note-row-title'
        });

        const previewLabel = new St.Label({
            text: previewText,
            style_class: 'take-note-row-preview'
        });

        rowBox.add_child(nameLabel);
        rowBox.add_child(previewLabel);
        rowButton.set_child(rowBox);

        rowButton.connect('clicked', () => {
            this._openEditorForNote(filename);
        });

        return rowButton;
    }

    _showListView() {
        this._activeFilename = null;
        this._hasUnsavedChanges = false;
        this._undoStack = [];
        this._lastRecordedText = '';
        this._newFileBox.visible = false;
        this._editorViewBox.visible = false;
        this._listViewBox.visible = true;
        this._refreshNotesList();
    }

    _openEditorForNote(filename) {
        this._cancelAutoSaveTimer();
        this._activeFilename = filename;
        this._hasUnsavedChanges = false;
        this._undoStack = [];
        const content = this._fileManager.readNote(filename);

        this._isLoadingNote = true;
        this._editorFilenameLabel.set_text(filename);
        this._editorText.set_text(content);
        this._lastRecordedText = content;
        this._isLoadingNote = false;
        this._statusLabel.set_text('Saved');

        this._listViewBox.visible = false;
        this._editorViewBox.visible = true;
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            if (this._editorViewBox.visible) {
                const vadj = this._editorScrollView.vadjustment;
                if (vadj !== null) {
                    if (vadj !== undefined) {
                        vadj.value = 0;
                    }
                }
                this._editorText.grab_key_focus();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _handleDeleteActiveNote() {
        if (this._activeFilename === null) {
            return;
        }

        this._cancelAutoSaveTimer();
        this._hasUnsavedChanges = false;
        this._undoStack = [];
        this._lastRecordedText = '';
        this._fileManager.deleteNote(this._activeFilename);
        this._showListView();
    }

    destroy() {
        this._flushAutoSave();
        super.destroy();
    }
});

export default class TakeNoteExtension extends Extension {
    enable() {
        this._indicator = new TakeNoteIndicator();
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        if (this._indicator !== null) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}