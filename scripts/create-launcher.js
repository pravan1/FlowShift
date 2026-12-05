'use strict';
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const shellQuote = value => `'${value.replaceAll("'", "'\\''")}'`;
const command = `${shellQuote(process.execPath)} ${shellQuote(path.join(root, 'scripts', 'launcher.js'))}`;
const appleString = value => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
const program = `on run\n do shell script ${appleString(command)}\nend run`;
if (process.platform !== 'darwin') { console.error('The launcher can only be created on macOS.'); process.exit(1); }
execFileSync('/usr/bin/osacompile', ['-o', path.join(root, 'FlowShift.app'), '-e', program]);
console.log('Created FlowShift.app in the project folder. Double-click it to start FlowShift.');
