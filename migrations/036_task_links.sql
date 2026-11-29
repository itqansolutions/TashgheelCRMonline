-- MIGRATION 036: several linked records (customers, deals, units) per task.
-- Additive only. Existing tasks keep tasks.parent_type/parent_id, which stays the first link.
-- Safe to run more than once. Rollback: 036_rollback_task_links.sql
BEGIN;
CREATE TABLE IF NOT EXISTS task_links (
    task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    link_type VARCHAR(30) NOT NULL,
    link_id   VARCHAR(255) NOT NULL,
    tenant_id UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (task_id, link_type, link_id)
);
CREATE INDEX IF NOT EXISTS idx_task_links_record ON task_links (link_type, link_id);
COMMIT;
