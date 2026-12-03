DROP TABLE IF EXISTS ai_feedback;
DROP TABLE IF EXISTS ai_digests;
ALTER TABLE tenant_ai_settings DROP COLUMN IF EXISTS plan_tier, DROP COLUMN IF EXISTS digest_enabled, DROP COLUMN IF EXISTS alerts_enabled;
