// AI plan tiers sold per tenant. The HUD picks a tier; the tier prefills the
// daily question cap and feature flags (which the HUD can still adjust: "custom").
const TIERS = {
    starter: { daily_limit: 30, digest: false, alerts: false },
    pro: { daily_limit: 150, digest: true, alerts: true },
    business: { daily_limit: 500, digest: true, alerts: true },
    custom: null,
};
module.exports = { TIERS, TIER_NAMES: Object.keys(TIERS) };
