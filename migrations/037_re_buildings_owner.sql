-- Migration 037: owner of a building (additive, nullable, no FK; same type as re_units.vendor_id).
-- The app also ensures this idempotently at runtime (reHierarchyController).
ALTER TABLE re_buildings ADD COLUMN IF NOT EXISTS owner_id VARCHAR(255) NULL;
