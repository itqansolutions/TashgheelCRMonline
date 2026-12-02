-- Migration 039: AI Assistant module (per-tenant settings + audit log)
-- Per-tenant AI API key managed from the HUD, encrypted at rest (utils/encryption.js).

CREATE TABLE IF NOT EXISTS tenant_ai_settings (
    tenant_id          UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    provider           VARCHAR(20) NOT NULL DEFAULT 'anthropic'
                       CHECK (provider IN ('anthropic', 'openai', 'gemini')),
    model              VARCHAR(100) NOT NULL DEFAULT '',
    api_key_encrypted  TEXT,
    daily_limit        INTEGER NOT NULL DEFAULT 50 CHECK (daily_limit BETWEEN 1 AND 1000),
    enabled            BOOLEAN NOT NULL DEFAULT false,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_audit_log (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id         INTEGER,
    question        TEXT NOT NULL,
    generated_sql   TEXT,
    status          VARCHAR(20) NOT NULL DEFAULT 'ok'
                    CHECK (status IN ('ok', 'rejected', 'no_sql', 'llm_error', 'db_error', 'cap_exceeded')),
    row_count       INTEGER,
    error           TEXT,
    duration_ms     INTEGER,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_audit_tenant_day ON ai_audit_log (tenant_id, created_at DESC);
