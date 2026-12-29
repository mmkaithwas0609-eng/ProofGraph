-- Suspected false merges (ai/alerts.py). An alert is written once, when it first fires;
-- resolving it records what was decided, by whom and when.
CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    trigger_name TEXT,
    severity TEXT,
    title TEXT,
    reason TEXT,
    record_ids TEXT,
    probability REAL,
    created_at TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    action TEXT,
    resolved_by TEXT,
    resolved_at TEXT
);
