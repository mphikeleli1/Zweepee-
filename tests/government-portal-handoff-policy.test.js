import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldUseManagedGovernmentPortalHandoff } from '../src/core/transport/governmentPortalHandoffPolicy.js';

const ready = {
  officialPortalUrl: 'https://services.example.gov.za/apply',
  browser: { startGovernmentPortalHandoff() {} },
  sessionStore: { create() {} },
  responseEncryptionKey: 'k'.repeat(48)
};

test('managed applicant-controlled portal continuation is selected when all secure dependencies exist', () => {
  assert.equal(shouldUseManagedGovernmentPortalHandoff(ready), true);
  assert.equal(shouldUseManagedGovernmentPortalHandoff({ ...ready, enabled: true }), true);
});

test('managed browser requires every secure dependency and can be explicitly disabled', () => {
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
