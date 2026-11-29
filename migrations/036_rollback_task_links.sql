-- Rollback for 036: removes only the extra links table. tasks.parent_type/parent_id are untouched.
-- Run manually, never automatically.
BEGIN;
DROP TABLE IF EXISTS task_links;
COMMIT;
