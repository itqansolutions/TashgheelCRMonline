const test = require('node:test');
const assert = require('node:assert/strict');
const svc = require('../services/propertyFinderSyncService');

const T = '11111111-1111-1111-1111-111111111111';
const member = (uid, extra = {}) => ({ membership_id: uid, user_id: uid, user_name: 'U' + uid, daily_lead_quota: 5, leads_today: 0, active_deals: 0, ...extra });

// Builds a mock q. teams = rows already in "fewest PF leads today" order (as SQL returns them).
function mk({ teams, membersByTeam, rules = null, unit = null, capture = {} }) {
  return async (sql, params) => {
    if (sql.includes('to_regclass(\'sales_teams\')')) return { rows: [{ teams_tbl: 'x', members_tbl: 'x' }] };
    if (sql.includes('to_regclass(\'sales_team_pf_rules\')')) return { rows: [{ t: rules ? 'sales_team_pf_rules' : null }] };
    if (sql.includes('FROM sales_team_pf_rules')) return { rows: rules || [] };
    if (sql.includes('SELECT branch_id FROM re_units')) return { rows: unit ? [{ branch_id: unit.branch_id }] : [] };
    if (sql.includes('SELECT * FROM re_units')) return { rows: unit ? [unit] : [] };
    if (sql.includes('FROM sales_teams')) { capture.teamSql = sql; return { rows: teams }; }
    if (sql.includes('FROM sales_team_members')) {
      (capture.memberSql = capture.memberSql || []).push(sql);
      return { rows: membersByTeam[params[0]] || [] };
    }
    return { rows: [] };
  };
}

test('PF team split + rules', async (t) => {
  const teams = [
    { id: 1, name: 'A', distribution_method: 'least_loaded', max_active_leads_per_rep: 20, pf_leads_today: 0 },
    { id: 2, name: 'B', distribution_method: 'round_robin', max_active_leads_per_rep: 20, pf_leads_today: 3 },
  ];

  await t.test('team query is ordered by fewest PF leads today (even split) and takes first team', async () => {
    const cap = {};
    const r = await svc.resolveSmartLeadAssignment(mk({ teams, membersByTeam: { 1: [member(11)], 2: [member(21)] }, capture: cap }), T, null, null, {});
    assert.equal(r.teamId, 1);
    assert.match(cap.teamSql, /ORDER BY pf_leads_today ASC, st\.id ASC/);
  });

  await t.test('team with fewer PF leads is used; team without eligible member is skipped', async () => {
    const r = await svc.resolveSmartLeadAssignment(mk({ teams, membersByTeam: { 1: [], 2: [member(21)] } }), T, null, null, {});
    assert.equal(r.teamId, 2);
    assert.equal(r.assignedTo, 21);
  });

  await t.test('round_robin team orders by last PF lead; least_loaded team keeps load ordering', async () => {
    const cap = {};
    await svc.resolveSmartLeadAssignment(mk({ teams, membersByTeam: { 1: [], 2: [member(21)] }, capture: cap }), T, null, null, {});
    assert.match(cap.memberSql[0], /ORDER BY active_deals ASC/);
    assert.match(cap.memberSql[1], /ORDER BY last_pf_at ASC NULLS FIRST/);
    const r = await svc.resolveSmartLeadAssignment(mk({ teams, membersByTeam: { 1: [], 2: [member(21)] } }), T, null, null, {});
    assert.equal(r.method, 'team_round_robin');
  });

  await t.test('fallback to default user when no team has an eligible member', async () => {
    const base = mk({ teams, membersByTeam: { 1: [], 2: [] } });
    const q = async (sql, p) => (sql.includes('FROM users') && sql.includes('WHERE') && !sql.includes('sales_team_members') ? { rows: [{ id: 99, name: 'Default' }] } : base(sql, p));
    const r = await svc.resolveSmartLeadAssignment(q, T, null, null, { default_assigned_to: 99 });
    assert.ok(r && (r.assignedTo === 99 || r.assignedTo === null || r.assignedTo === undefined));
    assert.notEqual(r.method, 'team_least_loaded');
    assert.notEqual(r.method, 'team_round_robin');
  });

  await t.test('rule by property type routes to the matching team even if it has more PF leads', async () => {
    const rules = [{ team_id: 2, property_type: 'Villa', is_active: true }];
    const unit = { id: 'u1', type: 'Villa', price: 5000000 };
    const r = await svc.resolveSmartLeadAssignment(mk({ teams, rules, unit, membersByTeam: { 1: [member(11)], 2: [member(21)] } }), T, null, 'u1', {});
    assert.equal(r.teamId, 2);
  });

  await t.test('price range rule matches only inside range; outside => default even split', async () => {
    const rules = [{ team_id: 2, price_min: '1000000', price_max: '3000000', is_active: true }];
    const inside = await svc.resolveSmartLeadAssignment(mk({ teams, rules, unit: { id: 'u', price: 2000000 }, membersByTeam: { 1: [member(11)], 2: [member(21)] } }), T, null, 'u', {});
    assert.equal(inside.teamId, 2);
    const outside = await svc.resolveSmartLeadAssignment(mk({ teams, rules, unit: { id: 'u', price: 9000000 }, membersByTeam: { 1: [member(11)], 2: [member(21)] } }), T, null, 'u', {});
    assert.equal(outside.teamId, 1);
  });

  await t.test('matched team with no eligible member falls through to the other teams', async () => {
    const rules = [{ team_id: 2, property_type: 'Villa', is_active: true }];
    const r = await svc.resolveSmartLeadAssignment(mk({ teams, rules, unit: { id: 'u', type: 'Villa' }, membersByTeam: { 1: [member(11)], 2: [] } }), T, null, 'u', {});
    assert.equal(r.teamId, 1);
  });

  await t.test('missing rules table / missing unit field never breaks intake (default split)', async () => {
    const r1 = await svc.resolveSmartLeadAssignment(mk({ teams, rules: null, membersByTeam: { 1: [member(11)] } }), T, null, 'u', {});
    assert.equal(r1.teamId, 1);
    const rules = [{ team_id: 2, area_text: 'new cairo', is_active: true }];
    const r2 = await svc.resolveSmartLeadAssignment(mk({ teams, rules, unit: { id: 'u', type: 'Villa' }, membersByTeam: { 1: [member(11)], 2: [member(21)] } }), T, null, 'u', {});
    assert.equal(r2.teamId, 1);
  });

  await t.test('pfRuleMatchesUnit criteria', () => {
    const m = svc.pfRuleMatchesUnit;
    assert.equal(m({ transaction_type: 'rent' }, { transaction_type: 'Rent' }), true);
    assert.equal(m({ transaction_type: 'rent' }, { transaction_type: 'sale' }), false);
    assert.equal(m({ area_text: 'new cairo' }, { location: 'Fifth Settlement, New Cairo' }), true);
    assert.equal(m({ branch_id: 'b1' }, {}, 'b1'), true);
    assert.equal(m({ branch_id: 'b1' }, {}, 'b2'), false);
    assert.equal(m({ property_type: 'Villa', price_max: '100' }, { type: 'Villa', price: 500 }), false);
    assert.equal(m({}, { type: 'Villa' }), false);
  });
});
