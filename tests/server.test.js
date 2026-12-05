'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
function request(port, path, host = 'localhost:8080', method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port, path, method, headers: {host}}, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
}
const { createApp, configError } = require('../server');

test('requires credentials, strong session secret, and exact local callback', () => {
  assert.match(configError({}), /CLIENT_ID/);
  assert.match(configError({ BANNO_CLIENT_ID: 'x', BANNO_CLIENT_SECRET: 'y', SESSION_SECRET: 'short' }), /SESSION_SECRET/);
  const valid = { BANNO_CLIENT_ID: 'x', BANNO_CLIENT_SECRET: 'y', SESSION_SECRET: 'x'.repeat(32) };
  assert.equal(configError(valid), null);
  assert.match(configError({ ...valid, BANNO_REDIRECT_URI: 'https://example.com/callback' }), /callback/);
});

test('account data and logout require a session; foreign host is rejected', async t => {
  process.env.SESSION_SECRET = 'x'.repeat(32);
  const server = createApp({}).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const port = server.address().port;
  assert.equal(await request(port, '/api/accounts'), 401);
  assert.equal(await request(port, '/api/accounts/other/transactions'), 401);
  assert.equal(await request(port, '/auth/logout', 'localhost:8080', 'POST'), 403);
  assert.equal(await request(port, '/api/session'), 200);
  assert.equal(await request(port, '/api/session', 'evil.example'), 403);
});

test('callback without a pending authorization is rejected', async t => {
  process.env.SESSION_SECRET = 'x'.repeat(32);
  const server = createApp({}).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  assert.equal(await request(server.address().port, '/auth/callback?code=bad&state=bad'), 400);
});

test('authorized transaction reads are scoped to accounts returned by Banno', async t => {
  process.env.SESSION_SECRET = 'x'.repeat(32);
  const client = {
    authorizationUrl: () => 'https://example.test/authorize',
    callbackParams: () => ({}),
    callback: async () => ({ claims: () => ({ sub: 'user-1' }), access_token: 'token', expires_at: Math.floor(Date.now() / 1000) + 300 })
  };
  const previousFetch = global.fetch;
  global.fetch = async url => {
    if (url.endsWith('/accounts')) return { ok: true, json: async () => ({ accounts: [{ id: 'account-1', name: 'Checking', accountType: 'Deposit', accountSubType: 'Checking', availableBalance: '100.00' }] }) };
    if (url.includes('/accounts/account-1/transactions')) return { ok: true, json: async () => ({ transactions: [{ displayName: 'Purchase', amount: '-12.34' }] }) };
    throw new Error('Unexpected upstream request');
  };
  const server = createApp(client).listen(0, '127.0.0.1');
  t.after(() => { global.fetch = previousFetch; server.close(); });
  await new Promise(resolve => server.once('listening', resolve));
  const call = (path, cookie, options = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path, method: options.method || 'GET', headers: { host: 'localhost:8080', ...(cookie ? { cookie } : {}), ...options.headers } }, res => {
      let body = ''; res.on('data', chunk => { body += chunk; }); res.on('end', () => resolve({ status: res.statusCode, cookie: res.headers['set-cookie']?.[0].split(';')[0], body }));
    }); req.on('error', reject); req.end(options.body);
  });
  const login = await call('/auth/login');
  const callback = await call('/auth/callback?code=example', login.cookie);
  assert.equal(callback.status, 302);
  const accounts = await call('/api/accounts', callback.cookie);
  assert.equal(JSON.parse(accounts.body).accounts[0].type, 'Deposit');
  assert.equal(JSON.parse(accounts.body).accounts[0].availableBalance, '100.00');
  assert.equal((await call('/api/accounts/not-owned/transactions', callback.cookie)).status, 404);
  assert.equal((await call('/api/accounts/account-1/transactions?offset=-1', callback.cookie)).status, 400);
  const transactions = await call('/api/accounts/account-1/transactions?offset=100', callback.cookie);
  assert.equal(JSON.parse(transactions.body).transactions[0].amount, '-12.34');
  assert.equal(JSON.parse(transactions.body).offset, 100);
  assert.equal(JSON.parse(transactions.body).mayHaveMore, false);
  const session = JSON.parse((await call('/api/session', callback.cookie)).body);
  const headers = { origin: 'http://localhost:8080', 'x-csrf-token': session.csrf, 'content-type': 'application/json' };
  const data = JSON.stringify({ name: 'Rent', date: '2026-12-08', amount: '10.25', cadence: 'weekly' });
  assert.equal((await call('/api/accounts/account-1/obligations', callback.cookie, { method: 'POST', headers: { ...headers, 'x-csrf-token': 'bad' }, body: data })).status, 403);
  assert.equal((await call('/api/accounts/not-owned/obligations', callback.cookie, { method: 'POST', headers, body: data })).status, 404);
  assert.equal((await call('/api/accounts/account-1/obligations', callback.cookie, { method: 'POST', headers, body: JSON.stringify({ name: 'Rent', date: '2026-12-08', amount: '10.001' }) })).status, 400);
  const added = await call('/api/accounts/account-1/obligations', callback.cookie, { method: 'POST', headers, body: data });
  assert.equal(added.status, 201);
  assert.equal(JSON.parse(added.body).obligation.amountCents, 1025);
  assert.equal(JSON.parse((await call('/api/accounts/account-1/obligations', callback.cookie)).body).obligations.length, 1);
  const previewBody = JSON.stringify({ openingBalance: '100.00', startDate: '2026-12-08' });
  assert.equal((await call('/api/accounts/account-1/forecast-preview', callback.cookie, { method: 'POST', headers: { ...headers, 'x-csrf-token': 'bad' }, body: previewBody })).status, 403);
  const preview = await call('/api/accounts/account-1/forecast-preview', callback.cookie, { method: 'POST', headers, body: previewBody });
  assert.equal(preview.status, 200);
  const draft = JSON.parse(preview.body);
  assert.equal(draft.days.length, 14);
  assert.equal(draft.eventCount, 2);
  assert.equal(draft.days[13].closingCents, 7950);
  assert.equal(draft.safeToSpendCents, undefined);
  const id = JSON.parse(added.body).obligation.id;
  assert.equal((await call(`/api/accounts/account-1/obligations/${id}`, callback.cookie, { method: 'DELETE', headers })).status, 204);
  assert.equal(JSON.parse((await call('/api/accounts/account-1/obligations', callback.cookie)).body).obligations.length, 0);
});

test('draft optimizer runs without allowing approval', async () => {
  const { optimizeDraft } = require('../lib/optimizer');
  const result = await optimizeDraft({ baseBalancesCents: [1000], reserveCents: 0, obligations: [
    { id: 'bill', choices: [{ id: 'safe', eligible: true, costCents: 5, deltasCents: [-100] }] }
  ] });
  assert.equal(result.status, 'OPTIMAL');
  assert.equal(result.approvalReady, false);
  assert.equal(result.balancesCents[0], 900);
});

test('HTTP simulation requires exact approval and persists local outcomes', async t => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { createVault } = require('../lib/vault');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowshift-http-'));
  const vault = createVault(path.join(dir, 'vault.json'), 'local test passphrase');
  process.env.SESSION_SECRET = 'x'.repeat(32);
  const previousFetch = global.fetch;
  let revoked = false;
  global.fetch = async url => {
    if (revoked) return { ok: false, status: 403 };
    if (url.endsWith('/fetch')) return { ok: true, json: async () => ({ taskId: 'task-1' }) };
    if (url.includes('/tasks/')) return { ok: true, json: async () => ({ version: 1, events: [{ type: 'TaskEnded' }] }) };
    if (url.includes('/transactions')) return { ok: true, json: async () => ({ transactions: [{ id: 'tx', accountId: 'a', amount: '-10.00', currency: 'USD', pendingStatus: 'NoReconciliation', lastUpdated: '2026-12-04T00:00:00Z' }] }) };
    return { ok: true, json: async () => ({ accounts: [{ id: 'a', name: 'Checking', accountType: 'Deposit' }] }) };
  };
  const client = { authorizationUrl: () => 'https://example.test', callbackParams: () => ({}), callback: async () => ({ claims: () => ({ sub: 'u' }), access_token: 'token', expires_at: Math.floor(Date.now() / 1000) + 300 }) };
  let approvedSafety = false;
  const notifications = [];
  const app = createApp(client, vault, { safetyGate: () => approvedSafety ? { status: 'available', safeToSpendCents: 0 } : { status: 'unavailable', reasons: ['Inputs unverified'] }, planSafetyGate: () => ({ status: 'available' }), notifyAssistant: result => notifications.push(result.kind) });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { global.fetch = previousFetch; server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  await new Promise(resolve => server.once('listening', resolve));
  const call = (url, cookie, options = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method: options.method || 'GET', headers: { host: 'localhost:8080', ...(cookie ? { cookie } : {}), ...options.headers } }, res => { let body = ''; res.on('data', chunk => { body += chunk; }); res.on('end', () => resolve({ status: res.statusCode, cookie: res.headers['set-cookie']?.[0].split(';')[0], body })); }); req.on('error', reject); req.end(options.body);
  });
  const login = await call('/auth/login'), auth = await call('/auth/callback?code=example', login.cookie), cookie = auth.cookie;
  await call('/api/accounts', cookie);
  const csrf = JSON.parse((await call('/api/session', cookie)).body).csrf;
  const headers = { origin: 'http://localhost:8080', 'x-csrf-token': csrf, 'content-type': 'application/json' };
  const post = (url, body) => call(url, cookie, { method: 'POST', headers, body: JSON.stringify(body) });
  const safety = await call('/api/accounts/a/safety', cookie); assert.equal(JSON.parse(safety.body).status, 'unavailable'); assert.ok(JSON.parse(safety.body).reasons.length);
  const quality = JSON.parse((await call('/api/accounts/a/data-quality', cookie)).body); assert.equal(quality.eventCount, 1); assert.equal(quality.decisionReady, false); assert.ok(quality.issues.includes('history_coverage_unverified'));
  const getRules = await call('/api/accounts/a/rules', cookie); assert.equal(JSON.parse(getRules.body).rules.version, 0);
  const ruleBody = JSON.stringify({ version: 0, reserveCents: 20000, approvalCeilingCents: 250000, aggregateCeilingCents: 500000, instantOnlyWhenCheaper: true });
  assert.equal((await call('/api/accounts/a/rules', cookie, { method: 'PUT', headers, body: ruleBody })).status, 200);
  assert.equal((await call('/api/accounts/a/rules', cookie, { method: 'PUT', headers, body: ruleBody })).status, 409);
  assert.equal((await call('/api/accounts/not-owned/audit', cookie)).status, 404);

  const bill = await post('/api/accounts/a/obligations', { name: 'Test bill', date: '2026-12-08', amount: '10.25', cadence: 'once', latestMoveDate: '2026-12-10' }); assert.equal(bill.status, 201);
  assert.equal((await post('/api/accounts/a/obligations', { name: 'Payroll', date: '2026-12-08', amount: '20.00', category: 'payroll', latestMoveDate: '2026-12-10' })).status, 400);
  const payroll = await post('/api/accounts/a/obligations', { name: 'Payroll', date: '2026-12-08', amount: '20.00', cadence: 'once', category: 'payroll' }); assert.equal(payroll.status, 201);
  const scenario = { openingBalance: '100.00', startDate: '2026-12-08', obligationId: JSON.parse(bill.body).obligation.id, newDate: '2026-12-10' };
  const comparison = await post('/api/accounts/a/scenario-preview', scenario); assert.equal(comparison.status, 200);
  assert.equal(JSON.parse(comparison.body).baseline.days[0].closingCents, 6975);
  assert.equal(JSON.parse(comparison.body).scenario.days[0].closingCents, 8000);
  const income = await post('/api/accounts/a/income', { name: 'Client payment', date: '2026-12-08', amount: '50.00', cadence: 'once' });
  assert.equal(income.status, 201);
  const incomeForecast = JSON.parse((await post('/api/accounts/a/forecast-preview', { openingBalance: '25.00', startDate: '2026-12-08' })).body);
  assert.equal(incomeForecast.days[0].closingCents, 4475);
  assert.equal(incomeForecast.payroll[0].shortfallCents, 525);
  const incomeComparison = JSON.parse((await post('/api/accounts/a/scenario-preview', scenario)).body);
  assert.equal(incomeComparison.baseline.days[0].closingCents, 11975);
  const suggestion = await post('/api/accounts/a/timing-suggestion', { openingBalance: '100.00', startDate: '2026-12-08', obligationId: scenario.obligationId, latestDate: '2026-12-10' });
  assert.equal(suggestion.status, 200); assert.equal(JSON.parse(suggestion.body).suggestedDate, '2026-12-09');
  assert.equal((await post('/api/accounts/a/timing-suggestion', { openingBalance: '100.00', startDate: '2026-12-08', obligationId: JSON.parse(payroll.body).obligation.id, latestDate: '2026-12-10' })).status, 400);
  assert.equal((await post('/api/accounts/a/assistant/scan', {})).status, 409);
  assert.equal((await call('/api/accounts/a/assistant', cookie, { method: 'PUT', headers, body: JSON.stringify({ enabled: true, chimeEnabled: false }) })).status, 200);
  assert.equal(JSON.parse((await call('/api/accounts/a/assistant', cookie)).body).settings.chimeEnabled, false);
  await app.locals.runAssistantChecks();
  assert.deepEqual(notifications, ['payroll']);
  assert.equal(JSON.parse((await post('/api/accounts/a/assistant/scan', {})).body).created, false);
  const insight = JSON.parse((await call('/api/accounts/a/assistant', cookie)).body).insights[0];
  assert.equal(insight.kind, 'payroll'); assert.equal(insight.stale, false);
  assert.equal(insight.proposal.obligationId, JSON.parse(bill.body).obligation.id);
  assert.equal(insight.proposal.newDate, '2026-12-09');
  assert.equal((await post(`/api/accounts/a/assistant/insights/${insight.id}/respond`, { decision: 'approved_review' })).status, 200);
  assert.equal((await post(`/api/accounts/a/assistant/insights/${insight.id}/respond`, { decision: 'denied' })).status, 409);
  await post('/api/accounts/a/forecast-preview', { openingBalance: '1000.00', startDate: '2026-12-08' });
  const improved = JSON.parse((await post('/api/accounts/a/assistant/scan', {})).body);
  assert.equal(improved.status, 'draft_improved'); assert.equal(improved.created, true);
  assert.equal(JSON.parse((await post('/api/accounts/a/assistant/scan', {})).body).created, false);
  assert.equal(JSON.parse((await call('/api/accounts/a/income', cookie)).body).income.length, 1);
  assert.equal((await call(`/api/accounts/a/income/${JSON.parse(income.body).income.id}`, cookie, { method: 'DELETE', headers })).status, 204);
  assert.equal(JSON.parse((await call('/api/accounts/a/assistant', cookie)).body).insights[0].stale, true);
  assert.equal((await post('/api/accounts/a/scenario-preview', { ...scenario, obligationId: JSON.parse(payroll.body).obligation.id })).status, 400);
  assert.equal((await post('/api/accounts/a/obligations', { name: 'Auto debit', date: '2026-12-08', amount: '4.00', cadence: 'once', managedExternally: true })).status, 201);
  const created = await post('/api/accounts/a/simulations', { startDate: '2026-12-08' }); assert.equal(created.status, 201);
  const record = JSON.parse(created.body).plan; assert.equal(record.plan.actions.length, 1); assert.equal(record.plan.actions[0].name, 'Test bill');
  assert.equal((await post(`/api/accounts/a/simulations/${record.id}/approve`, { planHash: record.planHash })).status, 409);
  approvedSafety = true;
  assert.equal((await post(`/api/accounts/a/simulations/${record.id}/approve`, { planHash: 'bad' })).status, 409);
  assert.equal((await post(`/api/accounts/a/simulations/${record.id}/approve`, { planHash: record.planHash })).status, 200);
  const settled = await post(`/api/accounts/a/simulations/${record.id}/actions/${record.plan.actions[0].id}`, { outcome: 'settled' });
  assert.equal(JSON.parse(settled.body).plan.status, 'completed');
  assert.equal(vault.listAudit('u', 'a').at(-1).type, 'simulation.action');
  const secondBill = JSON.parse((await post('/api/accounts/a/obligations', { name: 'Second bill', date: '2026-12-09', amount: '5.00' })).body).obligation;
  const scenario2 = { ...scenario, obligationId: secondBill.id };
  const reviewed = JSON.parse((await post('/api/accounts/a/scenario-preview', scenario2)).body);
  assert.equal((await post('/api/accounts/a/scenario-preview', { ...scenario2, prepareSimulation: true, expectedSourceVersion: 'stale' })).status, 409);
  const simulation = JSON.parse((await post('/api/accounts/a/scenario-preview', { ...scenario2, prepareSimulation: true, expectedSourceVersion: reviewed.sourceVersion })).body).simulation;
  assert.equal(simulation.plan.kind, 'what-if-simulation-only');
  approvedSafety = false;
  assert.equal((await post(`/api/accounts/a/simulations/${simulation.id}/approve`, { planHash: simulation.planHash })).status, 409);
  assert.equal((await post(`/api/accounts/a/simulations/${simulation.id}/demo-approve`, { planHash: simulation.planHash })).status, 400);
  assert.equal((await post(`/api/accounts/a/simulations/${simulation.id}/demo-approve`, { planHash: simulation.planHash, confirmSimulation: true })).status, 200);
  const demoOutcome = await post(`/api/accounts/a/simulations/${simulation.id}/demo-outcome`, { actionId: simulation.plan.actions[0].id, outcome: 'settled', confirmSimulation: true });
  assert.equal(JSON.parse(demoOutcome.body).plan.status, 'completed');
  assert.equal((await post(`/api/accounts/a/simulations/${record.id}/demo-approve`, { planHash: record.planHash, confirmSimulation: true })).status, 404);
  const refresh = await post('/api/accounts/a/refresh', {});
  assert.equal(refresh.status, 200); assert.equal(JSON.parse(refresh.body).state, 'ended');
  assert.match(JSON.parse(refresh.body).note, /does not guarantee success/);
  assert.equal((await post('/api/accounts/a/refresh', {})).status, 429);
  revoked = true;
  assert.equal((await call('/api/accounts/a/obligations', cookie)).status, 403);
  assert.equal((await post('/api/accounts/a/obligations', { name: 'Blocked', date: '2026-12-08', amount: '1.00' })).status, 403);
  assert.equal(vault.list('u', 'a').length, 4);
});

test('Google sign-in gates Banno and survives bank connect and disconnect', async t => {
  process.env.SESSION_SECRET = 'x'.repeat(32);
  let googleChecks;
  const googleClient = {
    authorizationUrl: args => { assert.equal(args.scope, 'openid email profile'); assert.equal(args.code_challenge_method, 'S256'); return 'https://accounts.google.com/authorize'; },
    callbackParams: () => ({}),
    callback: async (redirect, params, checks) => { googleChecks = checks; return { claims: () => ({ sub: 'google-user', name: 'Test user', exp: Math.floor(Date.now() / 1000) + 300 }) }; }
  };
  const bannoClient = { authorizationUrl: () => 'https://example.test/auth', callbackParams: () => ({}), callback: async () => ({ claims: () => ({ sub: 'bank-user' }), access_token: 'token', expires_at: Math.floor(Date.now() / 1000) + 300 }) };
  const server = createApp(bannoClient, null, { googleClient }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const call = (path, cookie, method = 'GET', headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path, method, headers: { host: 'localhost:8080', ...(cookie ? { cookie } : {}), ...headers } }, res => {
      let body = ''; res.on('data', chunk => { body += chunk; }); res.on('end', () => resolve({ status: res.statusCode, cookie: res.headers['set-cookie']?.[0].split(';')[0], body }));
    }); req.on('error', reject); req.end();
  });
  assert.equal((await call('/auth/login')).status, 401);
  assert.equal((await call('/api/accounts')).status, 401);
  assert.equal((await call('/auth/google/callback')).status, 400);
  const start = await call('/auth/google');
  assert.equal(start.status, 302);
  const google = await call('/auth/google/callback?code=example', start.cookie);
  assert.equal(google.status, 302);
  assert.ok(googleChecks.state && googleChecks.nonce && googleChecks.code_verifier);
  const bankStart = await call('/auth/login', google.cookie);
  const bank = await call('/auth/callback?code=example', bankStart.cookie || google.cookie);
  let session = JSON.parse((await call('/api/session', bank.cookie)).body);
  assert.equal(session.signedIn, true); assert.equal(session.connected, true);
  assert.equal((await call('/auth/signout', bank.cookie, 'POST')).status, 403);
  assert.equal((await call('/auth/logout', bank.cookie, 'POST', { origin: 'http://localhost:8080', 'x-csrf-token': session.csrf })).status, 204);
  session = JSON.parse((await call('/api/session', bank.cookie)).body);
  assert.equal(session.signedIn, true); assert.equal(session.connected, false);
  assert.equal((await call('/auth/signout', bank.cookie, 'POST', { origin: 'http://localhost:8080', 'x-csrf-token': session.appCsrf })).status, 204);
  assert.equal((await call('/auth/login', bank.cookie)).status, 401);
});

test('Banno sign-in errors provide safe guidance without exposing provider details', () => {
  const { bannoSignInError } = require('../server');
  assert.match(bannoSignInError({ error: 'invalid_client' }), /application credentials/);
  assert.match(bannoSignInError({ error: 'invalid_grant' }), /expired/);
  assert.match(bannoSignInError({ error: 'access_denied' }), /consent was denied/);
  assert.doesNotMatch(bannoSignInError({ error: 'other', message: 'sensitive-provider-details' }), /sensitive-provider-details/);
});
