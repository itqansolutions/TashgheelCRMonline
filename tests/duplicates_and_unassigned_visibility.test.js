const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(rootDir, ...parts), 'utf8');

const { phoneMatchKey, unitCodeKey } = require('../utils/duplicateKeys');

test('Duplicate identity keys (Ali 2026-11-30)', async (t) => {
  await t.test('phone key treats the same number in different formats as one customer', () => {
    assert.equal(phoneMatchKey('01012345678'), phoneMatchKey('+201012345678'));
    assert.equal(phoneMatchKey('01012345678'), phoneMatchKey('201012345678'));
    assert.equal(phoneMatchKey('0101 234 5678'), phoneMatchKey('01012345678'));
    assert.notEqual(phoneMatchKey('01012345678'), phoneMatchKey('01098765432'));
    assert.equal(phoneMatchKey(''), null);
    assert.equal(phoneMatchKey(null), null);
    assert.equal(phoneMatchKey('not a phone'), null);
  });

  await t.test('unit key identifies a unit by code inside its project only', () => {
    assert.equal(unitCodeKey('Marina Residences', 'A-101'), unitCodeKey('marina  residences', 'a-101'));
    assert.notEqual(unitCodeKey('Marina Residences', 'A-101'), unitCodeKey('Zayed Heights', 'A-101'));
    assert.equal(unitCodeKey('Marina Residences', '  '), null);
  });
});

test('Unassigned records are visible to everyone allowed on the screen', async (t) => {
  await t.test('accessScopeService supports an opt-in unassigned clause', () => {
    const service = read('services', 'accessScopeService.js');
    assert.match(service, /includeUnassigned = false/);
    assert.match(service, /\$\{teamExpression\} IS NULL/);
  });

  await t.test('customers list and detail opt in', () => {
    const customers = read('controllers', 'customersController.js');
    const matches = customers.match(/includeUnassigned: true/g) || [];
    assert.ok(matches.length >= 2, 'customers list + detail must include unassigned records');
  });

  await t.test('deals list, detail and work paths opt in, delete stays strict', () => {
    const deals = read('controllers', 'dealsController.js');
    const matches = deals.match(/includeUnassigned: true/g) || [];
    assert.ok(matches.length >= 6, 'deal read and work paths must include unassigned deals');
    const deleteFn = deals.slice(deals.indexOf('exports.deleteDeal'));
    const deleteScope = deleteFn.slice(0, deleteFn.indexOf('const existing'));
    assert.doesNotMatch(deleteScope, /includeUnassigned/, 'deleting an unassigned deal must stay scoped');
  });

  await t.test('units already treat an unassigned unit as shared inventory', () => {
    const units = read('controllers', 'reUnitsController.js');
    assert.match(units, /\$\{col\} IS NULL OR \$\{col\} = ''/);
  });
});

test('Duplicate customers and units are blocked or skipped with an explicit message', async (t) => {
  await t.test('customer create and update refuse a duplicate phone', () => {
    const customers = read('controllers', 'customersController.js');
    assert.match(customers, /DUPLICATE_CUSTOMER_PHONE/);
    assert.match(customers, /message_ar/);
    assert.ok((customers.match(/findCustomerByPhoneKey\(/g) || []).length >= 2, 'create and update both use the phone lookup');
  });

  await t.test('unit create and update refuse a duplicate unit code', () => {
    const units = read('controllers', 'reUnitsController.js');
    assert.match(units, /DUPLICATE_UNIT_CODE/);
    assert.match(units, /findUnitByCodeKey/);
  });

  await t.test('unit bulk import skips duplicates and reports them', () => {
    const units = read('controllers', 'reUnitsController.js');
    assert.match(units, /skipped_duplicates: skippedDuplicates/);
    assert.match(units, /unit_code_exists/);
    const page = read('frontend', 'src', 'pages', 'RealEstate', 'UnitsRegistry.jsx');
    assert.match(page, /skippedDuplicates/);
    assert.match(page, /صفوف اتخطت لأنها مكررة/);
  });

  await t.test('customer bulk import and UI report duplicates', () => {
    const customers = read('controllers', 'customersController.js');
    assert.match(customers, /skipped_duplicates: skippedDuplicates/);
    const page = read('frontend', 'src', 'pages', 'Customers.jsx');
    assert.match(page, /skippedDuplicates/);
  });
});
