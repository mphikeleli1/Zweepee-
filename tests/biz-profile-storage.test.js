import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBizProfile, saveBizProfile, clearBizProfile } from '../src/lib/bizProfile.js';

test('business profile storage outage fails closed', async () => {
  const kv = { get: async () => { throw new Error('KV unavailable'); } };
  await assert.rejects(() => loadBizProfile(kv, '27820001111'), error => error.code === 'BIZ_PROFILE_READ_FAILED');
});

test('corrupt business profile is not silently treated as missing', async () => {
  const kv = { get: async () => '{bad json' };
  await assert.rejects(() => loadBizProfile(kv, '27820001111'), error => error.code === 'BIZ_PROFILE_DATA_CORRUPT');
});

test('missing business profile remains a normal first-use result', async () => {
  assert.equal(await loadBizProfile({ get: async () => null }, '27820001111'), null);
});

test('business profile saves and clears only the requested owner key', async () => {
  const values = new Map();
  const kv = {
    get: async key => values.get(key) ?? null,
    put: async (key, value) => values.set(key, value),
    delete: async key => values.delete(key)
  };
  await saveBizProfile(kv, '27820001111', { business: 'Busani Plumbers', vat: 'no', trade: 'plumber' });
  assert.equal((await loadBizProfile(kv, '27820001111')).business, 'Busani Plumbers');
  await clearBizProfile(kv, '27820001111');
  assert.equal(await loadBizProfile(kv, '27820001111'), null);
});

test('business profile writes require a valid owner and business name', async () => {
  await assert.rejects(() => saveBizProfile(null, '', { business: 'Example' }), /valid business profile owner/);
  await assert.rejects(() => saveBizProfile(null, '27820001111', { business: 'x' }), /valid business name/);
});
