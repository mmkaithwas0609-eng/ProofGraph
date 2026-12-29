-- Every row belongs to one seller (tenant). Existing rows belong to 'default'.
ALTER TABLE records ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE truth ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE labels ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE receipts ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE accounts ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS idx_records_tenant ON records (tenant_id);
CREATE INDEX IF NOT EXISTS idx_accounts_tenant ON accounts (tenant_id);
