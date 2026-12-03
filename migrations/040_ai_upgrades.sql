-- Migration 040: AI upgrades (plan tiers, digest, feedback). Applied manually.
ALTER TABLE tenant_ai_settings
    ADD COLUMN IF NOT EXISTS plan_tier VARCHAR(20) NOT NULL DEFAULT 'starter',
    ADD COLUMN IF NOT EXISTS digest_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS alerts_enabled BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS ai_digests (
    id           BIGSERIAL PRIMARY KEY,
    tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    period       VARCHAR(10) NOT NULL CHECK (period IN ('daily', 'weekly')),
    period_start DATE NOT NULL,
    content      JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, period, period_start)
);

CREATE TABLE IF NOT EXISTS ai_feedback (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id     INTEGER,
    audit_id    BIGINT REFERENCES ai_audit_log(id) ON DELETE SET NULL,
    question    TEXT NOT NULL,
    generated_sql TEXT,
    rating      VARCHAR(4) NOT NULL CHECK (rating IN ('up', 'down')),
    correction  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_feedback_tenant ON ai_feedback (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_digests_tenant ON ai_digests (tenant_id, period, period_start DESC);
