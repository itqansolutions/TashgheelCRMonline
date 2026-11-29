// ============================================================================
// Property Finder: properties must exist before leads/deals are pulled.
// Pure logic test: the database and the PF HTTP client are both faked, so no
// DATABASE_URL_TEST is needed and nothing external is called.
// ============================================================================
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../config/db');
const PropertyFinderClient = require('../services/propertyFinderClient');
const svc = require('../services/propertyFinderSyncService');

const TENANT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

const originals = {
  query: db.query,
  connect: db.connect,
  getListings: PropertyFinderClient.prototype.getListings,
  getLeads: PropertyFinderClient.prototype.getLeads
};

function installFakes({ listingImpl, leadImpl } = {}) {
  const calls = [];
  db.query = async (sql, params = []) => {
    if (/FROM property_finder_settings/i.test(sql)) {
      return {
        rows: [{
          tenant_id: TENANT,
          api_key_encrypted: 'enc-key',
          api_secret_encrypted: 'enc-secret',
          environment: 'production',
          country_code: 'EG',
          is_enabled: true,
          lead_sync_enabled: true,
          last_lead_sync_at: null
        }]
      };
    }
    if (/INSERT INTO property_finder_event_logs/i.test(sql)) {
      calls.push(`log:${params[1]}`);
      return { rows: [] };
    }
    if (/UPDATE property_finder_settings/i.test(sql)) {
      calls.push('settings-update');
      return { rows: [] };
    }
    if (/FROM property_finder_lead_mappings/i.test(sql)) return { rows: [] };
    throw new Error(`Unexpected SQL in this test: ${String(sql).slice(0, 90)}`);
  };
  db.connect = async () => { throw new Error('FAKE_DB: lead ingest not exercised in this test'); };

  PropertyFinderClient.prototype.getListings = async (opts = {}) => {
    calls.push(`getListings:${opts.draft === true ? 'draft' : 'published'}`);
    if (listingImpl) return listingImpl(opts);
    return { results: [], pagination: { totalPages: 0 } };
  };
  PropertyFinderClient.prototype.getLeads = async (opts = {}) => {
    calls.push('getLeads');
    if (leadImpl) return leadImpl(opts);
    return {
      data: [{ id: 'pf-lead-1', type: 'listing', listing_id: 'pf-listing-1', contact: { name: 'Test', phone: '+201000000000' } }],
      pagination: { totalPages: 1 }
    };
  };

  return calls;
}

function restore() {
  db.query = originals.query;
  db.connect = originals.connect;
  PropertyFinderClient.prototype.getListings = originals.getListings;
  PropertyFinderClient.prototype.getLeads = originals.getLeads;
}

test('lead sync imports every listing before it pulls leads', async (t) => {
  const calls = installFakes();
  t.after(restore);

  const stats = await svc.pullLeads(TENANT);

  const firstListing = calls.findIndex(c => c.startsWith('getListings'));
  const firstLead = calls.findIndex(c => c === 'getLeads');
  assert.notEqual(firstListing, -1, 'listings must be requested first');
  assert.notEqual(firstLead, -1, 'leads must still be requested');
  assert.ok(firstListing < firstLead, `listings must come before leads (order: ${calls.join(' > ')})`);
  assert.equal(stats.listingsSync.ok, true);
  assert.equal(stats.listingsSync.created, 0);
  assert.equal(typeof stats.dealsCreated, 'number');
  assert.equal(typeof stats.unlinkedLeads, 'number');
  assert.ok(calls.includes('log:pre_lead_listing_ensure'), 'the pre-lead listing pass is logged');
});

test('ensureListings:false skips the listing pass (used when the caller just ran it)', async (t) => {
  const calls = installFakes();
  t.after(restore);

  const stats = await svc.pullLeads(TENANT, { ensureListings: false });

  assert.equal(calls.some(c => c.startsWith('getListings')), false);
  assert.equal(stats.listingsSync, null);
  assert.ok(calls.includes('getLeads'));
});

test('a failed listing import does not silently block leads, but is reported', async (t) => {
  const calls = installFakes({
    listingImpl: () => { throw new Error('PF listings endpoint unavailable'); }
  });
  t.after(restore);

  const stats = await svc.pullLeads(TENANT);

  assert.equal(stats.listingsSync.ok, false);
  assert.match(stats.listingsSync.error, /listings endpoint unavailable/);
  assert.ok(calls.includes('getLeads'), 'leads are still pulled so the sync is not lost');
  assert.ok(calls.includes('log:pre_lead_listing_ensure_failed'));
});

test('ensureListingsImported reports created/updated counts from the listing import', async (t) => {
  const calls = installFakes();
  t.after(restore);

  const summary = await svc.ensureListingsImported(TENANT, { reason: 'lead_sync' });

  assert.equal(summary.ok, true);
  assert.equal(summary.reason, 'lead_sync');
  assert.ok(summary.pages >= 1);
  assert.ok(calls.includes('log:pre_lead_listing_ensure'));
});
