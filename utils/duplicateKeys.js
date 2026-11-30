'use strict';

// Duplicate identity keys (Ali 2026-11-30):
//   - a customer is identified by phone number,
//   - a unit is identified by its unit code (unit number) inside its project.
// Both helpers only produce a comparable key; they never decide alone whether a
// record is a duplicate. Callers compare keys within one tenant.

/**
 * Canonical phone key: digits only, last 9 digits.
 * 01012345678, +201012345678, 201012345678 and "0101 234 5678" all give 012345678.
 * Returns null for empty or clearly invalid values so a blank phone never blocks a create.
 */
function phoneMatchKey(rawPhone) {
  if (rawPhone === undefined || rawPhone === null) return null;
  const raw = String(rawPhone).trim();
  if (!raw || /[a-zA-Z]/.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.length > 9 ? digits.slice(-9) : digits;
}

/** Normalised project label so "Marina Residences" and "marina  residences" compare equal. */
function normaliseProjectLabel(value) {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFKC')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Canonical unit-code key: project label + unit number. Returns null when the code is blank. */
function unitCodeKey(projectLabel, unitNumber) {
  const number = String(unitNumber === undefined || unitNumber === null ? '' : unitNumber)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!number) return null;
  return `${normaliseProjectLabel(projectLabel)}::${number}`;
}

module.exports = { phoneMatchKey, unitCodeKey, normaliseProjectLabel };
