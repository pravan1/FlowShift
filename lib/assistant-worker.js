'use strict';

// Checks only accounts in unexpired sessions and revalidates bank access.
// It cannot initiate payments and does not persist OAuth tokens.
function isActive(session, now, requireGoogle) {
  const auth = session?.auth, cookieExpiry = Date.parse(session?.cookie?.expires || '');
  return Boolean(auth && typeof auth.userId === 'string' && typeof auth.accessToken === 'string' && Number.isFinite(auth.expiresAt) && auth.expiresAt * 1000 > now && Number.isFinite(cookieExpiry) && cookieExpiry > now && Array.isArray(auth.accountIds) && (!requireGoogle || (session.google && session.google.expiresAt > now)));
}
function allSessions(store) { return new Promise((resolve, reject) => store.all((error, items) => error ? reject(error) : resolve(items || {}))); }
function getSession(store, id) { return new Promise((resolve, reject) => store.get(id, (error, item) => error ? reject(error) : resolve(item))); }
async function checkAssistantSessions({ store, requireGoogle, fetchAccounts, isEnabled, scan, notify, now = () => Date.now() }) {
  const sessions = await allSessions(store), checked = new Set();
  for (const [sessionId, original] of Object.entries(sessions)) {
    if (!isActive(original, now(), requireGoogle)) continue;
    const auth = original.auth;
    const candidates = auth.accountIds.filter(id => typeof id === 'string' && isEnabled(auth.userId, id));
    if (!candidates.length) continue;
    let accounts;
    try { accounts = await fetchAccounts(auth); } catch (_) { continue; }
    if (!Array.isArray(accounts)) continue;
    const current = await getSession(store, sessionId);
    if (!isActive(current, now(), requireGoogle) || current.auth.userId !== auth.userId || current.auth.accessToken !== auth.accessToken) continue;
    for (const account of candidates) {
      const key = JSON.stringify([auth.userId, account]);
      if (checked.has(key) || !current.auth.accountIds.includes(account) || !accounts.includes(account)) continue;
      checked.add(key);
      try { const result = scan(auth.userId, account); if (result.created) notify(result, auth.userId, account); } catch (_) { /* Retry on a later check; never log financial data. */ }
    }
  }
}
module.exports = { isActive, checkAssistantSessions };
