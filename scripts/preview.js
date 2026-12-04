'use strict';

// A local visual preview with no bank connection or financial data.
const express = require('express');
const path = require('node:path');
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (req.get('host') !== 'localhost:8081') return res.sendStatus(403);
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
  next();
});
app.get('/api/session', (req, res) => res.json({ connected: false, build: 3, preview: true }));
app.use(express.static(path.join(__dirname, '..', 'static')));
app.listen(8081, '127.0.0.1', () => console.log('FlowShift visual preview: http://localhost:8081'));
