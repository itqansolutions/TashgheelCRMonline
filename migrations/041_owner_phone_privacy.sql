-- Migration 041: owner phone privacy + generic sensitive requests log. Applied manually (additive only).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS owner_phone_privacy BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS sensitive_requests (
    id            BIGSERIAL PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    request_type  VARCHAR(40) NOT NULL,           -- 'owner_number' now; later: attendance, price_change, deal_close, ...
    requester_id  INTEGER NOT NULL,
    target_type   VARCHAR(40),                    -- 'customer' for owner_number
    target_id     VARCHAR(64),
    target_label  TEXT,
    request_note  TEXT,
    payload       JSONB,
    status        VARCHAR(20) NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
    decided_by    INTEGER,
    decided_at    TIMESTAMPTZ,
    decision_note TEXT,
    revealed_at   TIMESTAMPTZ,                    -- owner_number: one-time reveal consumed
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sensitive_requests_tenant ON sensitive_requests (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sensitive_requests_requester ON sensitive_requests (tenant_id, requester_id, target_type, target_id);
