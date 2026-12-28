-- One row per uploaded file, so every imported record can be traced to its file.
CREATE TABLE IF NOT EXISTS imports (
    import_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    file_name TEXT,
    format TEXT,
    record_type TEXT,
    rows_in INTEGER,
    rows_added INTEGER,
    rows_skipped INTEGER,
    created_at TEXT
);
