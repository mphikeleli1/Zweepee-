import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldUseManagedGovernmentPortalHandoff } from '../src/core/transport/governmentPortalHandoffPolicy.js';

const ready = {
  enabled: true,
  officialPortalUrl: 'https://services.example.gov.za/apply',
  browser: { startGovernmentPortalHandoff() {} },
  sessionStore: { create() {} },
  responseEncryptionKey: 'k'.repeat(48)
};

test('official portal handoff defaults to the user's own device', () => {
  assert.equal(shouldUseManagedGovernmentPortalHandoff({ ...ready, enabled: false }), false);
  assert.equal(shouldUseManagedGovernmentPortalHandoff({ ...ready, enabled: undefined }), false);
  assert.equal(shouldUseManagedGovernmentPortalHandoff({ ...ready }), true);
});

test('managed browser requires every secure dependency and explicit opt-in', () => {
  for (const patch of [
    { officialPortalUrl: null },
    { officialPortalUrl: 'http://services.example.gov.za/apply' },
    { browser: null },
    { sessionStore: null },
    { responseEncryptionKey: 'short' },
    { enabled: false }
  ]) {
    assert.equal(shouldUseManagedGovernmentPortalHandoff({ ...ready, ...patch }), false);
  }
});
