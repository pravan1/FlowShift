'use strict';
const $ = selector => document.querySelector(selector);
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('.theme-toggle').forEach(button => { button.textContent = theme === 'dark' ? '☀ Light mode' : '☾ Dark mode'; button.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); });
  try { localStorage.setItem('flowshift-theme', theme); } catch (_) { /* Theme still works for this page. */ }
}
let savedTheme;
try { savedTheme = localStorage.getItem('flowshift-theme'); } catch (_) { /* Use system preference. */ }
setTheme(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
document.querySelectorAll('.theme-toggle').forEach(button => button.addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')));
function showWorkspace() { $('#sign-in-screen').hidden = true; $('.app').hidden = false; }
function showGoogleUnavailable() { const button = $('#google-login'); button.hidden = false; button.removeAttribute('href'); button.setAttribute('aria-disabled', 'true'); }
let csrfToken, selectedAccount, editingExpenseId = null, rulesVersion = 0, selectionVersion = 0, transactionVersion = 0, activeFilter = 'all', draftAlerts = [], lastFreshness, safetyReady = false, expiryTimer, reviewedScenario = null, assistantEnabled = false, assistantScanning = false, chimeEnabled = true, audioContext;
let connectionMode = 'connect';
let seenAssistantInsights = new Set();
let assistantComparisonRequested = false;
const assistantBadge = document.createElement('span');
assistantBadge.className = 'assistant-badge'; assistantBadge.hidden = true;
document.querySelector('[data-view="overview"]').append(assistantBadge);
function resetAssistantNotice() { seenAssistantInsights = new Set(); $('#assistant-popup').hidden = true; assistantBadge.hidden = true; }
const ACCOUNT_CONTROLS = '#assistant-form input, #assistant-form button, #assistant-check, #notification-enable, #income-form input, #income-form select, #income-form button, #obligation-form input, #obligation-form select, #obligation-form button, #forecast-form input, #forecast-form button, #scenario-form input, #scenario-form select, #scenario-form button, #simulation-form input, #simulation-form button, #rules-form input, #rules-form button, #suggestions-button, #audit-refresh, #receipt-export, #refresh-transactions, #refresh-accounts, #quality-check';
for (const view of ['bills', 'forecast', 'scenarios', 'rules', 'activity']) {
  const heading = $(`#view-${view} .section-heading`), notice = document.createElement('div'), message = document.createElement('span'), link = document.createElement('a');
  notice.className = 'account-required notice'; notice.setAttribute('role', 'status'); message.className = 'account-required-message'; link.className = 'button secondary account-required-link';
  notice.append(message, link); heading.after(notice);
}
function setAccountControls(enabled) {
  document.querySelectorAll(ACCOUNT_CONTROLS).forEach(control => { control.disabled = !enabled; });
  document.querySelectorAll('.account-required').forEach(notice => {
    notice.hidden = enabled;
    notice.querySelector('.account-required-message').textContent = connectionMode === 'preview' ? 'This is a visual preview. Open the connected app to enter and save information.' : connectionMode === 'reauth' ? 'Your account session ended. Sign in and reconnect to continue.' : 'Connect a Garden account to enter and save information.';
    const link = notice.querySelector('.account-required-link'); link.href = connectionMode === 'preview' ? 'http://localhost:8080/' : connectionMode === 'reauth' ? '/' : '/auth/login'; link.textContent = connectionMode === 'preview' ? 'Open connected app' : connectionMode === 'reauth' ? 'Sign in again' : 'Connect bank account';
  });
}
setAccountControls(false);
function clearAccountContext() {
  resetAssistantNotice();
  clearTimeout(expiryTimer); selectedAccount = null; connectionMode = 'reauth'; reviewedScenario = null; assistantEnabled = false; safetyReady = false; editingExpenseId = null; draftAlerts = []; renderFeed(); selectionVersion++; transactionVersion++; setAccountControls(false);
  $('#assistant-list').replaceChildren(); $('#assistant-status').textContent = 'Connect an account to set up assistant checks.'; $('#assistant-enabled').checked = false;
  const select = $('#account-select'); select.replaceChildren(); const option = document.createElement('option'); option.textContent = 'Connect an account'; select.append(option); select.disabled = true; select.onchange = null;
  for (const selector of ['#income-list', '#transaction-list', '#obligation-list', '#suggestions-list', '#simulation-list', '#audit-list', '#payroll-list', '#forecast-rows', '#scenario-rows', '#forecast-chart', '#scenario-chart']) $(selector).replaceChildren();
  for (const selector of ['#income-form', '#obligation-form', '#forecast-form', '#scenario-form', '#simulation-form', '#rules-form']) $(selector).reset();
  $('#income-status').textContent = 'Connect an account to add income.';
  $('#forecast-result').hidden = true; $('#scenario-result').hidden = true; $('#forecast-preview').hidden = true; $('#obligations').hidden = true;
  for (const selector of ['#transaction-status', '#obligation-status', '#obligation-account', '#forecast-status', '#scenario-status', '#simulation-status', '#rules-status', '#receipt-status', '#audit-status', '#suggestions-status', '#payroll-status', '#bank-balance', '#quality-status']) $(selector).textContent = '';
  $('#use-bank-balance').onclick = null; $('#use-bank-balance').hidden = true;
  $('#safety-amount').textContent = 'Unavailable'; $('#safety-explanation').textContent = 'Reconnect an account';
  $('#overview-balance').textContent = '—'; $('#overview-expenses').textContent = '—'; $('#overview-reserve').textContent = '—'; $('#bill-count').textContent = '—'; $('#payroll-headline').textContent = 'Unavailable';
  $('#overview-asof').textContent = 'Reconnect an account'; $('#activity-summary').textContent = 'Reconnect an account to view transactions.'; $('#status').textContent = 'Account access expired or was revoked.'; $('#connection-copy').textContent = 'Sign in and reconnect to continue.'; $('#login').href = '/'; $('#login').textContent = 'Sign in again'; $('#login').hidden = false; $('#logout').hidden = true;
}
async function apiFetch(...args) { const response = await fetch(...args); if (response.status === 401 || response.status === 403) clearAccountContext(); return response; }

const titles = { overview: 'Daily plan', forecast: 'Forecast', bills: 'Smart Pay', payroll: 'Payroll Shield', scenarios: 'What-if', savings: 'Savings receipt', rules: 'Rules & autopilot', activity: 'Account activity' };
function showView(view) {
  if (!titles[view]) return;
  for (const node of document.querySelectorAll('.view')) node.hidden = node.id !== `view-${view}`;
  for (const button of document.querySelectorAll('.nav-item')) { button.classList.toggle('active', button.dataset.view === view); button.removeAttribute('aria-current'); if (button.dataset.view === view) button.setAttribute('aria-current', 'page'); }
  $('#page-title').textContent = titles[view];
  if (view === 'activity' && selectedAccount) showTransactions(selectedAccount.id, selectedAccount.name);
  if (view === 'scenarios' && selectedAccount) loadSimulations();
  if (view === 'savings' && selectedAccount) loadReceipt();
  window.scrollTo({ top: 0, behavior: 'auto' });
}
function openAssistant() {
  $('#assistant-popup').hidden = true;
  showView('overview');
  const card = $('.assistant-card');
  card.setAttribute('tabindex', '-1'); card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
$('#assistant-popup-review').addEventListener('click', openAssistant);
$('#assistant-popup-dismiss').addEventListener('click', () => { $('#assistant-popup').hidden = true; });
document.querySelectorAll('.assistant-review-link').forEach(button => button.addEventListener('click', openAssistant));
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
document.querySelectorAll('[data-goto]').forEach(button => button.addEventListener('click', () => showView(button.dataset.goto)));
document.querySelector('.brand').addEventListener('click', event => { event.preventDefault(); showView('overview'); });
function money(cents) { const abs = Math.abs(cents); return `${cents < 0 ? '-' : ''}$${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`; }
function inputCents(text) {
  if (typeof text !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter an amount with at most two decimal places.');
  const [whole, fraction = ''] = text.split('.'); const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (cents > 1000000000000n) throw new Error('Amount is too large.'); return Number(cents);
}
function dollars(cents) { const magnitude = Math.abs(cents); return `${cents < 0 ? '-' : ''}${Math.floor(magnitude / 100)}.${String(magnitude % 100).padStart(2, '0')}`; }
function renderFeed() {
  const list = $('#activity-feed'); list.replaceChildren();
  const shown = activeFilter === 'all' || activeFilter === 'alerts' ? draftAlerts : [];
  for (const alert of shown) { const row = document.createElement('li'), label = document.createElement('span'), button = document.createElement('button'); label.textContent = `Draft payroll risk · ${alert.date} · ${alert.shortfallCents ? `possible shortfall ${money(alert.shortfallCents)}` : `reserve gap ${money(alert.reserveGapCents)}`}`; button.className = 'link-button'; button.textContent = 'View payroll'; button.onclick = () => showView('payroll'); row.append(label, button); list.append(row); }
  $('#feed-empty').hidden = shown.length > 0;
  $('#feed-empty').textContent = activeFilter === 'all' ? 'No activity to show yet.' : `No ${activeFilter} to show.`;
}
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => { activeFilter = button.dataset.filter; document.querySelectorAll('[data-filter]').forEach(item => { const selected = item === button; item.classList.toggle('active', selected); item.setAttribute('aria-pressed', String(selected)); }); renderFeed(); }));
function invalidateForecast() { reviewedScenario = null; $('#scenario-result').hidden = true; safetyReady = false; $('#safety-amount').textContent = 'Unavailable'; $('#safety-explanation').textContent = 'Inputs need to be revalidated.'; draftAlerts = []; renderFeed(); $('#forecast-result').hidden = true; $('#forecast-status').textContent = 'Inputs changed. Recalculate the draft.'; $('#payroll-headline').textContent = 'Unavailable'; $('#payroll-list').replaceChildren(); $('#payroll-status').textContent = 'Inputs changed. Recalculate the draft to see potential shortfalls.'; }
function drawChart(containerId, series) {
  const container = $(containerId); container.replaceChildren();
  const values = series.flatMap(line => line.days.map(day => day.closingCents));
  if (!values.length) return;
  let min = Math.min(...values, 0), max = Math.max(...values, 0); if (min === max) max = min + 1;
  const padding = Math.max(1, (max - min) * .12); min -= padding; max += padding;
  const width = 900, height = 250, left = 86, right = 20, top = 14, bottom = 35, svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg'); svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', series.length === 1 ? 'Fourteen-day draft cash path. Exact values are in the table below.' : 'Current and changed draft cash paths. Exact values are in the table below.');
  const create = (name, attrs, text) => { const node = document.createElementNS(svgNS, name); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value); if (text !== undefined) node.textContent = text; svg.append(node); return node; };
  for (let i = 0; i <= 4; i++) { const y = top + (height - top - bottom) * i / 4, value = Math.round(max - (max - min) * i / 4); create('line', { x1: left, x2: width-right, y1: y, y2: y, stroke: '#e6edf7' }); create('text', { x: left-10, y: y+4, 'text-anchor': 'end', fill: '#7284a1', 'font-size': '12' }, money(value)); }
  series.forEach((line, index) => { const points = line.days.map((day, i) => { const x = left + (width-left-right)*i / Math.max(1, line.days.length-1), y = top + (max-day.closingCents)/(max-min)*(height-top-bottom); return `${x},${y}`; }).join(' '); create('polyline', { points, fill: 'none', stroke: index ? '#e21845' : '#164ec8', 'stroke-width': '3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...(index ? { 'stroke-dasharray': '7 5' } : {}) }); });
  const dates = series[0].days; for (const index of [0, 6, 13]) if (dates[index]) { const x = left + (width-left-right)*index/Math.max(1, dates.length-1); create('text', { x, y: height-9, 'text-anchor': 'middle', fill: '#7284a1', 'font-size': '12' }, dates[index].date); }
  container.append(svg); const legend = document.createElement('div'); legend.className = 'chart-legend'; series.forEach((line, index) => { const item = document.createElement('span'); item.textContent = `${index ? '┄' : '━'} ${line.label}`; item.className = index ? 'legend-secondary' : 'legend-primary'; legend.append(item); }); container.append(legend);
}

async function init() {
  $('#today-label').textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  try {
    const session = await (await apiFetch('/api/session')).json();
    if (session.build !== 3) { $('#sign-in-status').textContent = 'FlowShift was updated. Restart it in Terminal to use this version.'; return; }
    if (session.preview) { connectionMode = 'preview'; setAccountControls(false); showGoogleUnavailable(); $('#sign-in-status').textContent = 'Preview mode: Google sign-in and bank connections require the configured local server.'; $('#enter-preview').hidden = false; $('#enter-preview').onclick = () => { showWorkspace(); $('#status').textContent = 'Website preview'; $('#connection-copy').textContent = 'Explore the interface. Open the connected app to enter your information.'; $('#preview-connected').hidden = false; }; return; }
    if (session.googleConfigured && !session.signedIn) { $('#sign-in-status').textContent = 'Your Google account signs you in to FlowShift. Your bank connection is a separate step.'; $('#google-login').hidden = false; return; }
    if (!session.googleConfigured && !session.connected) { showGoogleUnavailable(); $('#sign-in-status').textContent = 'Google sign-in needs Google Cloud credentials. You can connect directly to Garden in this local development build.'; $('#direct-bank-login').hidden = false; return; }
    showWorkspace();
    if (session.signedIn) { $('#signout').hidden = false; $('#signout').onclick = async () => { const response = await fetch('/auth/signout', { method: 'POST', headers: { 'X-CSRF-Token': session.appCsrf } }); if (response.ok) location.reload(); }; }
    if (!session.connected) { connectionMode = 'connect'; setAccountControls(false); $('#status').textContent = 'Connect to Banno'; $('#connection-copy').textContent = 'Connect your Garden account to add expenses and use the forecast.'; $('#login').href = '/auth/login'; $('#login').textContent = 'Connect bank account'; $('#login').hidden = false; return; }
    if (!Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Date.now()) { clearAccountContext(); return; }
    expiryTimer = setTimeout(clearAccountContext, Math.min(session.expiresAt - Date.now(), 2147483647));
    csrfToken = session.csrf; $('#status').textContent = 'Connected to Garden sandbox'; $('#connection-copy').textContent = 'Your account data is available through a read-only connection.'; $('#logout').hidden = false;
    $('#logout').onclick = async () => { await apiFetch('/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } }); location.reload(); };
    const response = await apiFetch('/api/accounts'); const result = await response.json();
    if (!response.ok) { $('#status').textContent = result.error || 'Unable to load accounts.'; return; }
    await applyAccounts(result.accounts);
  } catch (_) { $('#sign-in-status').textContent = 'Could not reach FlowShift. Reload to retry.'; }
}
async function applyAccounts(accounts, preserve = false) {
  const select = $('#account-select'), oldId = selectedAccount?.id; select.replaceChildren();
  if (!accounts.length) { clearAccountContext(); $('#status').textContent = 'No accounts are available for this user.'; return; }
  for (const account of accounts) { const option = document.createElement('option'); option.value = account.id; option.textContent = `${account.name} · ${account.subtype || account.type}`; select.append(option); }
  select.disabled = false; select.onchange = () => selectAccount(accounts.find(account => account.id === select.value));
  const account = accounts.find(item => item.id === oldId) || accounts[0]; select.value = account.id;
  if (preserve && oldId === account.id) { selectedAccount = account; $('#overview-balance').textContent = account.availableBalance === null ? 'Unavailable' : account.availableBalance; lastFreshness = undefined; updateBalanceFreshness(); invalidateForecast(); }
  else await selectAccount(account);
}
$('#refresh-accounts').onclick = async () => {
  if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion, button = $('#refresh-accounts'); button.disabled = true; $('#status').textContent = 'Requesting a Banno data refresh…';
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/refresh`, { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } }); const result = await response.json(); if (version !== selectionVersion) return;
    if (!response.ok) { $('#status').textContent = result.error || 'Could not request a refresh.'; return; }
    const accountsResponse = await apiFetch('/api/accounts'); const data = await accountsResponse.json(); if (version !== selectionVersion) return;
    if (!accountsResponse.ok) { $('#status').textContent = data.error || 'Could not reload accounts.'; return; }
    await applyAccounts(data.accounts, true);
    $('#status').textContent = result.state === 'pending' ? 'Banno refresh is still pending; check the account timestamp.' : 'Banno refresh task ended; check the account timestamp.';
  } catch (_) { if (version === selectionVersion) $('#status').textContent = 'Could not verify the refresh.'; }
  finally { if (version === selectionVersion) button.disabled = false; }
};

async function selectAccount(account) {
  resetAssistantNotice();
  selectedAccount = account; assistantEnabled = false; $('#assistant-list').replaceChildren(); safetyReady = false; draftAlerts = []; renderFeed(); setAccountControls(true); const version = ++selectionVersion; transactionVersion++;
  $('#obligations').hidden = false; $('#forecast-preview').hidden = false; $('#obligation-account').textContent = `Account: ${account.name}`;
  resetExpenseForm(); $('#income-form').reset(); $('#income-list').replaceChildren(); $('#forecast-form').reset(); $('#scenario-form').reset(); $('#simulation-form').reset(); $('#rules-form').reset(); rulesVersion = 0;
  const localToday = new Date(); const today = `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, '0')}-${String(localToday.getDate()).padStart(2, '0')}`;
  $('#forecast-date').value = today; $('#scenario-start').value = today; $('#simulation-date').value = today;
  for (const id of ['#forecast-result', '#scenario-result', '#transactions-more']) $(id).hidden = true;
  for (const id of ['#forecast-rows', '#forecast-chart', '#scenario-rows', '#scenario-chart']) $(id).replaceChildren();
  for (const id of ['#forecast-status', '#scenario-status', '#receipt-status']) $(id).textContent = '';
  $('#overview-expenses').textContent = '—'; $('#overview-reserve').textContent = '—'; $('#bill-count').textContent = '—';
  $('#payroll-headline').textContent = 'Unavailable'; $('#payroll-list').replaceChildren(); $('#payroll-status').textContent = 'Add payroll and calculate a draft forecast to see potential shortfalls. This cannot guarantee payroll funding.';
  $('#audit-list').replaceChildren(); $('#audit-status').textContent = ''; $('#quality-status').textContent = '';
  $('#transaction-list').replaceChildren(); $('#transaction-status').textContent = ''; $('#suggestions-list').replaceChildren(); $('#suggestions-status').textContent = ''; $('#simulation-list').replaceChildren(); $('#simulation-status').textContent = '';
  $('#activity-summary').textContent = `View transactions for ${account.name}.`;
  $('#overview-balance').textContent = account.availableBalance === null ? 'Unavailable' : account.availableBalance;
  lastFreshness = undefined; updateBalanceFreshness();
  await Promise.all([loadObligations(version), loadIncome(version), loadRules(version), loadSafety(version), loadAssistant(version)]);
  if (version !== selectionVersion) return;
  if (assistantEnabled) scanAssistant();
  if (!$('#view-activity').hidden) await showTransactions(account.id, account.name);
  if (!$('#view-scenarios').hidden) await loadSimulations(version);
  if (!$('#view-savings').hidden) await loadReceipt();
}

async function openInsightComparison(insight, version = selectionVersion) {
  if (insight.stale || !insight.proposal) { showView('forecast'); return; }
  await loadObligations(version);
  if (version !== selectionVersion) return;
  const expense = $('#scenario-expense');
  if (!Array.from(expense.options).some(option => option.value === insight.proposal.obligationId)) {
    $('#assistant-status').textContent = 'The expense is no longer available. Calculate a new draft to update the recommendation.';
    return;
  }
  showView('scenarios');
  $('#scenario-balance').value = dollars(insight.draftOpeningCents);
  $('#scenario-start').value = insight.draftStartDate;
  expense.value = insight.proposal.obligationId;
  $('#scenario-date').value = insight.proposal.newDate;
  $('#scenario-latest').value = insight.proposal.latestMoveDate;
  if (!$('#scenario-form').checkValidity()) { $('#scenario-status').textContent = 'This recommendation is incomplete. Calculate a fresh draft and try again.'; return; }
  assistantComparisonRequested = true;
  $('#scenario-form').requestSubmit();
}
async function loadAssistant(version = selectionVersion, { remind = false } = {}) {
  const account = selectedAccount; if (!account) return;
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/assistant`); if (version !== selectionVersion) return;
    if (!response.ok) { $('#assistant-status').textContent = 'Assistant unavailable. Restart FlowShift to load the latest version.'; return; }
    const data = await response.json(); if (version !== selectionVersion) return;
    assistantEnabled = data.settings.enabled; chimeEnabled = data.settings.chimeEnabled !== false; $('#assistant-enabled').checked = assistantEnabled; $('#assistant-chime').checked = chimeEnabled;
    $('#assistant-settings-status').textContent = assistantEnabled ? 'Automatic draft checks are on while FlowShift is running and your sessions are valid.' : 'Automatic checks are off.';
    const list = $('#assistant-list'); list.replaceChildren(); const pending = data.insights.filter(item => item.status === 'pending');
    const actionable = pending.filter(item => !item.stale);
    const newInsights = actionable.filter(item => !seenAssistantInsights.has(item.id));
    for (const item of actionable) seenAssistantInsights.add(item.id);
    assistantBadge.textContent = String(actionable.length); assistantBadge.hidden = !actionable.length;
    assistantBadge.setAttribute('aria-label', `${actionable.length} assistant insights to review`);
    if (!actionable.length) $('#assistant-popup').hidden = true;
    if (newInsights.length || (remind && actionable.length)) {
      const latest = (newInsights.length ? newInsights : actionable).at(-1);
      $('#assistant-popup-title').textContent = latest.kind === 'improved' ? 'Your draft has an update' : 'Your assistant found something to review';
      $('#assistant-popup-message').textContent = latest.title;
      $('#assistant-popup').hidden = false;
    }
    const reviewed = data.insights.filter(item => item.status === 'approved_review' && !item.stale).slice(-1);
    const current = actionable.length ? actionable.slice().reverse() : reviewed;
    const stalePending = pending.some(item => item.stale);
    $('#assistant-status').textContent = actionable.length ? `${actionable.length} draft insight(s) to review.` : reviewed.length ? 'Your latest recommendation is ready to view again.' : stalePending ? 'Your earlier insight is out of date. Calculate a fresh draft to see the latest recommendation.' : assistantEnabled ? 'No insights awaiting review. Checks use your latest draft.' : 'Turn on assistant checks in Rules & autopilot.';
    for (const insight of current) {
      const row = document.createElement('li'), content = document.createElement('div'), title = document.createElement('strong'), detail = document.createElement('p'), controls = document.createElement('span');
      row.classList.add(insight.kind === 'improved' ? 'insight-good' : 'insight-attention');
      title.textContent = `${insight.status === 'approved_review' ? 'REVIEWED · ' : insight.kind === 'improved' ? '✓ IMPROVED · ' : '● ATTENTION · '}${insight.title}`;
      const proposalText = insight.proposal ? ` Draft option: move ${insight.proposal.name} from ${insight.proposal.originalDate} to ${insight.proposal.newDate}; the draft low point changes from ${money(insight.proposal.baselineMinimumCents)} to ${money(insight.proposal.minimumCents)}.` : '';
      detail.textContent = `${insight.detail} ${insight.recommendation}${proposalText}${insight.stale ? ' This insight is out of date; calculate a new draft before acting.' : ''}`;
      content.append(title, detail); controls.className = 'row-actions';
      for (const [decision, text] of insight.status === 'pending' ? [['approved_review', 'Approve review'], ['denied', 'Deny']] : []) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'link-button'; button.textContent = text; button.disabled = insight.stale;
        button.onclick = async () => { button.disabled = true; try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/assistant/insights/${encodeURIComponent(insight.id)}/respond`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ decision }) }); const result = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#assistant-status').textContent = result.error || 'Could not record your decision.'; button.disabled = false; return; } await loadAssistant(version); if (decision === 'approved_review') await openInsightComparison(insight, version); } catch (_) { if (version === selectionVersion) { $('#assistant-status').textContent = 'Could not record your decision.'; button.disabled = false; } } };
        controls.append(button);
      }
      if (insight.status === 'approved_review') {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'button secondary';
        button.textContent = insight.proposal ? 'View comparison again' : 'View forecast';
        button.onclick = () => openInsightComparison(insight, version).catch(() => { if (version === selectionVersion) $('#assistant-status').textContent = 'Could not open this recommendation. Try again.'; });
        controls.append(button);
      }
      row.append(content, controls); list.append(row);
    }
    return { actionableCount: actionable.length, reviewedCount: reviewed.length };
  } catch (_) { if (version === selectionVersion) $('#assistant-status').textContent = 'Could not load assistant checks.'; }
}
let assistantScanWaiter;
async function scanAssistant({ announce = false } = {}) {
  const account = selectedAccount, version = selectionVersion; if (!account || !assistantEnabled) return;
  if (assistantScanning) {
    if (!announce) return;
    await assistantScanWaiter;
    if (version !== selectionVersion || !assistantEnabled) return;
    return scanAssistant({ announce: true });
  }
  assistantScanning = true;
  let finishScan;
  assistantScanWaiter = new Promise(resolve => { finishScan = resolve; });
  if (announce) $('#assistant-status').textContent = 'Checking your latest draft…';
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/assistant/scan`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: '{}' });
    const data = await response.json(); if (version !== selectionVersion) return;
    if (!response.ok) { $('#assistant-status').textContent = data.error || 'Could not run assistant checks.'; return; }
    if (data.created) { if (chimeEnabled) playChime(data.kind === 'improved'); try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('FlowShift', { body: data.kind === 'improved' ? 'Your draft outlook changed. Review the update.' : 'A draft cash-flow insight needs your review.' }); } catch (_) { /* In-app insights still work when notifications are blocked. */ } }
    const result = await loadAssistant(version, { remind: announce });
    if (version !== selectionVersion || !result) return;
    if (data.status === 'forecast_needed') $('#assistant-status').textContent = data.message;
    if (announce && !result.actionableCount) {
      const message = data.status === 'risk_found' ? 'This draft has a risk that was already reviewed or dismissed. A changed draft may produce a new insight.' : data.message;
      $('#assistant-status').textContent = message;
      $('#assistant-popup-title').textContent = 'Assistant check complete';
      $('#assistant-popup-message').textContent = message;
      $('#assistant-popup').hidden = false;
    }
  } catch (_) { if (version === selectionVersion) $('#assistant-status').textContent = 'Could not run assistant checks.'; }
  finally { assistantScanning = false; finishScan(); }
}
$('#assistant-form').addEventListener('submit', async event => {
  event.preventDefault(); const account = selectedAccount, version = selectionVersion; if (!account) return;
  if ($('#assistant-enabled').checked && $('#assistant-chime').checked) unlockChime();
  if ($('#assistant-enabled').checked && typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/assistant`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ enabled: $('#assistant-enabled').checked, chimeEnabled: $('#assistant-chime').checked }) }); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#assistant-settings-status').textContent = data.error || 'Could not save settings.'; return; } assistantEnabled = data.settings.enabled; chimeEnabled = data.settings.chimeEnabled; await loadAssistant(version); if (assistantEnabled) scanAssistant(); }
  catch (_) { if (version === selectionVersion) $('#assistant-settings-status').textContent = 'Could not save settings.'; }
});
$('#assistant-check').onclick = () => { if (assistantEnabled) scanAssistant({ announce: true }); else $('#assistant-status').textContent = 'Turn on assistant checks in Rules & autopilot first.'; };
$('#notification-enable').onclick = async () => { if (typeof Notification === 'undefined') { $('#assistant-status').textContent = 'Browser notifications are not supported here.'; return; } try { const permission = await Notification.requestPermission(); $('#assistant-status').textContent = permission === 'granted' ? 'Browser alerts enabled while FlowShift is open.' : 'Browser alerts were not enabled; in-app insights remain available.'; } catch (_) { $('#assistant-status').textContent = 'Browser alerts could not be enabled.'; } };
function unlockChime() { try { const Audio = window.AudioContext || window.webkitAudioContext; if (!Audio) return Promise.resolve(); audioContext ||= new Audio(); return audioContext.state !== 'running' ? audioContext.resume().catch(() => {}) : Promise.resolve(); } catch (_) { return Promise.resolve(); } }
function playChime(good = false) { try { if (!audioContext || audioContext.state !== 'running') return; const now = audioContext.currentTime; for (const [offset, frequency] of [[0, good ? 660 : 520], [0.17, good ? 880 : 660]]) { const oscillator = audioContext.createOscillator(), gain = audioContext.createGain(); oscillator.type = 'sine'; oscillator.frequency.value = frequency; gain.gain.setValueAtTime(0.0001, now + offset); gain.gain.exponentialRampToValueAtTime(0.08, now + offset + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.22); oscillator.connect(gain).connect(audioContext.destination); oscillator.start(now + offset); oscillator.stop(now + offset + 0.23); } } catch (_) { /* A blocked chime must not block insights. */ } }
document.addEventListener('pointerdown', () => { if (assistantEnabled && chimeEnabled && (!audioContext || audioContext.state !== 'running')) unlockChime(); });
for (const control of ['#assistant-enabled', '#assistant-chime']) $(control).addEventListener('change', () => $('#assistant-form').requestSubmit());
document.addEventListener('visibilitychange', () => { if (!document.hidden && assistantEnabled) scanAssistant(); });
setInterval(() => { if (!document.hidden && assistantEnabled) scanAssistant(); }, 60 * 1000);
async function loadSafety(version = selectionVersion) {
  if (!selectedAccount) return; const account = selectedAccount;
  $('#safety-amount').textContent = 'Unavailable'; $('#safety-explanation').textContent = 'Checking required inputs…';
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/safety`); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok || data.status !== 'available') { safetyReady = false; $('#safety-explanation').textContent = data.reasons?.join(' ') || 'Required inputs are not yet verified.'; return; } safetyReady = true; $('#safety-amount').textContent = money(data.safeToSpendCents); $('#safety-explanation').textContent = 'Based on verified conservative checkpoints.'; }
  catch (_) { if (version === selectionVersion) $('#safety-explanation').textContent = 'Unable to verify the required inputs.'; }
}

async function loadIncome(version = selectionVersion) {
  const account = selectedAccount; if (!account) return;
  const list = $('#income-list'), status = $('#income-status'); list.replaceChildren(); status.textContent = 'Loading income…';
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/income`);
    if (version !== selectionVersion) return;
    if (!response.ok) { status.textContent = 'Income is unavailable. Restart the current FlowShift server to use this feature.'; return; }
    const data = await response.json(); if (version !== selectionVersion) return;
    status.textContent = data.income.length ? `${data.income.length} expected income item(s).` : 'No expected income entered.';
    for (const item of data.income) {
      const row = document.createElement('li'), label = document.createElement('span'), remove = document.createElement('button');
      label.textContent = `${item.name} · ${item.date} · ${item.cadence} · ${money(item.amountCents)}`;
      remove.className = 'link-button'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove ${item.name}`);
      remove.onclick = async () => { try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/income/${encodeURIComponent(item.id)}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrfToken } }); if (version !== selectionVersion) return; if (!response.ok) throw new Error(); invalidateForecast(); await loadIncome(version); } catch (_) { if (version === selectionVersion) status.textContent = 'Could not remove income.'; } };
      row.append(label, remove); list.append(row);
    }
  } catch (_) { if (version === selectionVersion) status.textContent = 'Could not load income.'; }
}
$('#income-form').addEventListener('submit', async event => {
  event.preventDefault(); const account = selectedAccount, version = selectionVersion; if (!account) return;
  const body = { name: $('#income-name').value, date: $('#income-date').value, amount: $('#income-amount').value, cadence: $('#income-cadence').value };
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/income`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body) }); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#income-status').textContent = data.error || 'Could not save income.'; return; } $('#income-form').reset(); invalidateForecast(); await loadIncome(version); }
  catch (_) { if (version === selectionVersion) $('#income-status').textContent = 'Could not save income.'; }
});

function updateBalanceFreshness() {
  if (!selectedAccount) return;
  const account = selectedAccount, fetched = Date.parse(account.fetchedDate || ''), age = Date.now() - fetched;
  const fresh = Number.isFinite(fetched) && age >= -60000 && age <= 15 * 60 * 1000;
  if (lastFreshness === true && !fresh) invalidateForecast();
  if (!fresh) { safetyReady = false; $('#safety-amount').textContent = 'Unavailable'; $('#safety-explanation').textContent = 'The bank balance is stale or unverified.'; }
  lastFreshness = fresh;
  $('#overview-asof').textContent = account.fetchedDate ? `${fresh ? 'Last fetched' : 'Stale or unverified · fetched'} ${new Date(account.fetchedDate).toLocaleString()}; currency unverified` : 'Fetch time or currency unavailable';
  const balance = $('#bank-balance'), use = $('#use-bank-balance');
  if (account.availableBalance === null) { balance.textContent = 'Banno did not provide a usable available balance.'; use.hidden = true; }
  else { balance.textContent = `Banno-reported available balance: ${account.availableBalance}. Last fetched: ${account.fetchedDate || 'unknown'}. ${fresh ? 'Currency is not verified by this view.' : 'This balance is stale or its freshness cannot be verified.'}`; use.hidden = !fresh;
    use.onclick = () => { if (!lastFreshness || !selectedAccount || selectedAccount.id !== account.id) return; $('#opening-balance').value = account.availableBalance; invalidateForecast(); };
  }
}
setInterval(updateBalanceFreshness, 30000);
async function loadObligations(version = selectionVersion) {
  const account = selectedAccount; if (!account) return;
  const message = $('#obligation-status'), list = $('#obligation-list'); list.replaceChildren(); message.textContent = 'Loading expenses…';
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/obligations`); const result = await response.json(); if (version !== selectionVersion) return;
    if (!response.ok) { message.textContent = result.error || 'Could not load expenses.'; return; }
    message.textContent = result.obligations.length ? `${result.obligations.length} saved expense(s).` : 'No expenses entered for this account.';
    $('#overview-expenses').textContent = result.obligations.length; $('#bill-count').textContent = result.obligations.length;
    const selector = $('#scenario-expense'); selector.replaceChildren(); const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose an expense'; selector.append(placeholder);
    for (const expense of result.obligations.filter(item => item.category !== 'payroll' && !item.managedExternally)) { const option = document.createElement('option'); option.value = expense.id; option.textContent = expense.name; selector.append(option); }
    $('#scenario-result').hidden = true; $('#scenario-status').textContent = '';
    for (const expense of result.obligations) {
      const item = document.createElement('li'), label = document.createElement('span'), remove = document.createElement('button');
      label.textContent = `${expense.name} · ${expense.category || 'other'} · ${expense.date} · ${expense.cadence || 'once'} · ${money(expense.amountCents)}${expense.category === 'payroll' ? ' · payroll protected' : expense.managedExternally ? ' · managed externally' : expense.latestMoveDate ? ` · flexible through ${expense.latestMoveDate}` : ''}`;
      remove.className = 'link-button'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove ${expense.name}`);
      remove.onclick = async () => { try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/obligations/${encodeURIComponent(expense.id)}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrfToken } }); if (version !== selectionVersion) return; if (response.ok) { invalidateForecast(); await loadObligations(version); } else message.textContent = 'Could not remove the expense.'; } catch (_) { message.textContent = 'Could not remove the expense.'; } };
      const edit = document.createElement('button'); edit.className = 'link-button'; edit.type = 'button'; edit.textContent = 'Edit'; edit.setAttribute('aria-label', `Edit ${expense.name}`);
      edit.onclick = () => { editingExpenseId = expense.id; $('#obligation-name').value = expense.name; $('#obligation-date').value = expense.date; $('#obligation-amount').value = dollars(expense.amountCents); $('#obligation-category').value = expense.category || 'other'; $('#managed-externally').checked = !!expense.managedExternally; $('#obligation-cadence').value = expense.cadence || 'once'; $('#obligation-latest').value = expense.latestMoveDate || ''; $('#obligation-submit').textContent = 'Save changes'; $('#obligation-cancel').hidden = false; $('#obligation-name').focus(); };
      const controls = document.createElement('span'); controls.className = 'row-actions'; controls.append(edit, remove); item.append(label, controls); list.append(item);
    }
  } catch (_) { if (version === selectionVersion) message.textContent = 'Could not load expenses.'; }
}
function resetExpenseForm() { editingExpenseId = null; $('#obligation-form').reset(); $('#obligation-submit').textContent = 'Add expense'; $('#obligation-cancel').hidden = true; }
$('#obligation-cancel').onclick = resetExpenseForm;
$('#obligation-form').addEventListener('submit', async event => {
  event.preventDefault(); if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion;
  const body = { name: $('#obligation-name').value, date: $('#obligation-date').value, amount: $('#obligation-amount').value, cadence: $('#obligation-cadence').value, category: $('#obligation-category').value, managedExternally: $('#managed-externally').checked, latestMoveDate: $('#obligation-latest').value };
  const url = `/api/accounts/${encodeURIComponent(account.id)}/obligations${editingExpenseId ? `/${encodeURIComponent(editingExpenseId)}` : ''}`;
  try { const response = await apiFetch(url, { method: editingExpenseId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body) }); const result = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#obligation-status').textContent = result.error || 'Could not add expense.'; return; } resetExpenseForm(); invalidateForecast(); await loadObligations(version); } catch (_) { if (version === selectionVersion) $('#obligation-status').textContent = 'Could not add expense.'; }
});
$('#quality-check').onclick = async () => {
  if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion; $('#quality-status').textContent = 'Checking available Banno transaction history…';
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/data-quality`); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#quality-status').textContent = data.error || 'Data readiness is unavailable.'; return; }
    $('#quality-status').textContent = `${data.eventCount} normalized transaction(s), ${data.pendingCount} pending. Unresolved checks: ${data.issues.map(issue => issue.replaceAll('_', ' ')).join(', ')}. This is not ready for a safety decision.`;
  } catch (_) { if (version === selectionVersion) $('#quality-status').textContent = 'Data readiness is unavailable.'; }
};

async function showTransactions(id, name) {
  const version = ++transactionVersion, message = $('#transaction-status'), list = $('#transaction-list'), more = $('#transactions-more'), seen = new Set(); let offset = 0;
  list.replaceChildren(); more.hidden = true;
  async function loadPage() {
    more.disabled = true; message.textContent = `Loading transactions for ${name}…`;
    try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(id)}/transactions?offset=${offset}`); const result = await response.json(); if (version !== transactionVersion) return; if (!response.ok) { message.textContent = result.error || 'Unable to load transactions.'; return; }
      for (const transaction of result.transactions) { if (transaction.id && seen.has(transaction.id)) continue; if (transaction.id) seen.add(transaction.id); const item = document.createElement('li'); item.textContent = `${transaction.date || 'Date unavailable'} · ${transaction.name} · ${transaction.amount || 'Amount unavailable'}${transaction.currency ? ` ${transaction.currency}` : ''}${transaction.status ? ` · ${transaction.status}` : ''}`; list.append(item); }
      offset += result.limit; message.textContent = list.children.length ? `${list.children.length} transaction(s) loaded for ${name}.` : `No transactions returned for ${name}.`; more.hidden = !result.mayHaveMore;
    } catch (_) { if (version === transactionVersion) message.textContent = 'Unable to load transactions. Try again.'; } finally { if (version === transactionVersion) more.disabled = false; }
  }
  more.onclick = loadPage; await loadPage();
}
$('#refresh-transactions').onclick = () => { if (selectedAccount) showTransactions(selectedAccount.id, selectedAccount.name); };
$('#forecast-form').addEventListener('submit', async event => {
  event.preventDefault(); if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion; $('#forecast-result').hidden = true;
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/forecast-preview`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ openingBalance: $('#opening-balance').value, startDate: $('#forecast-date').value }) }); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#forecast-status').textContent = data.error || 'Could not calculate the draft.'; return; }
    const rows = $('#forecast-rows'); rows.replaceChildren(); for (const day of data.days) { const row = document.createElement('tr'), date = document.createElement('td'), balance = document.createElement('td'); date.textContent = day.date; balance.textContent = money(day.closingCents); row.append(date, balance); rows.append(row); }
    drawChart('#forecast-chart', [{ label: 'Draft balance', days: data.days }]);
    if (!$('#scenario-balance').value) $('#scenario-balance').value = $('#opening-balance').value;
    $('#scenario-start').value = $('#forecast-date').value;
    $('#forecast-status').textContent = `Draft low point: ${money(data.minimumCents)}. Includes ${data.eventCount} entered cash event(s).`; $('#forecast-result').hidden = false;
    const lastDay = data.days[data.days.length - 1];
    $('#forecast-explanation').textContent = `With the opening balance and cash events you entered, the lowest point in this draft is ${money(data.minimumCents)}${lastDay ? ` and the balance on ${lastDay.date} is ${money(lastDay.closingCents)}` : ''}. This is a draft; pending transactions, fees, unentered activity and uncertain payment timing are not included.`;
    const payrollList = $('#payroll-list'); payrollList.replaceChildren();
    for (const item of data.payroll) { const row = document.createElement('li'); row.textContent = `${item.date} · ${item.count} payroll obligation(s) · projected balance ${money(item.projectedCents)} · possible shortfall ${money(item.shortfallCents)} · reserve gap ${money(item.reserveGapCents)}`; payrollList.append(row); }
    draftAlerts = data.payroll.filter(item => item.shortfallCents > 0 || item.reserveGapCents > 0); renderFeed();
    $('#payroll-headline').textContent = data.payroll.some(item => item.shortfallCents > 0) ? 'Potential risk' : 'Unverified';
    $('#payroll-status').textContent = data.payroll.length ? 'Draft only. Other debits are assumed before payroll; unentered activity and funding times are not verified.' : 'No payroll entered in this draft. This does not establish payroll safety.';
    if (assistantEnabled) scanAssistant({ announce: true });
  } catch (_) { if (version === selectionVersion) $('#forecast-status').textContent = 'Could not calculate the draft.'; }
});
document.querySelectorAll('#forecast-form input').forEach(input => input.addEventListener('input', invalidateForecast));
async function loadRules(version = selectionVersion) {
  if (!selectedAccount) return; const account = selectedAccount; $('#rules-status').textContent = 'Loading rules…';
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/rules`); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) throw new Error(); const rules = data.rules; rulesVersion = rules.version; $('#reserve').value = dollars(rules.reserveCents); $('#ceiling').value = dollars(rules.approvalCeilingCents); $('#aggregate-ceiling').value = dollars(rules.aggregateCeilingCents); $('#instant-cheaper').checked = rules.instantOnlyWhenCheaper; $('#overview-reserve').textContent = money(rules.reserveCents); $('#rules-status').textContent = rules.version ? 'Saved rules loaded.' : 'Set your guardrails to get started.'; } catch (_) { if (version === selectionVersion) $('#rules-status').textContent = 'Could not load rules.'; }
}
$('#rules-form').addEventListener('submit', async event => {
  event.preventDefault(); if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion;
  try { const body = { version: rulesVersion, reserveCents: inputCents($('#reserve').value), approvalCeilingCents: inputCents($('#ceiling').value), aggregateCeilingCents: inputCents($('#aggregate-ceiling').value), instantOnlyWhenCheaper: $('#instant-cheaper').checked }; const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/rules`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body) }); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#rules-status').textContent = data.error || 'Could not save rules.'; return; } rulesVersion = data.rules.version; $('#overview-reserve').textContent = money(data.rules.reserveCents); invalidateForecast(); $('#rules-status').textContent = 'Rules saved for preview.'; } catch (error) { if (version === selectionVersion) $('#rules-status').textContent = error.message || 'Could not save rules.'; }
});
$('#suggestions-button').onclick = async () => {
  if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion; const list = $('#suggestions-list'); list.replaceChildren(); $('#suggestions-status').textContent = 'Looking at available transaction history…';
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/recurrence-suggestions`); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#suggestions-status').textContent = data.error || 'Could not analyze history.'; return; }
    $('#suggestions-status').textContent = data.suggestions.length ? `${data.suggestions.length} possible recurring item(s). Review before adding.` : 'No recurring patterns found in the available history.';
    for (const suggestion of data.suggestions) {
      const item = document.createElement('li'), label = document.createElement('span');
      label.textContent = `${suggestion.name} · ${money(suggestion.amountCents)} · ${suggestion.cadence} · last seen ${suggestion.lastDate} · ${suggestion.confidence} confidence · not confirmed`;
      item.append(label);
      if (suggestion.amountCents < 0 && suggestion.nextDate) {
        const review = document.createElement('button'); review.type = 'button'; review.className = 'link-button'; review.textContent = 'Review';
        review.onclick = () => { $('#obligation-name').value = suggestion.name; $('#obligation-date').value = suggestion.nextDate; $('#obligation-amount').value = dollars(-suggestion.amountCents); $('#obligation-cadence').value = suggestion.cadence; $('#obligation-name').focus(); $('#suggestions-status').textContent = 'Review the prefilled expense, then select Add expense to confirm.'; };
        item.append(review);
      }
      list.append(item);
    }
  } catch (_) { if (version === selectionVersion) $('#suggestions-status').textContent = 'Could not analyze history.'; }
};
$('#scenario-form').addEventListener('submit', async event => {
  event.preventDefault(); const fromAssistant = assistantComparisonRequested; assistantComparisonRequested = false; if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion; $('#scenario-result').hidden = true;
  const body = { openingBalance: $('#scenario-balance').value, startDate: $('#scenario-start').value, obligationId: $('#scenario-expense').value, newDate: $('#scenario-date').value };
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/scenario-preview`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body) }); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#scenario-status').textContent = data.error || 'Could not compare scenarios.'; return; }
    const rows = $('#scenario-rows'); rows.replaceChildren(); for (let i = 0; i < data.baseline.days.length; i++) { const row = document.createElement('tr'); for (const value of [data.baseline.days[i].date, money(data.baseline.days[i].closingCents), money(data.scenario.days[i].closingCents)]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); } rows.append(row); }
    drawChart('#scenario-chart', [{ label: 'Current draft', days: data.baseline.days }, { label: 'Changed draft', days: data.scenario.days }]);
    reviewedScenario = { body, sourceVersion: data.sourceVersion, accountId: account.id, version }; $('#prepare-scenario').disabled = data.originalDate === data.newDate;
    $('#scenario-summary').textContent = `Current low point: ${money(data.baseline.minimumCents)} · Changed low point: ${money(data.scenario.minimumCents)}. ${data.explanation}`;
    const baselineEnd = data.baseline.days.at(-1), changedEnd = data.scenario.days.at(-1);
    const endText = baselineEnd && changedEnd ? baselineEnd.closingCents === changedEnd.closingCents ? `Both drafts end on ${baselineEnd.date} at ${money(baselineEnd.closingCents)}.` : `On ${baselineEnd.date}, the current draft ends at ${money(baselineEnd.closingCents)} and the changed draft ends at ${money(changedEnd.closingCents)}.` : '';
    $('#scenario-explanation').textContent = `${data.explanation} ${endText} This compares timing using your entered assumptions; it does not verify the payment date, fees or income.`;
    $('#scenario-status').textContent = data.explanation; $('#scenario-result').hidden = false;
    if (fromAssistant) $('#scenario-result').scrollIntoView({ block: 'start', behavior: 'smooth' });
  } catch (_) { if (version === selectionVersion) $('#scenario-status').textContent = 'Could not compare scenarios.'; }
});
$('#suggest-date').onclick = async () => {
  const account = selectedAccount, version = selectionVersion; if (!account) return;
  const status = $('#suggest-date-status'); status.textContent = 'Checking the dates you allow…';
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/timing-suggestion`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ openingBalance: $('#scenario-balance').value, startDate: $('#scenario-start').value, obligationId: $('#scenario-expense').value, latestDate: $('#scenario-latest').value }) });
    const data = await response.json(); if (version !== selectionVersion) return;
    if (!response.ok) { status.textContent = data.error || 'Could not suggest a date.'; return; }
    $('#scenario-date').value = data.suggestedDate; reviewedScenario = null; $('#scenario-result').hidden = true;
    status.textContent = data.suggestedDate === data.originalDate ? `No later date improves the draft low point within your allowed window. Draft low point: ${money(data.baselineMinimumCents)}.` : `Draft suggestion: ${data.suggestedDate}. Low point changes from ${money(data.baselineMinimumCents)} to ${money(data.suggestedMinimumCents)}. Fees, due dates and eligibility are unverified; compare before taking action.`;
  } catch (_) { if (version === selectionVersion) status.textContent = 'Could not suggest a date.'; }
};
document.querySelectorAll('#scenario-form input, #scenario-form select').forEach(input => input.addEventListener('input', () => { reviewedScenario = null; $('#scenario-result').hidden = true; $('#scenario-status').textContent = 'Inputs changed. Recalculate the comparison.'; }));
$('#prepare-scenario').onclick = async () => {
  const reviewed = reviewedScenario; if (!reviewed || !selectedAccount || selectedAccount.id !== reviewed.accountId) return;
  $('#prepare-scenario').disabled = true;
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(reviewed.accountId)}/scenario-preview`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ ...reviewed.body, prepareSimulation: true, expectedSourceVersion: reviewed.sourceVersion }) });
    const data = await response.json(); if (reviewed.version !== selectionVersion) return;
    if (!response.ok) { $('#scenario-status').textContent = data.error || 'Could not prepare the simulation.'; $('#prepare-scenario').disabled = false; return; }
    reviewedScenario = null; $('#prepare-scenario').disabled = true; $('#simulation-status').textContent = 'Comparison prepared below. Review and approve the simulation; no money will move.'; await loadSimulations(reviewed.version);
  } catch (_) { if (reviewed.version === selectionVersion) { $('#scenario-status').textContent = 'Could not prepare the simulation.'; $('#prepare-scenario').disabled = false; } }
};

async function loadSimulations(version = selectionVersion) {
  if (!selectedAccount) return; const account = selectedAccount, list = $('#simulation-list');
  try {
    const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/simulations`); const data = await response.json(); if (version !== selectionVersion) return;
    if (!response.ok) { $('#simulation-status').textContent = data.error || 'Could not load simulations.'; return; }
    list.replaceChildren();
    for (const record of data.plans.slice().reverse()) {
      const demo = record.plan.kind === 'what-if-simulation-only';
      const box = document.createElement('article'); box.className = 'simulation-card';
      const heading = document.createElement('h4'); heading.textContent = `Hypothetical simulation · ${record.status.replaceAll('_', ' ')}`;
      const note = document.createElement('p'); note.textContent = demo ? `Simulation only: move the entered expense from ${record.plan.comparison.originalDate} to ${record.plan.comparison.newDate}. Draft low point changes from ${money(record.plan.comparison.baselineMinimumCents)} to ${money(record.plan.comparison.scenarioMinimumCents)}. No money moves; date flexibility, fees and funding are not verified. Expires ${new Date(record.plan.expiresAt).toLocaleString()}.` : `Review each expense below. Expires ${new Date(record.plan.expiresAt).toLocaleString()}. No rail or fee quote is included.`;
      box.append(heading, note); const actions = record.approval ? record.approval.actions : record.plan.actions;
      for (const action of actions) {
        const row = document.createElement('div'); row.className = 'simulation-row'; const label = document.createElement('span'); label.textContent = `${action.name} · ${action.date} · ${money(action.amountCents)} · ${action.status || 'proposed'}`; row.append(label);
        if (record.approval && ['scheduled', 'unknown'].includes(action.status)) {
          const controls = document.createElement('span'); controls.className = 'row-actions simulation-controls';
          const outcome = document.createElement('select'); outcome.setAttribute('aria-label', `Simulated outcome for ${action.name}`);
          const options = action.status === 'unknown' ? [['reconcile_settled', 'Reconcile as completed'], ['reconcile_failed', 'Reconcile as failed']] : [['settled', 'Completion'], ['failed', 'Failure'], ['unknown', 'Unknown']];
          for (const [value, text] of options) { const option = document.createElement('option'); option.value = value; option.textContent = text; outcome.append(option); }
          const run = document.createElement('button'); run.type = 'button'; run.className = 'link-button'; run.textContent = action.status === 'unknown' ? 'Reconcile' : 'Simulate'; run.disabled = !demo && action.status === 'scheduled' && (!safetyReady || !record.approvalReady);
          const send = async chosen => { run.disabled = true; try { const demoOutcome = demo && ['settled', 'failed', 'unknown'].includes(chosen); const suffix = demoOutcome ? 'demo-outcome' : `actions/${encodeURIComponent(action.id)}`; const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/simulations/${encodeURIComponent(record.id)}/${suffix}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ outcome: chosen, actionId: action.id, confirmSimulation: true }) }); const result = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#simulation-status').textContent = result.error || 'Could not update simulation.'; run.disabled = false; return; } $('#simulation-status').textContent = 'Simulation updated. No money moved.'; await loadSimulations(version); } catch (_) { if (version === selectionVersion) { $('#simulation-status').textContent = 'Could not update simulation.'; run.disabled = false; } } };
          run.onclick = () => send(outcome.value); controls.append(outcome, run);
          if (action.status === 'scheduled') { const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'link-button'; cancel.textContent = 'Cancel'; cancel.onclick = () => send('cancelled'); controls.append(cancel); }
          row.append(controls);
        }
        box.append(row);
      }
      if (!record.approval) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'button secondary'; button.textContent = 'Approve this simulation'; button.disabled = !demo && (!safetyReady || !record.approvalReady);
        if (!demo && (!safetyReady || !record.approvalReady)) { const warning = document.createElement('p'); warning.textContent = 'Approval is unavailable until bank and forecast inputs are verified.'; box.append(warning); }
        button.onclick = async () => { button.disabled = true; try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/simulations/${encodeURIComponent(record.id)}/${demo ? 'demo-approve' : 'approve'}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ planHash: record.planHash, confirmSimulation: true }) }); const result = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#simulation-status').textContent = result.error || 'Could not approve simulation.'; button.disabled = false; return; } $('#simulation-status').textContent = 'Simulation approved. No payment was sent.'; await loadSimulations(version); } catch (_) { if (version === selectionVersion) { $('#simulation-status').textContent = 'Could not approve simulation.'; button.disabled = false; } } };
        box.append(button);
      }
      list.append(box);
    }
  } catch (_) { if (version === selectionVersion) $('#simulation-status').textContent = 'Could not load simulations.'; }
}
$('#simulation-form').addEventListener('submit', async event => {
  event.preventDefault(); if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion;
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/simulations`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ startDate: $('#simulation-date').value }) }); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) { $('#simulation-status').textContent = data.error || 'Could not create simulation.'; return; } $('#simulation-status').textContent = 'Simulation created for review. No money moved.'; await loadSimulations(version); } catch (_) { if (version === selectionVersion) $('#simulation-status').textContent = 'Could not create simulation.'; }
});

async function loadReceipt() {
  if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion; $('#receipt-status').textContent = 'Loading simulation results…';
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/receipt`); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) throw new Error(); $('#receipt-status').textContent = `${data.completedActions} simulated completion(s), ${data.failedActions} failure(s), ${data.unknownActions} unknown. No savings attribution is available.`; }
  catch (_) { if (version === selectionVersion) $('#receipt-status').textContent = 'Could not load simulation results.'; }
}
$('#receipt-export').onclick = async () => {
  if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion;
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/receipt.csv`, { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } }); if (version !== selectionVersion) return; if (!response.ok) throw new Error(); const blob = await response.blob(), url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'flowshift-simulations.csv'; link.click(); URL.revokeObjectURL(url); }
  catch (_) { if (version === selectionVersion) $('#receipt-status').textContent = 'Could not export the simulation report.'; }
};

$('#audit-refresh').onclick = async () => {
  if (!selectedAccount) return; const account = selectedAccount, version = selectionVersion; $('#audit-status').textContent = 'Loading activity…';
  try { const response = await apiFetch(`/api/accounts/${encodeURIComponent(account.id)}/audit`); const data = await response.json(); if (version !== selectionVersion) return; if (!response.ok) throw new Error(); const list = $('#audit-list'); list.replaceChildren();
    for (const event of data.events.slice().reverse()) { const row = document.createElement('li'); row.textContent = `${new Date(event.at).toLocaleString()} · ${event.type.replaceAll('.', ' ')}`; list.append(row); }
    $('#audit-status').textContent = data.events.length ? `${data.events.length} activity event(s).` : 'No activity recorded for this account.';
  } catch (_) { if (version === selectionVersion) $('#audit-status').textContent = 'Could not load activity.'; }
};

init();
