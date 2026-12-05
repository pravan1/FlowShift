'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isActive, checkAssistantSessions } = require('../lib/assistant-worker');
const now = 1800000000000;
function session(user = 'u') { return { cookie: { expires: new Date(now + 300000).toISOString() }, google: { expiresAt: now + 300000 }, auth: { userId: user, accessToken: 'private-token', expiresAt: Math.floor((now + 300000) / 1000), accountIds: ['a', 'b'] } }; }
function store(items) { return { all: callback => callback(null, items), get: (id, callback) => callback(null, items[id]) }; }
test('background checks require an unexpired authorized session', () => {
  const valid = session(); assert.equal(isActive(valid, now, true), true);
  assert.equal(isActive({ ...valid, google: { expiresAt: now - 1 } }, now, true), false);
  assert.equal(isActive({ ...valid, cookie: { expires: new Date(now - 1).toISOString() } }, now, true), false);
  assert.equal(isActive({ ...valid, auth: { ...valid.auth, expiresAt: now / 1000 } }, now, true), false);
});
test('worker rechecks access, skips disabled accounts, deduplicates and notifies only on new insight', async () => {
  const calls = [], notifications = [];
  await checkAssistantSessions({ store: store({ one: session(), two: session() }), requireGoogle: true, now: () => now,
    fetchAccounts: async () => ['a', 'b'], isEnabled: (u, a) => a === 'a',
    scan: (u, a) => { calls.push([u, a]); return { created: true, kind: 'payroll' }; }, notify: (result, u, a) => notifications.push([result.kind, u, a]) });
  assert.deepEqual(calls, [['u', 'a']]); assert.deepEqual(notifications, [['payroll', 'u', 'a']]);
});
test('worker stops if bank or local session access is revoked while checking', async () => {
  const items = { one: session() }, calls = [];
  await checkAssistantSessions({ store: store(items), requireGoogle: true, now: () => now,
    fetchAccounts: async () => { delete items.one; return ['a']; }, isEnabled: () => true, scan: () => calls.push('scan'), notify: () => calls.push('notify') });
  assert.deepEqual(calls, []);
  items.one = session();
  await checkAssistantSessions({ store: store(items), requireGoogle: true, now: () => now,
    fetchAccounts: async () => [], isEnabled: () => true, scan: () => calls.push('scan'), notify: () => calls.push('notify') });
  assert.deepEqual(calls, []);
});
