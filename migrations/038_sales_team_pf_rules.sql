-- Migration 038: optional Property Finder routing rules per sales team.
-- A rule row = AND of its non-null criteria; a team matches a lead if ANY of its rules matches the advertised unit.
-- No rules / no match => default even split across all active in-scope teams.
BEGIN;
CREATE TABLE IF NOT EXISTS sales_team_pf_rules (
    id SERIAL PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES sales_teams(id) ON DELETE CASCADE,
    property_type VARCHAR(100) NULL,
    transaction_type VARCHAR(50) NULL,
    price_min NUMERIC(15,2) NULL,
    price_max NUMERIC(15,2) NULL,
    area_text VARCHAR(255) NULL,
    branch_id VARCHAR(64) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sales_team_pf_rules_lookup ON sales_team_pf_rules(tenant_id, team_id, is_active);
COMMIT;
