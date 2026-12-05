'use strict';

// This launcher is for a single local Mac user. Secrets are collected using
// native dialogs and saved only to an ignored, owner-readable .env file.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const dotenv = require('dotenv');
const { createVault } = require('../lib/vault');
const root = path.resolve(__dirname, '..');
const envFile = path.join(root, '.env');

function dialog(script) {
  return execFileSync('/usr/bin/osascript', ['-e', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\r?\n$/, '');
}
function message(text) {
  const safe = text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  try { dialog(`display alert "FlowShift" message "${safe}" buttons {"OK"} default button "OK"`); } catch (_) { /* dismissed */ }
}
function ask(text, hidden = false) {
  const safe = text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  const result = dialog(`text returned of (display dialog "${safe}" default answer "" ${hidden ? 'with hidden answer' : ''} buttons {"Cancel", "Continue"} default button "Continue" with title "FlowShift setup")`);
  if (!result || /[\r\n\0]/.test(result)) throw new Error('Please enter a non-empty value on one line.');
  return result;
}
function setup() {
  if (fs.existsSync(envFile)) return;
  const config = {};
  config.BANNO_CLIENT_ID = ask('Enter your Banno Garden client ID.').trim();
  config.BANNO_CLIENT_SECRET = ask('Enter your Banno Garden client secret.', true);
  config.GOOGLE_CLIENT_ID = ask('Enter your Google OAuth client ID.').trim();
  config.GOOGLE_CLIENT_SECRET = ask('Enter your Google OAuth client secret.', true);
  config.FLOWSHIFT_DATA_PASSPHRASE = ask('Enter your existing local data passphrase (at least 12 characters).', true);
  if (config.FLOWSHIFT_DATA_PASSPHRASE.length < 12) throw new Error('The local data passphrase must be at least 12 characters.');
  const repeated = ask('Enter the same local data passphrase again.', true);
  if (repeated !== config.FLOWSHIFT_DATA_PASSPHRASE) throw new Error('The passphrases did not match.');
  // Check an existing vault before saving a passphrase that cannot open it.
  createVault(path.join(root, '.flowshift', 'vault.json'), config.FLOWSHIFT_DATA_PASSPHRASE);
  config.BANNO_REDIRECT_URI = 'http://localhost:8080/auth/callback';
  const content = '# Local secrets: do not commit or share this file.\n' + Object.entries(config).map(([key, value]) => `${key}='${value}'`).join('\n') + '\n';
  // Verify that dotenv reproduces every value exactly before writing it.
  const parsed = dotenv.parse(content);
  if (Object.entries(config).some(([key, value]) => parsed[key] !== value)) throw new Error('A value could not be stored safely. Please try again.');
  const temporary = path.join(root, `.env.${crypto.randomBytes(12).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(temporary, content, { mode: 0o600, flag: 'wx' });
    // Do not overwrite a file created by another setup session.
    fs.linkSync(temporary, envFile);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function probe() {
  return new Promise(resolve => {
    const request = http.get({ hostname: '127.0.0.1', port: 8080, path: '/api/version', headers: { Host: 'localhost:8080' }, timeout: 1000 }, response => {
      let body = ''; response.on('data', chunk => { body += chunk; if (body.length > 4096) request.destroy(); });
      response.on('end', () => { try { const value = JSON.parse(body); resolve(value.application === 'FlowShift' && value.localVersion === 2 ? 'current' : 'occupied'); } catch (_) { resolve('occupied'); } });
    });
    request.on('timeout', () => request.destroy());
    request.on('error', error => resolve(error.code === 'ECONNREFUSED' ? 'free' : 'occupied'));
  });
}
function stopOlderLocalFlowShift() {
  try {
    const ids = execFileSync('/usr/sbin/lsof', ['-nP', '-t', '-iTCP:8080', '-sTCP:LISTEN'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\s+/);
    if (ids.length !== 1 || !/^\d+$/.test(ids[0])) return false;
    const pid = Number(ids[0]);
    const command = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).trim();
    const cwd = execFileSync('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').find(line => line.startsWith('n'))?.slice(1);
    const exactLauncher = command === `${process.execPath} ${path.join(root, 'scripts', 'dev.js')}`;
    if ((!exactLauncher && !/^(?:\S*\/)?node\s+(?:server\.js|scripts\/dev\.js)$/.test(command)) || cwd !== root) return false;
    const answer = dialog('button returned of (display dialog "An older FlowShift server is running. Close it and start the updated version? Your current sign-in will end." buttons {"Cancel", "Restart FlowShift"} default button "Restart FlowShift" with title "FlowShift")');
    if (answer !== 'Restart FlowShift') return false;
    process.kill(pid, 'SIGTERM');
    return true;
  } catch (_) { return false; }
}
async function main() {
  let existing = await probe();
  if (existing === 'current') { execFileSync('/usr/bin/open', ['http://localhost:8080']); return; }
  if (existing !== 'free' && stopOlderLocalFlowShift()) {
    for (let i = 0; i < 20 && existing !== 'free'; i++) { await new Promise(resolve => setTimeout(resolve, 250)); existing = await probe(); }
  }
  if (existing !== 'free') { message('Port 8080 is already in use. Close the application using that port, then open FlowShift again.'); return; }
  setup();
  const child = spawn(process.execPath, [path.join(root, 'scripts', 'dev.js')], { cwd: root, detached: true, stdio: 'ignore' });
  child.unref();
  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 500));
    const status = await probe();
    if (status === 'current') { execFileSync('/usr/bin/open', ['http://localhost:8080']); return; }
    if (status === 'occupied') { message('Another application is using port 8080. Stop it before starting FlowShift.'); return; }
    try { process.kill(child.pid, 0); } catch (_) { break; }
  }
  message('FlowShift could not start. Check your local .env settings and dependencies, then try again.');
}
main().catch(error => {
  // Dialog cancellation and setup failures never print user-entered values.
  if (error?.status !== 1) message(error?.message?.startsWith('The local data passphrase') || error?.message?.startsWith('Cannot open local data vault') || error?.message?.startsWith('The passphrases') ? error.message : 'Setup was not completed. Open FlowShift to try again.');
});
