'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
function optimizeDraft(problem) {
  const encoded = JSON.stringify(problem);
  if (!encoded || Buffer.byteLength(encoded) > 120000) return Promise.reject(new Error('Optimization request is too large.'));
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(ROOT, '.venv', 'bin', 'python'), [path.join(ROOT, 'optimizer', 'solve.py')], { stdio: ['pipe', 'pipe', 'pipe'], timeout: 20000 });
    let output = '', failed = false;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 200000) { failed = true; child.kill(); } });
    // Do not log input or subprocess diagnostics, which might include sensitive data.
    child.stderr.resume();
    child.on('error', () => { failed = true; reject(new Error('Optimizer is unavailable.')); });
    child.on('close', code => {
      if (failed) return reject(new Error('Optimizer is unavailable.'));
      try { const result = JSON.parse(output); if (code !== 0 || result.error) return reject(new Error('Invalid optimization inputs.')); resolve(result); }
      catch (_) { reject(new Error('Optimizer returned an invalid response.')); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(encoded);
  });
}
module.exports = { optimizeDraft };
