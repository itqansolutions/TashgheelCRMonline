'use strict';
// Pure policy helpers for the WhatsApp ownership rollout. No database access.
// Verified onboarding owns number identity: a tenant may keep updating the
// settings and token of the number it already has, but it may not switch to a
// different phone number without going through the verified linking flow.
function settingsIdentityUnchanged(currentPhoneNumberId, submittedPhoneNumberId) {
  const current = String(currentPhoneNumberId || '').trim();
  const submitted = String(submittedPhoneNumberId || '').trim();
  return current !== '' && current === submitted;
}
module.exports = { settingsIdentityUnchanged };
