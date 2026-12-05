'use strict';

// Local development entry point. Credentials stay on this machine.
const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const result = dotenv.config({ path: path.join(__dirname, '..', '.env'), quiet: true, override: true });
if (result.error && result.error.code !== 'ENOENT') {
  console.error('Could not read the local .env file.');
  process.exit(1);
}
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const { start } = require('../server');
start().catch(err => { console.error(`Cannot start: ${err.message}`); process.exitCode = 1; });
