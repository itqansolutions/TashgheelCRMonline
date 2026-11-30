const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const guardSql = fs.readFileSync(path.join(__dirname, '../ops/proposals/all-writer-guard-proposal.sql'), 'utf8');
const controllerSource = fs.readFileSync(path.join(__dirname, '../controllers/whatsappController.js'), 'utf8');
const { settingsIdentityUnchanged } = require('../services/whatsappIdentityPolicy');

function guardBody() {
  const start = guardSql.indexOf('BEGIN');
  const end = guardSql.indexOf('END $$');
  assert.ok(start > -1 && end > start, 'guard function body must be present');
  return guardSql.slice(start, end);
}

test('QR linked-device rows bypass the claim requirement', () => {
  const body = guardBody();
  assert.match(body, /IF NEW\.connection_type = 'qr_link' AND \(TG_OP = 'INSERT' OR OLD\.connection_type = 'qr_link'\) THEN RETURN NEW; END IF;/);
  const qrAt = body.indexOf("NEW.connection_type = 'qr_link'");
  const claimAt = body.indexOf('FROM whatsapp_phone_claims');
  assert.ok(qrAt > -1 && claimAt > qrAt, 'the QR exemption must run before any claim lookup');
});

test('a tenant may keep and rotate its own legacy Cloud API number', () => {
  const body = guardBody();
  assert.match(body, /TG_OP='UPDATE' AND NEW\.tenant_id IS NOT DISTINCT FROM OLD\.tenant_id/);
  assert.match(body, /AND NEW\.phone_number_id IS NOT DISTINCT FROM OLD\.phone_number_id/);
  assert.match(body, /COALESCE\(NEW\.connection_type,'cloud_api'\) <> 'coexistence'/);
  assert.match(body, /COALESCE\(OLD\.connection_type,'cloud_api'\) <> 'coexistence'/);
});

test('coexistence bindings still need a verified claim and token hash', () => {
  const body = guardBody();
  assert.match(body, /FROM whatsapp_phone_claims WHERE phone_number_id=NEW\.phone_number_id FOR SHARE/);
  assert.match(body, /claim\.tenant_id IS DISTINCT FROM NEW\.tenant_id/);
  assert.match(body, /claim\.token_sha256 IS DISTINCT FROM encode\(sha256\(convert_to\(coalesce\(NEW\.access_token,''\),'UTF8'\)\),'hex'\)/);
  assert.match(body, /NEW\.coexistence_status='linked' AND claim\.state<>'linked'/);
  assert.match(body, /NEW\.connection_type IS DISTINCT FROM 'coexistence'/);
  assert.match(body, /IF NEW\.is_active IS TRUE AND claim\.state<>'linked'/);
});

test('settings gate allows token rotation and refuses a number switch', () => {
  assert.equal(settingsIdentityUnchanged('1234567890', '1234567890'), true);
  assert.equal(settingsIdentityUnchanged('1234567890', ' 1234567890 '), true);
  assert.equal(settingsIdentityUnchanged(1234567890, '1234567890'), true);
  assert.equal(settingsIdentityUnchanged('1234567890', '0987654321'), false);
  assert.equal(settingsIdentityUnchanged('', '1234567890'), false);
  assert.equal(settingsIdentityUnchanged(null, '1234567890'), false);
  assert.equal(settingsIdentityUnchanged('1234567890', ''), false);
});

test('settings endpoint no longer blocks every write when verified onboarding is on', () => {
  const start = controllerSource.indexOf('exports.updateWhatsAppSettings');
  const end = controllerSource.indexOf('exports.', start + 10);
  const fn = controllerSource.slice(start, end);
  assert.ok(!/^exports\.updateWhatsAppSettings = async \(req, res\) => \{\s*if\(process\.env\.WHATSAPP_VERIFIED_ONBOARDING==='true'\)return res\.status\(409\)/.test(fn), 'entry-level blanket 409 must be gone');
  assert.match(fn, /settingsIdentityUnchanged\(currentSettings\.rows\[0\]\?\.phone_number_id, phone_number_id\)/);
  assert.match(fn, /code: 'USE_VERIFIED_ONBOARDING_ATTEMPT'/);
});

test('default and toggle keep working for legacy numbers while coexistence stays verified-only', () => {
  for (const name of ['setDefaultWhatsAppAccount', 'toggleWhatsAppAccount']) {
    const start = controllerSource.indexOf('exports.' + name);
    const end = controllerSource.indexOf('exports.', start + 10);
    const fn = controllerSource.slice(start, end);
    assert.match(fn, /await isCoexistenceAccount\(req\.user\.tenant_id, req\.params\.id\)/, name + ' must branch on the account type');
    assert.match(fn, /Legacy Cloud API numbers keep their own management path below/, name + ' must fall through for legacy numbers');
  }
});

test('migration 033 and the install source keep one identical guard body', () => {
  const migrationSql = fs.readFileSync(path.join(__dirname, '../migrations/033_whatsapp_qr_link.sql'), 'utf8');
  const normalize = (sql) => {
    const start = sql.indexOf('CREATE OR REPLACE FUNCTION guard_whatsapp_binding_candidate()');
    const end = sql.indexOf('END $$;', start) + 'END $$;'.length;
    assert.ok(start > -1 && end > start, 'guard function must exist');
    return sql.slice(start, end).replace(/\s+/g, ' ').trim();
  };
  assert.equal(normalize(migrationSql), normalize(guardSql), 'a re-run of migration 033 must not drift the installed guard fingerprint');
});
