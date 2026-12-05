import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export class NoteFileManager {
    constructor() {
        const userDataDir = GLib.get_user_data_dir();
        this._notesDirPath = GLib.build_filenamev([userDataDir, 'take-note']);
        this._notesDir = Gio.File.new_for_path(this._notesDirPath);
        this.ensureDirectoryExists();
    }

    ensureDirectoryExists() {
        if (!this._notesDir.query_exists(null)) {
            this._notesDir.make_directory_with_parents(null);
        }
    }

    sanitizeFilename(rawInput) {
        if (typeof rawInput !== 'string') {
            return null;
        }

        const trimmed = rawInput.trim();
        if (trimmed.length === 0) {
            return null;
        }

        if (trimmed.includes('/')) {
            return null;
        }

        if (trimmed.includes('\\')) {
            return null;
        }

        if (trimmed.includes('..')) {
            return null;
        }

        let cleanName = trimmed;
        if (!cleanName.endsWith('.txt')) {
            cleanName = `${cleanName}.txt`;
        }

        if (cleanName === '.txt') {
            return null;
        }

        return cleanName;
    }

    _resolveNoteFile(filename) {
        const safeName = this.sanitizeFilename(filename);
        if (safeName === null) {
            return null;
        }

        const fullPath = GLib.build_filenamev([this._notesDirPath, safeName]);
        return Gio.File.new_for_path(fullPath);
    }

    listNotes() {
        this.ensureDirectoryExists();
        const notesList = [];

        const enumerator = this._notesDir.enumerate_children(
            'standard::name,standard::type,time::modified',
            Gio.FileQueryInfoFlags.NONE,
            null
        );

        let fileInfo = enumerator.next_file(null);
        while (fileInfo !== null) {
            const fileName = fileInfo.get_name();
            const fileType = fileInfo.get_file_type();

            if (fileType === Gio.FileType.REGULAR) {
                if (fileName.endsWith('.txt')) {
                    const modifiedTime = fileInfo.get_attribute_uint64('time::modified');
                    notesList.push({
                        name: fileName,
                        modifiedTimestamp: modifiedTime
                    });
                }
            }

            fileInfo = enumerator.next_file(null);
        }

        enumerator.close(null);

        notesList.sort((firstNote, secondNote) => {
            if (secondNote.modifiedTimestamp > firstNote.modifiedTimestamp) {
                return 1;
            }
            if (secondNote.modifiedTimestamp < firstNote.modifiedTimestamp) {
                return -1;
            }
            return 0;
        });

        return notesList;
    }

    readNote(filename) {
        const targetFile = this._resolveNoteFile(filename);
        if (targetFile === null) {
            return '';
        }

        if (!targetFile.query_exists(null)) {
            return '';
        }

        const [success, rawBytes] = targetFile.load_contents(null);
        if (!success) {
            return '';
        }

        const decoder = new TextDecoder('utf-8');
        return decoder.decode(rawBytes);
    }

    saveNote(filename, content) {
        this.ensureDirectoryExists();
        const targetFile = this._resolveNoteFile(filename);
        if (targetFile === null) {
            return false;
        }

        const encoder = new TextEncoder();
        const encodedBytes = encoder.encode(content);

        const [success] = targetFile.replace_contents(
            encodedBytes,
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null
        );

        return success;
    }

    deleteNote(filename) {
        const targetFile = this._resolveNoteFile(filename);
        if (targetFile === null) {
            return false;
        }

        if (!targetFile.query_exists(null)) {
            return false;
        }

        return targetFile.delete(null);
    }
}