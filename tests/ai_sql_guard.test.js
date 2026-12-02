const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAndScope } = require('../services/ai/sqlGuard');

const TENANT = '42ee3a33-f056-4e83-b8c2-78a9fb01b411';
const allowed = new Set(['customers', 'deals', 'tasks', 'users']);

test('allows a simple SELECT and injects the tenant filter', () => {
    const r = validateAndScope('SELECT count(*) FROM deals', allowed, TENANT);
    assert.equal(r.ok, true);
    assert.match(r.sql, new RegExp(`FROM \\(SELECT \\* FROM deals WHERE tenant_id::text = '${TENANT}'\\) AS deals`));
    assert.match(r.sql, /LIMIT 500$/);
});

test('joins get scoped on both sides and aliases survive', () => {
    const r = validateAndScope('SELECT d.title, u.name FROM deals d JOIN users u ON u.id = d.assigned_to WHERE d.value > 100', allowed, TENANT);
    assert.equal(r.ok, true);
    assert.match(r.sql, /\) AS d JOIN \(SELECT \* FROM users WHERE tenant_id::text = '[0-9a-f-]+'\) AS u ON/);
    // WHERE keyword must survive the rewrite
    assert.match(r.sql, /WHERE d\.value > 100/);
});

test('rejects writes and DDL', () => {
    for (const sql of [
        'DELETE FROM deals',
        'UPDATE deals SET value = 0',
        'DROP TABLE deals',
        'INSERT INTO deals (id) VALUES (1)',
        'SELECT * INTO x FROM deals',
        'TRUNCATE deals',
    ]) {
        assert.equal(validateAndScope(sql, allowed, TENANT).ok, false, sql);
    }
});

test('rejects multiple statements', () => {
    assert.equal(validateAndScope('SELECT 1; SELECT 2', allowed, TENANT).ok, false);
    // single trailing semicolon is fine
    assert.equal(validateAndScope('SELECT count(*) FROM deals;', allowed, TENANT).ok, true);
});

test('rejects non-whitelisted tables anywhere including subqueries', () => {
    assert.equal(validateAndScope('SELECT * FROM settings', allowed, TENANT).ok, false);
    assert.equal(validateAndScope('SELECT * FROM deals WHERE id IN (SELECT deal_id FROM whatsapp_messages)', allowed, TENANT).ok, false);
    assert.equal(validateAndScope('SELECT * FROM pg_stat_activity', allowed, TENANT).ok, false);
});

test('rejects sensitive columns and dangerous functions', () => {
    assert.equal(validateAndScope('SELECT password FROM users', allowed, TENANT).ok, false);
    assert.equal(validateAndScope('SELECT api_key FROM users', allowed, TENANT).ok, false);
    assert.equal(validateAndScope('SELECT pg_sleep(10)', allowed, TENANT).ok, false);
    assert.equal(validateAndScope("SELECT set_config('x','y',false)", allowed, TENANT).ok, false);
});

test('rejects locking clauses', () => {
    assert.equal(validateAndScope('SELECT * FROM deals FOR UPDATE', allowed, TENANT).ok, false);
});

test('allows WITH ... SELECT: base tables get scoped, CTE names pass through', () => {
    const r = validateAndScope('WITH open_deals AS (SELECT * FROM deals WHERE value > 0) SELECT count(*) FROM open_deals', allowed, TENANT);
    assert.equal(r.ok, true);
    assert.match(r.sql, /FROM \(SELECT \* FROM deals WHERE tenant_id::text = '[0-9a-f-]+'\) AS deals/);
    assert.match(r.sql, /SELECT count\(\*\) FROM open_deals/);
});

test('multi-CTE queries work', () => {
    const r = validateAndScope('WITH a AS (SELECT count(*) AS c FROM deals), b AS (SELECT count(*) AS c FROM tasks) SELECT a.c, b.c FROM a CROSS JOIN b', allowed, TENANT);
    assert.equal(r.ok, true);
});

test('comma joins are rejected even between whitelisted tables', () => {
    assert.equal(validateAndScope('SELECT * FROM deals, users', allowed, TENANT).ok, false);
    assert.equal(validateAndScope('SELECT * FROM (SELECT 1) x, deals', allowed, TENANT).ok, false);
});

test('subquery base tables are scoped with correct absolute positions', () => {
    const r = validateAndScope('SELECT t.cnt FROM (SELECT count(*) AS cnt FROM tasks) t', allowed, TENANT);
    assert.equal(r.ok, true);
    assert.match(r.sql, /FROM \(SELECT \* FROM tasks WHERE tenant_id::text = '[0-9a-f-]+'\) AS tasks/);
    assert.match(r.sql, /SELECT t\.cnt FROM \(/);
});

test('commas in the SELECT list and in function args are fine', () => {
    const r = validateAndScope("SELECT title, value, coalesce(stage, 'x') FROM deals", allowed, TENANT);
    assert.equal(r.ok, true);
});

test('CTE over a non-whitelisted table is still rejected', () => {
    const r = validateAndScope('WITH x AS (SELECT * FROM settings) SELECT * FROM x', allowed, TENANT);
    assert.equal(r.ok, false);
});

test('strips markdown fences from model output', () => {
    const r = validateAndScope('```sql\nSELECT count(*) FROM tasks\n```', allowed, TENANT);
    assert.equal(r.ok, true);
});

test('created_at style columns do not trip the keyword filter', () => {
    const r = validateAndScope("SELECT id, created_at, updated_at FROM customers WHERE created_at >= CURRENT_DATE - 30", allowed, TENANT);
    assert.equal(r.ok, true);
});
