-- Nexus Notes SQLite Schema (v2): Performance metadata & Version History

ALTER TABLE notes ADD COLUMN excerpt TEXT NOT NULL DEFAULT '';
ALTER TABLE notes ADD COLUMN tasks_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE notes ADD COLUMN file_mtime_ns INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS note_versions (
    id TEXT PRIMARY KEY NOT NULL,
    note_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    content TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT 'auto-save',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_note_versions_path_time ON note_versions(note_path, created_at DESC);
