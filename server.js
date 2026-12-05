'use strict';

// Local development only. Do not expose this server or use it for production data.
const express = require('express');
const session = require('express-session');
const { Issuer, generators } = require('openid-client');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { parseCents } = require('./lib/money');
const { CADENCES, occurrences } = require('./lib/recurrence');
const { forecast } = require('./lib/forecast');
const { createVault } = require('./lib/vault');
const { suggestRecurring } = require('./lib/recurrence-detection');
const { optimizeDraft } = require('./lib/optimizer');
const { summarizeReceipt, receiptCsv } = require('./lib/receipt');
const { payrollPreview } = require('./lib/payroll');
const { safeToSpend } = require('./lib/safety');
const { normalizeTransactions } = require('./lib/normalize');
const { explainScenario } = require('./lib/explain');
const { evaluateDraft } = require('./lib/assistant');
const { checkAssistantSessions } = require('./lib/assistant-worker');

const ORIGIN = 'http://localhost:8080';
const ENVIRONMENT = 'https://digital.garden-fi.com';
const REDIRECT = process.env.BANNO_REDIRECT_URI || `${ORIGIN}/auth/callback`;
const GOOGLE_REDIRECT = `${ORIGIN}/auth/google/callback`;
const SCOPES = 'openid https://api.banno.com/consumer/auth/accounts.readonly https://api.banno.com/consumer/auth/transactions.detail.readonly';

function bannoSignInError(error) {
  switch (error?.error) {
    case 'invalid_client': return 'Banno rejected the application credentials. Check the Banno client ID and client secret, then restart FlowShift.';
    case 'invalid_grant': return 'Banno rejected or expired the sign-in request. Return to FlowShift and start the bank connection again.';
    case 'access_denied': return 'Banno sign-in or account consent was denied. Return to FlowShift to try again.';
    case 'invalid_request': return 'Banno rejected the sign-in request. Check the registered callback and granted scopes.';
    default: return 'Banno sign-in could not be verified. Restart the connection and check your Banno application credentials, callback, and permissions.';
  }
}

function configError(env = process.env) {
  if (!env.BANNO_CLIENT_ID || !env.BANNO_CLIENT_SECRET) return 'Set BANNO_CLIENT_ID and BANNO_CLIENT_SECRET.';
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return 'Set SESSION_SECRET to at least 32 characters.';
  if ((env.BANNO_REDIRECT_URI || `${ORIGIN}/auth/callback`) !== `${ORIGIN}/auth/callback`) return 'Register and use http://localhost:8080/auth/callback for this local server.';
  if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) return 'Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither.';
  return null;
}

function createApp(client, vault, options = {}) {
  const googleClient = options.googleClient || null;
  // The injected store keeps tests isolated; the running server always uses a vault.
  if (!vault) {
    const data = new Map();
    const key = (u, a) => JSON.stringify([u, a]);
    vault = { appendAudit: () => {}, getRules: () => ({ reserveCents: 0 }), listIncome: () => [], list: (u, a) => structuredClone(data.get(key(u, a)) || []), add: (u, a, item) => { const items = data.get(key(u, a)) || []; items.push(item); data.set(key(u, a), items); }, remove: (u, a, id) => { const items = data.get(key(u, a)) || []; const index = items.findIndex(item => item.id === id); if (index < 0) return false; items.splice(index, 1); return true; } };
  }
  const app = express();
  const refreshesInFlight = new Set();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (req.get('host') !== 'localhost:8080') return res.sendStatus(403);
    next();
  });
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
    next();
  });
  const sessionStore = new session.MemoryStore();
  app.use(session({ store: sessionStore, secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 30 * 60 * 1000 } }));
  app.use(express.json({ limit: '128kb' }));
  app.get('/api/version', (req, res) => res.json({ application: 'FlowShift', localVersion: 2 }));
  app.use(express.static(path.join(__dirname, 'static'), { index: 'index.html' }));

  const googleSignedIn = req => Boolean(req.session.google && req.session.google.expiresAt > Date.now());
  app.get('/auth/google', (req, res) => {
    if (!googleClient) return res.status(503).send('Google sign-in is not configured.');
    const state = generators.state(), nonce = generators.nonce(), verifier = generators.codeVerifier();
    req.session.googleOAuth = { state, nonce, verifier };
    req.session.save(err => {
      if (err) return res.status(500).send('Unable to start Google sign-in.');
      res.redirect(googleClient.authorizationUrl({ scope: 'openid email profile', redirect_uri: GOOGLE_REDIRECT, response_type: 'code', state, nonce, code_challenge: generators.codeChallenge(verifier), code_challenge_method: 'S256' }));
    });
  });
  app.get('/auth/google/callback', async (req, res) => {
    const pending = req.session.googleOAuth;
    if (!googleClient || !pending) return res.status(400).send('Google sign-in session expired. Start again.');
    delete req.session.googleOAuth;
    try {
      const tokens = await googleClient.callback(GOOGLE_REDIRECT, googleClient.callbackParams(req), { state: pending.state, nonce: pending.nonce, code_verifier: pending.verifier });
      const claims = tokens.claims();
      if (!claims.sub || !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= Date.now()) throw new Error('Invalid identity');
      req.session.regenerate(err => {
        if (err) return res.status(500).send('Unable to establish session.');
        req.session.google = { sub: claims.sub, name: typeof claims.name === 'string' ? claims.name.slice(0, 120) : '', expiresAt: Math.min(claims.exp * 1000, Date.now() + 30 * 60 * 1000) };
        req.session.appCsrf = crypto.randomBytes(32).toString('hex');
        res.redirect('/');
      });
    } catch (_) { res.status(401).send('Google sign-in was denied or could not be verified. Start again.'); }
  });
  app.post('/auth/signout', (req, res) => {
    if (!googleSignedIn(req) || req.get('origin') !== ORIGIN || req.get('x-csrf-token') !== req.session.appCsrf) return res.sendStatus(403);
    req.session.destroy(() => { res.clearCookie('connect.sid'); res.sendStatus(204); });
  });
  app.use(['/auth/login', '/auth/callback', '/api/accounts'], (req, res, next) => {
    if (googleClient && !googleSignedIn(req)) return res.status(401).json({ error: 'Sign in with Google first.' });
    next();
  });

  app.get('/auth/login', (req, res) => {
    const state = generators.state(), nonce = generators.nonce(), verifier = generators.codeVerifier();
    req.session.oauth = { state, nonce, verifier };
    req.session.save(err => {
      if (err) return res.status(500).send('Unable to start sign-in.');
      res.redirect(client.authorizationUrl({ scope: SCOPES, redirect_uri: REDIRECT, response_type: 'code', state, nonce,
        code_challenge: generators.codeChallenge(verifier), code_challenge_method: 'S256' }));
    });
  });
  app.get('/auth/callback', async (req, res) => {
    const pending = req.session.oauth;
    if (!pending) return res.status(400).send('Sign-in session expired. Start again.');
    delete req.session.oauth;
    try {
      const tokens = await client.callback(REDIRECT, client.callbackParams(req), { state: pending.state, nonce: pending.nonce, code_verifier: pending.verifier });
      const claims = tokens.claims();
      if (!claims.sub || !tokens.access_token || !tokens.expires_at) throw new Error('Incomplete token response');
      const google = req.session.google, appCsrf = req.session.appCsrf;
      req.session.regenerate(err => {
        if (err) return res.status(500).send('Unable to establish session.');
        if (google) { req.session.google = google; req.session.appCsrf = appCsrf; }
        req.session.auth = { userId: claims.sub, accessToken: tokens.access_token, expiresAt: tokens.expires_at, csrf: crypto.randomBytes(32).toString('hex') };
        res.redirect('/');
      });
    } catch (error) { res.status(401).send(bannoSignInError(error)); }
  });
  app.get('/api/session', (req, res) => {
    const auth = req.session.auth;
    const signedIn = googleSignedIn(req);
    const identity = { googleConfigured: Boolean(googleClient), signedIn, name: signedIn ? req.session.google.name : '', appCsrf: signedIn ? req.session.appCsrf : undefined };
    if (!auth || auth.expiresAt * 1000 <= Date.now() || (googleClient && !signedIn)) return res.json({ connected: false, build: 3, ...identity });
    res.json({ connected: true, csrf: auth.csrf, build: 3, ...identity, expiresAt: Math.min(auth.expiresAt * 1000, req.session.cookie.expires?.getTime() || auth.expiresAt * 1000, signedIn ? req.session.google.expiresAt : Infinity) });
  });
  app.post('/auth/logout', (req, res) => {
    const auth = req.session.auth;
    if (!auth || req.get('origin') !== ORIGIN || req.get('x-csrf-token') !== auth.csrf) return res.sendStatus(403);
    if (googleSignedIn(req)) { delete req.session.auth; return req.session.save(() => res.sendStatus(204)); }
    req.session.destroy(() => { res.clearCookie('connect.sid'); res.sendStatus(204); });
  });
  app.get('/api/accounts', async (req, res) => {
    const auth = req.session.auth;
    if (!auth || auth.expiresAt * 1000 <= Date.now()) return res.status(401).json({ error: 'Session expired. Sign in again.' });
    try {
      const url = `${ENVIRONMENT}/a/consumer/api/v0/users/${encodeURIComponent(auth.userId)}/accounts`;
      const upstream = await fetch(url, { headers: { Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (!upstream.ok) return res.status(upstream.status === 401 || upstream.status === 403 ? 403 : 502).json({ error: 'Banno could not provide accounts. Check consent and granted scopes.' });
      const data = await upstream.json();
      if (!Array.isArray(data.accounts)) throw new Error('Unexpected response');
      // The IDs are used only to authorize subsequent read requests in this session.
      auth.accountIds = data.accounts.map(a => a.id).filter(id => typeof id === 'string');
      res.json({ accounts: data.accounts.filter(a => typeof a.id === 'string').map(a => {
        let availableBalance = null;
        try { parseCents(a.availableBalance); availableBalance = a.availableBalance; } catch (_) { /* Do not infer missing or malformed balances. */ }
        return { id: a.id, name: a.name || 'Account', type: a.accountType || 'Unknown', subtype: a.accountSubType || null, fetchedDate: a.fetchedDate || null, availableBalance };
      }) });
    } catch (_) { res.status(502).json({ error: 'Unable to read accounts from Banno. Try again.' }); }
  });
  async function authorizeAccount(req, res, next) {
    const auth = req.session.auth;
    if (!auth || auth.expiresAt * 1000 <= Date.now()) return res.status(401).json({ error: 'Session expired. Sign in again.' });
    if (!Array.isArray(auth.accountIds) || !auth.accountIds.includes(req.params.accountId)) return res.sendStatus(404);
    if (req.method !== 'GET' && (req.get('origin') !== ORIGIN || req.get('x-csrf-token') !== auth.csrf)) return res.sendStatus(403);
    // Recheck the selected account and token before accessing local financial state.
    try {
      const url = `${ENVIRONMENT}/a/consumer/api/v0/users/${encodeURIComponent(auth.userId)}/accounts`;
      const upstream = await fetch(url, { headers: { Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (!upstream.ok) return res.status(upstream.status === 401 || upstream.status === 403 ? 403 : 503).json({ error: 'Unable to verify account access. Reconnect and try again.' });
      const data = await upstream.json();
      if (!Array.isArray(data.accounts)) throw new Error('Invalid response');
      const account = data.accounts.find(item => item.id === req.params.accountId);
      if (!account) return res.sendStatus(404);
      req.bankAccount = account;
      next();
    } catch (_) { res.status(503).json({ error: 'Unable to verify account access. Try again.' }); }
  }
  app.post('/api/accounts/:accountId/refresh', authorizeAccount, async (req, res) => {
    const auth = req.session.auth, userId = auth.userId;
    if (refreshesInFlight.has(userId)) return res.status(409).json({ error: 'A refresh is already in progress.' });
    if (auth.lastRefreshAt && Date.now() - auth.lastRefreshAt < 30000) return res.status(429).json({ error: 'Please wait before requesting another refresh.' });
    refreshesInFlight.add(userId);
    try {
      auth.lastRefreshAt = Date.now();
      await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
      const base = `${ENVIRONMENT}/a/consumer/api/v0/users/${encodeURIComponent(userId)}`;
      const headers = { Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json' };
      const started = await fetch(`${base}/fetch`, { method: 'PUT', headers, signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (!started.ok) return res.status(started.status === 401 || started.status === 403 ? 403 : 502).json({ error: 'Banno could not start a refresh.' });
      const task = await started.json();
      if (typeof task.taskId !== 'string' || !task.taskId || task.taskId.length > 128) throw new Error('Invalid task');
      let version = 0;
      for (let i = 0; i < 4; i++) {
        const eventResponse = await fetch(`${base}/tasks/${encodeURIComponent(task.taskId)}?sinceVersion=${version}`, { headers, signal: AbortSignal.timeout(10000), redirect: 'error' });
        if (!eventResponse.ok) throw new Error('Task unavailable');
        const payload = await eventResponse.json();
        if (!Array.isArray(payload.events) || !Number.isSafeInteger(payload.version) || payload.version < version) throw new Error('Invalid task response');
        if (payload.events.some(event => event.type === 'TaskEnded')) return res.json({ state: 'ended', note: 'The Banno refresh task ended. Check each account’s fetched timestamp; task completion does not guarantee success.' });
        version = payload.version;
      }
      return res.json({ state: 'pending', note: 'The Banno refresh is still pending. Account data may remain stale.' });
    } catch (_) { return res.status(502).json({ error: 'Unable to verify refresh completion; account data may remain stale.' }); }
    finally { refreshesInFlight.delete(userId); }
  });
  function assessSafety(account, userId, accountId) {
    // Provider balance semantics, lineage, and forecast coverage are not yet
    // verified. No client-provided assertion may override these gates.
    let availableCents = null;
    try { availableCents = parseCents(account.availableBalance); } catch (_) { /* no assumption */ }
    const rules = vault.getRules(userId, accountId);
    return safeToSpend({ snapshot: { currency: account.currency || null, accountType: account.accountType, accountSubType: account.accountSubType, permissionVerified: true, excludesCredit: false, pendingReconciled: false, availableCents, asOf: account.fetchedDate }, now: Date.now(), reserveCents: rules.reserveCents, conservativeCheckpoints: [], completeness: {} });
  }
  const safetyGate = options.safetyGate || assessSafety;
  // A healthy account alone cannot validate a particular plan's payees, dates,
  // rails, fees, dependencies and joint cash constraints. No trusted validator
  // is connected yet, so plan-level approval must fail closed.
  const planSafetyGate = options.planSafetyGate || (() => ({ status: 'unavailable' }));
  function planIsReady(req) {
    const user = req.session.auth.userId, account = req.params.accountId;
    const plan = vault.listPlans(user, account).find(item => item.id === req.params.planId);
    return !!plan && safetyGate(req.bankAccount, user, account).status === 'available' && planSafetyGate(plan, req.bankAccount, user, account).status === 'available';
  }
  app.get('/api/accounts/:accountId/safety', authorizeAccount, (req, res) => {
    res.json(safetyGate(req.bankAccount, req.session.auth.userId, req.params.accountId));
  });
  app.get('/api/accounts/:accountId/rules', authorizeAccount, (req, res) => {
    res.json({ rules: vault.getRules(req.session.auth.userId, req.params.accountId), mode: 'preview' });
  });
  app.put('/api/accounts/:accountId/rules', authorizeAccount, (req, res) => {
    const { version, reserveCents, approvalCeilingCents, aggregateCeilingCents, instantOnlyWhenCheaper } = req.body || {};
    if (![version, reserveCents, approvalCeilingCents, aggregateCeilingCents].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 1000000000000) || typeof instantOnlyWhenCheaper !== 'boolean') return res.status(400).json({ error: 'Invalid rules.' });
    try {
      const rules = vault.saveRules(req.session.auth.userId, req.params.accountId, { reserveCents, approvalCeilingCents, aggregateCeilingCents, instantOnlyWhenCheaper }, version);
      res.json({ rules, mode: 'preview' });
    } catch (error) { res.status(error.message === 'Rule version conflict.' ? 409 : 500).json({ error: error.message === 'Rule version conflict.' ? 'Rules changed. Reload before saving.' : 'Unable to save rules.' }); }
  });
  app.get('/api/accounts/:accountId/audit', authorizeAccount, (req, res) => {
    res.json({ events: vault.listAudit(req.session.auth.userId, req.params.accountId), mode: 'sandbox' });
  });
  app.get('/api/accounts/:accountId/assistant', authorizeAccount, (req, res) => {
    const user = req.session.auth.userId, account = req.params.accountId;
    const last = vault.listAudit(user, account).findLast(item => item.type === 'forecast.previewed');
    const current = vault.sourceVersion(user, account);
    const draftAge = Date.now() - Date.parse(last?.at || '');
    res.json({ settings: vault.getAssistant(user, account), insights: vault.listInsights(user, account).map(item => ({ ...item, stale: item.sourceVersion !== current || item.forecastDigest !== last?.detail?.digest || !Number.isFinite(draftAge) || draftAge < -60000 || draftAge > 86400000 })) });
  });
  app.put('/api/accounts/:accountId/assistant', authorizeAccount, (req, res) => {
    if (typeof req.body?.enabled !== 'boolean' || (req.body.chimeEnabled !== undefined && typeof req.body.chimeEnabled !== 'boolean')) return res.status(400).json({ error: 'Choose valid assistant settings.' });
    try { res.json({ settings: vault.setAssistant(req.session.auth.userId, req.params.accountId, req.body.enabled, req.body.chimeEnabled ?? true) }); }
    catch (_) { res.status(500).json({ error: 'Could not save assistant settings.' }); }
  });
  function scanAssistantDraft(user, account) {
    if (!vault.getAssistant(user, account).enabled) return { httpStatus: 409, error: 'Enable automatic checks first.' };
    const last = vault.listAudit(user, account).findLast(item => item.type === 'forecast.previewed');
    const age = Date.now() - Date.parse(last?.at || '');
    if (!last?.detail?.inputs || last.detail.sourceVersion !== vault.sourceVersion(user, account) || !Number.isFinite(age) || age < -60000 || age > 86400000) return { created: false, status: 'forecast_needed', message: 'Calculate a fresh draft forecast to enable checks.' };
    try {
      const { inputs, digest } = last.detail, rules = vault.getRules(user, account);
      const result = evaluateDraft({ inputs, obligations: vault.list(user, account), reserveCents: rules.reserveCents });
      const previous = vault.getAssistantObservation(user, account);
      const improved = !result.needsAttention && previous?.needsAttention === true && previous.forecastDigest !== digest;
      const observation = { forecastDigest: digest, needsAttention: result.needsAttention, minimumCents: result.minimumCents };
      if (!result.needsAttention && !improved) {
        if (!previous || previous.forecastDigest !== digest) vault.setAssistantObservation(user, account, observation);
        return { created: false, status: 'no_risk', message: 'No reserve or payroll gap found in the last draft. It does not establish financial safety.' };
      }
      const risk = result.payrollRisk, kind = improved ? 'improved' : risk ? 'payroll' : 'reserve';
      const id = crypto.createHash('sha256').update(JSON.stringify({ digest, sourceVersion: last.detail.sourceVersion, kind })).digest('hex');
      const insight = { id, kind, status: 'pending', createdAt: new Date().toISOString(), sourceVersion: last.detail.sourceVersion, forecastDigest: digest,
        title: improved ? 'Your updated draft has improved' : risk ? 'Draft payroll funding needs review' : 'Draft reserve gap needs review',
        detail: improved ? 'The latest draft no longer shows the earlier payroll or reserve gap. The inputs may have changed; this does not guarantee funding.' : risk ? `Payroll on ${risk.date} may face a shortfall or reserve gap in your last draft.` : 'Your last draft falls below your entered reserve target.',
        proposal: result.proposal, draftOpeningCents: inputs.openingCents, draftStartDate: inputs.startDate,
        recommendation: result.proposal ? `A permitted timing change may improve the draft low point. Review the comparison. Dates, fees, eligibility and income are not verified.` : improved ? 'Review the updated forecast and confirm the underlying inputs.' : 'Review the forecast and compare an expense timing change if you can safely move it. Payment dates, fees and eligibility are unverified.' };
      const created = vault.addInsight(user, account, insight);
      if (!previous || previous.forecastDigest !== digest) vault.setAssistantObservation(user, account, observation);
      return { created, kind, status: improved ? 'draft_improved' : 'risk_found', message: 'Draft insight is ready for review. No bank action was taken.' };
    } catch (_) { return { httpStatus: 500, error: 'Could not check the draft forecast.' }; }
  }
  app.locals.runAssistantChecks = () => checkAssistantSessions({
    store: sessionStore, requireGoogle: Boolean(googleClient),
    isEnabled: (user, account) => vault.getAssistant(user, account).enabled,
    fetchAccounts: async auth => {
      const url = `${ENVIRONMENT}/a/consumer/api/v0/users/${encodeURIComponent(auth.userId)}/accounts`;
      const response = await fetch(url, { headers: { Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (!response.ok) throw new Error('Account access unavailable');
      const data = await response.json(); if (!Array.isArray(data.accounts)) throw new Error('Invalid account response');
      return data.accounts.map(item => item.id).filter(id => typeof id === 'string');
    },
    scan: scanAssistantDraft,
    notify: options.notifyAssistant || ((result, user, account) => {
      if (process.platform !== 'darwin') return;
      const title = result.kind === 'improved' ? 'Your FlowShift draft has changed.' : 'A FlowShift draft insight needs review.';
      const sound = vault.getAssistant(user, account).chimeEnabled ? ' sound name "Glass"' : '';
      const child = spawn('/usr/bin/osascript', ['-e', `display notification "${title}" with title "FlowShift"${sound}`], { detached: true, stdio: 'ignore' });
      child.on('error', () => {}); child.unref();
    })
  });
  app.post('/api/accounts/:accountId/assistant/scan', authorizeAccount, (req, res) => {
    const result = scanAssistantDraft(req.session.auth.userId, req.params.accountId);
    res.status(result.httpStatus || 200).json(result);
  });
  app.post('/api/accounts/:accountId/assistant/insights/:insightId/respond', authorizeAccount, (req, res) => {
    if (!['approved_review', 'denied'].includes(req.body?.decision)) return res.status(400).json({ error: 'Choose approve review or deny.' });
    const user = req.session.auth.userId, account = req.params.accountId, insight = vault.listInsights(user, account).find(item => item.id === req.params.insightId);
    if (!insight) return res.sendStatus(404);
    const last = vault.listAudit(user, account).findLast(item => item.type === 'forecast.previewed');
    const age = Date.now() - Date.parse(last?.at || '');
    if (insight.sourceVersion !== vault.sourceVersion(user, account) || insight.forecastDigest !== last?.detail?.digest || !Number.isFinite(age) || age < -60000 || age > 86400000) return res.status(409).json({ error: 'This insight is out of date. Calculate a new forecast.' });
    try { const updated = vault.respondInsight(user, account, insight.id, req.body.decision); if (!updated) return res.status(409).json({ error: 'This insight was already reviewed.' }); res.json({ insight: updated, note: 'Review decision recorded; no bank action was authorized.' }); }
    catch (_) { res.status(500).json({ error: 'Could not record the decision.' }); }
  });
  app.get('/api/accounts/:accountId/obligations', authorizeAccount, (req, res) => {
    res.json({ obligations: vault.list(req.session.auth.userId, req.params.accountId) });
  });
  function parseObligation(body) {
    const { name, date, amount, cadence = 'once', category = 'other', managedExternally = false, latestMoveDate = '' } = body || {};
    if (!['payroll', 'supplier', 'rent', 'insurance', 'other'].includes(category) || typeof managedExternally !== 'boolean') throw new Error('Choose a valid expense category.');
    if (!CADENCES.includes(cadence)) throw new Error('Choose a supported repeat schedule.');
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Enter a name and valid date.');
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== date) throw new Error('Enter a valid date.');
    if (latestMoveDate !== '' && latestMoveDate !== null && typeof latestMoveDate !== 'string') throw new Error('Enter a valid latest flexible date.');
    if (latestMoveDate) {
      if (typeof latestMoveDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(latestMoveDate)) throw new Error('Enter a valid latest flexible date.');
      const latest = new Date(`${latestMoveDate}T00:00:00Z`);
      if (!Number.isFinite(latest.valueOf()) || latest.toISOString().slice(0, 10) !== latestMoveDate || latestMoveDate < date || cadence !== 'once' || category === 'payroll' || managedExternally) throw new Error('A flexible date must be on or after a one-time expense you control; payroll and automatic debits cannot be moved.');
    }
    let amountCents;
    try { amountCents = parseCents(amount); } catch (_) { throw new Error('Enter an amount with at most two decimal places.'); }
    if (amountCents <= 0) throw new Error('Enter an amount greater than zero.');
    return { name: name.trim(), date, amountCents, cadence, category, managedExternally, latestMoveDate: latestMoveDate || null, protected: category === 'payroll' || managedExternally };
  }
  app.post('/api/accounts/:accountId/obligations', authorizeAccount, (req, res) => {
    let values;
    try { values = parseObligation(req.body); } catch (error) { return res.status(400).json({ error: error.message }); }
    const obligation = { id: crypto.randomUUID(), ...values };
    try { vault.add(req.session.auth.userId, req.params.accountId, obligation); }
    catch (_) { return res.status(500).json({ error: 'Could not save this expense locally.' }); }
    res.status(201).json({ obligation });
  });
  app.put('/api/accounts/:accountId/obligations/:id', authorizeAccount, (req, res) => {
    let values;
    try { values = parseObligation(req.body); } catch (error) { return res.status(400).json({ error: error.message }); }
    try { const obligation = vault.update(req.session.auth.userId, req.params.accountId, req.params.id, values); if (!obligation) return res.sendStatus(404); res.json({ obligation }); }
    catch (_) { res.status(500).json({ error: 'Could not update this expense locally.' }); }
  });
  app.delete('/api/accounts/:accountId/obligations/:id', authorizeAccount, (req, res) => {
    try { if (!vault.remove(req.session.auth.userId, req.params.accountId, req.params.id)) return res.sendStatus(404); }
    catch (_) { return res.status(500).json({ error: 'Could not remove this expense locally.' }); }
    res.sendStatus(204);
  });
  app.get('/api/accounts/:accountId/income', authorizeAccount, (req, res) => {
    res.json({ income: vault.listIncome(req.session.auth.userId, req.params.accountId) });
  });
  app.post('/api/accounts/:accountId/income', authorizeAccount, (req, res) => {
    let values;
    try { const { name, date, amountCents, cadence } = parseObligation(req.body); values = { name, date, amountCents, cadence }; }
    catch (error) { return res.status(400).json({ error: error.message }); }
    const income = { id: crypto.randomUUID(), ...values };
    try { vault.addIncome(req.session.auth.userId, req.params.accountId, income); }
    catch (_) { return res.status(500).json({ error: 'Could not save this income locally.' }); }
    res.status(201).json({ income });
  });
  app.delete('/api/accounts/:accountId/income/:id', authorizeAccount, (req, res) => {
    try { if (!vault.removeIncome(req.session.auth.userId, req.params.accountId, req.params.id)) return res.sendStatus(404); }
    catch (_) { return res.status(500).json({ error: 'Could not remove this income locally.' }); }
    res.sendStatus(204);
  });
  function incomeEvents(user, account, startDate, endDate) {
    return (vault.listIncome?.(user, account) || []).flatMap(income => occurrences(income, startDate, endDate).map(date => ({ id: `income:${income.id}:${date}`, date, amountCents: income.amountCents, confirmed: true })));
  }
  app.post('/api/accounts/:accountId/forecast-preview', authorizeAccount, (req, res) => {
    const { openingBalance, startDate } = req.body || {};
    let openingCents;
    try { openingCents = parseCents(openingBalance); } catch (_) { return res.status(400).json({ error: 'Enter a valid opening balance.' }); }
    if (typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return res.status(400).json({ error: 'Enter a valid starting date.' });
    const start = new Date(`${startDate}T00:00:00Z`);
    if (Number.isNaN(start.valueOf()) || start.toISOString().slice(0, 10) !== startDate) return res.status(400).json({ error: 'Enter a valid starting date.' });
    const end = new Date(start.valueOf() + 13 * 86400000);
    if (end.getUTCFullYear() > 9999) return res.status(400).json({ error: 'Starting date is out of range.' });
    const endDate = end.toISOString().slice(0, 10);
    try {
      const obligations = vault.list(req.session.auth.userId, req.params.accountId);
      const events = obligations.flatMap(obligation => occurrences(obligation, startDate, endDate).map(date => ({ id: `${obligation.id}:${date}`, date, amountCents: -obligation.amountCents, category: obligation.category || 'other', confirmed: true })));
      events.push(...incomeEvents(req.session.auth.userId, req.params.accountId, startDate, endDate));
      const result = forecast({ openingCents, reserveCents: 0, startDate, events, inputsComplete: true });
      // Record a digest, not raw account amounts, before returning the draft.
      const user = req.session.auth.userId, account = req.params.accountId;
      const rules = vault.getRules(user, account);
      const payroll = payrollPreview(result.days, events, rules.reserveCents);
      const inputs = { openingCents, startDate, events, rulesVersion: rules.version || 0 };
      const digest = crypto.createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
      vault.appendAudit(user, account, 'forecast.previewed', { digest, sourceVersion: vault.sourceVersion?.(user, account) || null, model: 'deterministic-draft-v1', inputs, result: { days: result.days, minimumCents: result.minimumCents, payroll } });
      res.json({ days: result.days, minimumCents: result.minimumCents, eventCount: events.length, payroll });
    } catch (_) { res.status(400).json({ error: 'Could not calculate this draft. Check your inputs.' }); }
  });
  app.post('/api/accounts/:accountId/scenario-preview', authorizeAccount, (req, res) => {
    const { openingBalance, startDate, obligationId, newDate } = req.body || {};
    let openingCents;
    try { openingCents = parseCents(openingBalance); } catch (_) { return res.status(400).json({ error: 'Enter a valid opening balance.' }); }
    const isDate = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d = new Date(`${value}T00:00:00Z`); return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === value; };
    if (!isDate(startDate) || !isDate(newDate) || typeof obligationId !== 'string') return res.status(400).json({ error: 'Choose valid dates and an expense.' });
    const start = new Date(`${startDate}T00:00:00Z`), end = new Date(start.valueOf() + 13 * 86400000);
    if (end.getUTCFullYear() > 9999) return res.status(400).json({ error: 'Start date is out of range.' });
    const endDate = end.toISOString().slice(0, 10);
    if (newDate < startDate || newDate > endDate) return res.status(400).json({ error: 'Choose a date within the 14-day window.' });
    try {
      const obligations = vault.list(req.session.auth.userId, req.params.accountId), chosen = obligations.find(item => item.id === obligationId);
      if (!chosen || chosen.category === 'payroll' || chosen.managedExternally) return res.status(400).json({ error: 'Choose an expense you control; payroll and external auto-debits cannot be moved.' });
      const events = obligations.flatMap(obligation => occurrences(obligation, startDate, endDate).map(date => ({ id: `${obligation.id}:${date}`, date, amountCents: -obligation.amountCents, confirmed: true })));
      events.push(...incomeEvents(req.session.auth.userId, req.params.accountId, startDate, endDate));
      const occurrence = events.find(event => event.id.startsWith(`${chosen.id}:`));
      if (!occurrence) return res.status(400).json({ error: 'This expense has no occurrence in the selected window.' });
      const changed = events.map(event => event.id === occurrence.id ? { ...event, date: newDate } : event);
      const baseline = forecast({ openingCents, reserveCents: 0, startDate, events, inputsComplete: true });
      const scenario = forecast({ openingCents, reserveCents: 0, startDate, events: changed, inputsComplete: true });
      const user = req.session.auth.userId, account = req.params.accountId, sourceVersion = vault.sourceVersion(user, account);
      let simulation = null;
      if (req.body.prepareSimulation === true) {
        if (req.body.expectedSourceVersion !== sourceVersion) return res.status(409).json({ error: 'Expenses, income or rules changed. Compare again before preparing the simulation.' });
        if (newDate === occurrence.date) return res.status(400).json({ error: 'Choose a different date for the simulation.' });
        const plan = { kind: 'what-if-simulation-only', sourceVersion, expiresAt: Date.now() + 10 * 60 * 1000,
          comparison: { openingCents, startDate, originalDate: occurrence.date, newDate, baselineMinimumCents: baseline.minimumCents, scenarioMinimumCents: scenario.minimumCents },
          actions: [{ id: crypto.randomUUID(), obligationId: occurrence.id, name: chosen.name, date: newDate, amountCents: chosen.amountCents, feeCents: 0, dependsOn: [] }] };
        simulation = vault.savePlan(user, account, plan);
      }
      const digest = crypto.createHash('sha256').update(JSON.stringify({ openingCents, startDate, events, obligationId, newDate })).digest('hex');
      vault.appendAudit(req.session.auth.userId, req.params.accountId, 'scenario.previewed', { digest, model: 'deterministic-draft-v1', inputs: { openingCents, startDate, events, obligationId, newDate }, result: { baselineMinimumCents: baseline.minimumCents, scenarioMinimumCents: scenario.minimumCents } });
      res.json({ mode: 'draft', sourceVersion, simulation, originalDate: occurrence.date, newDate, baseline: { days: baseline.days, minimumCents: baseline.minimumCents }, scenario: { days: scenario.days, minimumCents: scenario.minimumCents }, differenceCents: scenario.minimumCents - baseline.minimumCents, explanation: explainScenario({ originalDate: occurrence.date, newDate, baselineMinimumCents: baseline.minimumCents, scenarioMinimumCents: scenario.minimumCents }), note: 'Draft only; timing and fees are not verified and no payment is scheduled.' });
    } catch (_) { res.status(400).json({ error: 'Unable to compare this draft.' }); }
  });
  app.post('/api/accounts/:accountId/timing-suggestion', authorizeAccount, (req, res) => {
    const { openingBalance, startDate, obligationId, latestDate } = req.body || {};
    const validDate = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d = new Date(`${value}T00:00:00Z`); return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === value; };
    let openingCents;
    try { openingCents = parseCents(openingBalance); } catch (_) { return res.status(400).json({ error: 'Enter a valid opening balance.' }); }
    if (!validDate(startDate) || !validDate(latestDate) || typeof obligationId !== 'string') return res.status(400).json({ error: 'Choose a start date, expense, and latest acceptable date.' });
    const start = Date.parse(`${startDate}T00:00:00Z`), end = new Date(start + 13 * 86400000);
    if (end.getUTCFullYear() > 9999 || latestDate < startDate || latestDate > end.toISOString().slice(0, 10)) return res.status(400).json({ error: 'Latest acceptable date must be within the 14-day window.' });
    try {
      const user = req.session.auth.userId, account = req.params.accountId, endDate = end.toISOString().slice(0, 10);
      const obligations = vault.list(user, account), chosen = obligations.find(item => item.id === obligationId);
      if (!chosen || chosen.category === 'payroll' || chosen.managedExternally) return res.status(400).json({ error: 'Choose an expense you control; payroll and automatic debits cannot be moved.' });
      const events = obligations.flatMap(item => occurrences(item, startDate, endDate).map(date => ({ id: `${item.id}:${date}`, date, amountCents: -item.amountCents, confirmed: true })));
      events.push(...incomeEvents(user, account, startDate, endDate));
      const original = events.find(event => event.id.startsWith(`${chosen.id}:`));
      if (!original || latestDate < original.date) return res.status(400).json({ error: 'Choose a latest date on or after the expense date within this forecast.' });
      let best = null;
      for (let time = Date.parse(`${original.date}T00:00:00Z`); time <= Date.parse(`${latestDate}T00:00:00Z`); time += 86400000) {
        const date = new Date(time).toISOString().slice(0, 10), changed = events.map(event => event.id === original.id ? { ...event, date } : event);
        const result = forecast({ openingCents, reserveCents: 0, startDate, events: changed, inputsComplete: true });
        if (!best || result.minimumCents > best.minimumCents) best = { date, minimumCents: result.minimumCents };
      }
      const baseline = forecast({ openingCents, reserveCents: 0, startDate, events, inputsComplete: true });
      vault.appendAudit(user, account, 'timing.suggested', { originalDate: original.date, latestDate, suggestedDate: best.date, baselineMinimumCents: baseline.minimumCents, suggestedMinimumCents: best.minimumCents });
      res.json({ mode: 'draft', originalDate: original.date, latestDate, suggestedDate: best.date, baselineMinimumCents: baseline.minimumCents, suggestedMinimumCents: best.minimumCents, note: 'User-entered flexibility only. Fees, due dates and payment eligibility are not verified; this does not schedule a payment.' });
    } catch (_) { res.status(400).json({ error: 'Unable to suggest timing from the entered information.' }); }
  });
  async function readHistory(auth, accountId) {
    const today = new Date().toISOString().slice(0, 10);
    const since = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86400000).toISOString();
    const transactions = [];
    for (let offset = 0; offset < 5000; offset += 100) {
      const url = new URL(`${ENVIRONMENT}/a/consumer/api/v0/users/${encodeURIComponent(auth.userId)}/accounts/${encodeURIComponent(accountId)}/transactions`);
      url.searchParams.set('offset', String(offset)); url.searchParams.set('limit', '100'); url.searchParams.set('since', since);
      const upstream = await fetch(url.toString(), { headers: { Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (upstream.status === 401 || upstream.status === 403) { const error = new Error('Access denied'); error.status = 403; throw error; }
      if (!upstream.ok) throw new Error('Transaction page unavailable');
      const data = await upstream.json();
      if (!Array.isArray(data.transactions) || data.transactions.length > 100) throw new Error('Invalid transaction page');
      transactions.push(...data.transactions);
      if (data.transactions.length < 100) return { transactions, since, today };
    }
    throw new Error('History exceeds configured limit');
  }
  app.get('/api/accounts/:accountId/data-quality', authorizeAccount, async (req, res) => {
    try {
      const history = await readHistory(req.session.auth, req.params.accountId);
      const normalized = normalizeTransactions(history.transactions, req.params.accountId);
      const issues = [...normalized.issues, 'history_coverage_unverified', 'cross_id_lineage_unverified', 'pagination_consistency_unverified'];
      res.json({ eventCount: normalized.events.length, pendingCount: normalized.events.filter(event => event.status === 'pending').length, issues: [...new Set(issues)], decisionReady: false, since: history.since });
    } catch (error) { res.status(error.status || 502).json({ error: 'Transaction history could not be completely read; data quality remains unverified.' }); }
  });
  app.get('/api/accounts/:accountId/recurrence-suggestions', authorizeAccount, async (req, res) => {
    try {
      const history = await readHistory(req.session.auth, req.params.accountId);
      const normalized = normalizeTransactions(history.transactions, req.params.accountId);
      if (normalized.issues.includes('conflicting_duplicate') || normalized.issues.includes('status_regression')) return res.status(409).json({ error: 'Conflicting transactions prevent reliable suggestions.' });
      res.json({ suggestions: suggestRecurring(history.transactions.slice().sort((a, b) => (Date.parse(b?.lastUpdated || '') || 0) - (Date.parse(a?.lastUpdated || '') || 0)), history.today), since: history.since, asOfDateUTC: history.today, historyComplete: false, note: 'Suggestions need owner confirmation; bank history coverage and cross-ID lineage are not verified.' });
    } catch (error) { res.status(error.status || 502).json({ error: 'Transaction history could not be completely read; no suggestions were generated.' }); }
  });
  app.post('/api/accounts/:accountId/optimization-preview', authorizeAccount, async (req, res) => {
    try {
      const result = await optimizeDraft(req.body);
      const digest = crypto.createHash('sha256').update(JSON.stringify(req.body)).digest('hex');
      vault.appendAudit(req.session.auth.userId, req.params.accountId, 'optimization.previewed', { digest, inputs: req.body, result });
      res.json({ ...result, mode: 'draft', approvalReady: false, disclaimer: 'Candidate eligibility, timing, fees, and source data have not been verified for execution.' });
    } catch (_) { res.status(400).json({ error: 'Unable to optimize this draft. Check inputs and local optimizer setup.' }); }
  });
  // These endpoints create hypothetical local simulations only. No network payment adapter exists.
  app.get('/api/accounts/:accountId/simulations', authorizeAccount, (req, res) => {
    const user = req.session.auth.userId, account = req.params.accountId;
    const accountReady = safetyGate(req.bankAccount, user, account).status === 'available';
    const plans = vault.listPlans(user, account).map(plan => ({ ...plan, approvalReady: accountReady && planSafetyGate(plan, req.bankAccount, user, account).status === 'available' }));
    res.json({ mode: 'simulation', plans });
  });
  app.post('/api/accounts/:accountId/simulations', authorizeAccount, (req, res) => {
    const { startDate } = req.body || {};
    if (typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return res.status(400).json({ error: 'Enter a valid start date.' });
    const start = new Date(`${startDate}T00:00:00Z`);
    if (!Number.isFinite(start.valueOf()) || start.toISOString().slice(0, 10) !== startDate) return res.status(400).json({ error: 'Enter a valid start date.' });
    const end = new Date(start.valueOf() + 13 * 86400000);
    if (end.getUTCFullYear() > 9999) return res.status(400).json({ error: 'Start date is out of range.' });
    try {
      const user = req.session.auth.userId, account = req.params.accountId;
      const actions = vault.list(user, account).filter(obligation => !obligation.managedExternally && obligation.category !== 'payroll').flatMap(obligation => occurrences(obligation, startDate, end.toISOString().slice(0, 10)).map(date => ({ id: crypto.randomUUID(), obligationId: `${obligation.id}:${date}`, name: obligation.name, date, amountCents: obligation.amountCents, feeCents: 0, dependsOn: [] })));
      if (!actions.length || actions.length > 100) return res.status(400).json({ error: 'Add between 1 and 100 eligible expenses in the selected 14-day window. Payroll and external auto-debits are excluded.' });
      const plan = { sourceVersion: vault.sourceVersion(user, account), expiresAt: Date.now() + 10 * 60 * 1000, actions, kind: 'hypothetical-expense-preview' };
      const record = vault.savePlan(user, account, plan);
      res.status(201).json({ mode: 'simulation', plan: record, note: 'Hypothetical local simulation; no payment is initiated and financial safety has not been verified.' });
    } catch (_) { res.status(500).json({ error: 'Could not create simulation.' }); }
  });
  app.post('/api/accounts/:accountId/simulations/:planId/approve', authorizeAccount, (req, res) => {
    if (typeof req.body?.planHash !== 'string') return res.status(400).json({ error: 'Review the exact plan first.' });
    if (!planIsReady(req)) return res.status(409).json({ error: 'Approval requires verified bank, forecast, and plan inputs.' });
    try { const plan = vault.approvePlan(req.session.auth.userId, req.params.accountId, req.params.planId, req.body.planHash, Date.now()); res.json({ mode: 'simulation', plan }); }
    catch (error) { res.status(409).json({ error: error.message }); }
  });
  // Separate from verified-plan approval: this records a fictional outcome only.
  app.post('/api/accounts/:accountId/simulations/:planId/demo-approve', authorizeAccount, (req, res) => {
    if (req.body?.confirmSimulation !== true || typeof req.body?.planHash !== 'string') return res.status(400).json({ error: 'Confirm the simulation and review the exact plan.' });
    const user = req.session.auth.userId, account = req.params.accountId;
    const record = vault.listPlans(user, account).find(item => item.id === req.params.planId);
    if (!record || record.plan.kind !== 'what-if-simulation-only') return res.sendStatus(404);
    try { const plan = vault.approvePlan(user, account, record.id, req.body.planHash, Date.now()); res.json({ mode: 'simulation', plan, note: 'Simulation only. No bank instruction or payment was sent.' }); }
    catch (error) { res.status(409).json({ error: error.message }); }
  });
  app.post('/api/accounts/:accountId/simulations/:planId/demo-outcome', authorizeAccount, (req, res) => {
    if (req.body?.confirmSimulation !== true || !['settled', 'failed', 'unknown'].includes(req.body?.outcome) || typeof req.body?.actionId !== 'string') return res.status(400).json({ error: 'Choose and confirm a simulated outcome.' });
    const user = req.session.auth.userId, account = req.params.accountId;
    const record = vault.listPlans(user, account).find(item => item.id === req.params.planId);
    if (!record || record.plan.kind !== 'what-if-simulation-only') return res.sendStatus(404);
    try { const plan = vault.updateSimulation(user, account, record.id, req.body.actionId, req.body.outcome); res.json({ mode: 'simulation', plan, note: 'Simulation only. No bank instruction or payment was sent.' }); }
    catch (error) { res.status(409).json({ error: error.message }); }
  });
  app.post('/api/accounts/:accountId/simulations/:planId/actions/:actionId', authorizeAccount, (req, res) => {
    if (!['settled', 'failed', 'unknown', 'cancelled', 'reconcile_settled', 'reconcile_failed'].includes(req.body?.outcome)) return res.status(400).json({ error: 'Choose a valid simulated outcome.' });
    if (!['cancelled', 'reconcile_settled', 'reconcile_failed'].includes(req.body.outcome) && !planIsReady(req)) return res.status(409).json({ error: 'Simulation requires verified, fresh bank and forecast inputs.' });
    try { const plan = vault.updateSimulation(req.session.auth.userId, req.params.accountId, req.params.planId, req.params.actionId, req.body.outcome); res.json({ mode: 'simulation', plan }); }
    catch (error) { res.status(409).json({ error: error.message }); }
  });
  app.get('/api/accounts/:accountId/receipt', authorizeAccount, (req, res) => {
    const plans = vault.listPlans(req.session.auth.userId, req.params.accountId);
    res.json(summarizeReceipt(plans));
  });
  app.post('/api/accounts/:accountId/receipt.csv', authorizeAccount, (req, res) => {
    try {
      const user = req.session.auth.userId, account = req.params.accountId;
      const csv = receiptCsv(vault.listPlans(user, account));
      vault.appendAudit(user, account, 'receipt.exported', { mode: 'simulation' });
      res.set('Content-Disposition', 'attachment; filename="flowshift-simulations.csv"');
      res.type('text/csv').send(csv);
    } catch (_) { res.status(500).json({ error: 'Unable to export receipt.' }); }
  });
  app.get('/api/accounts/:accountId/transactions', async (req, res) => {
    const auth = req.session.auth;
    if (!auth || auth.expiresAt * 1000 <= Date.now()) return res.status(401).json({ error: 'Session expired. Sign in again.' });
    if (!Array.isArray(auth.accountIds) || !auth.accountIds.includes(req.params.accountId)) return res.sendStatus(404);
    try {
      const offsetText = req.query.offset === undefined ? '0' : req.query.offset;
      if (typeof offsetText !== 'string' || !/^(0|[1-9]\d{0,5})$/.test(offsetText)) return res.status(400).json({ error: 'Invalid transaction offset.' });
      const offset = Number(offsetText);
      const url = `${ENVIRONMENT}/a/consumer/api/v0/users/${encodeURIComponent(auth.userId)}/accounts/${encodeURIComponent(req.params.accountId)}/transactions?offset=${offset}&limit=100`;
      const upstream = await fetch(url, { headers: { Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (!upstream.ok) return res.status(upstream.status === 401 || upstream.status === 403 ? 403 : 502).json({ error: 'Banno could not provide transactions. Check transaction permissions and sign in again.' });
      const data = await upstream.json();
      if (!Array.isArray(data.transactions)) throw new Error('Unexpected response');
      res.json({ transactions: data.transactions.map(t => ({ id: typeof t.id === 'string' ? t.id : null, name: t.displayName || t.merchant?.name || 'Transaction', amount: typeof t.amount === 'string' ? t.amount : null, currency: t.currency || null, date: t.datePosted || t.date || null, status: t.pendingStatus || null })), offset, limit: 100, mayHaveMore: data.transactions.length === 100 });
    } catch (_) { res.status(502).json({ error: 'Unable to read transactions from Banno. Try again.' }); }
  });
  return app;
}

async function start() {
  const error = configError();
  if (error) throw new Error(error);
  const vault = createVault(path.join(__dirname, '.flowshift', 'vault.json'), process.env.FLOWSHIFT_DATA_PASSPHRASE);
  delete process.env.FLOWSHIFT_DATA_PASSPHRASE;
  const issuer = await Issuer.discover(`${ENVIRONMENT}/a/consumer/api/v0/oidc`);
  const client = new issuer.Client({ client_id: process.env.BANNO_CLIENT_ID, client_secret: process.env.BANNO_CLIENT_SECRET,
    redirect_uris: [REDIRECT], response_types: ['code'], token_endpoint_auth_method: 'client_secret_post', id_token_signed_response_alg: 'ES256' });
  let googleClient = null;
  if (process.env.GOOGLE_CLIENT_ID) {
    const googleIssuer = await Issuer.discover('https://accounts.google.com/.well-known/openid-configuration');
    googleClient = new googleIssuer.Client({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uris: [GOOGLE_REDIRECT], response_types: ['code'], token_endpoint_auth_method: 'client_secret_post' });
  }
  const app = createApp(client, vault, { googleClient });
  let workerRunning = false;
  const worker = setInterval(async () => { if (workerRunning) return; workerRunning = true; try { await app.locals.runAssistantChecks(); } catch (_) { /* Retry later without logging user information. */ } finally { workerRunning = false; } }, 5 * 60 * 1000);
  worker.unref();
  app.listen(8080, '127.0.0.1', () => console.log(`FlowShift local development: ${ORIGIN}`));
}
if (require.main === module) start().catch(err => { console.error(`Cannot start: ${err.message}`); process.exitCode = 1; });
module.exports = { createApp, configError, bannoSignInError, start };
