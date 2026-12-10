'use strict';
/**
 * Test mode for trying Scribe on your own computer. No real AI or transcription is used,
 * and no data leaves the computer. Never use real resident information in test mode.
 * Start: npm run dev   then open http://localhost:3001
 */
const path = require('path');
const env = {
  ...process.env,
  AUTH_MODE: 'dev',
  DEV_USER: 'admin@test.shlc',
  ADMIN_EMAILS: 'admin@test.shlc',
  TRANSCRIBE_PROVIDER: 'mock',
  DRAFT_PROVIDER: 'mock',
  RAS_LEVEL: process.env.RAS_LEVEL || '3.5',
  DATA_DIR: process.env.DATA_DIR || path.join(__dirname, 'data-test'),
};
const { createApp } = require('./server');
const app = createApp(env);
const db = app.locals.db;
const seed = db.prepare(`INSERT INTO staff (email, name, credentials, role) VALUES (?, ?, ?, ?)
  ON CONFLICT(email) DO NOTHING`);
seed.run('peer@test.shlc', 'Test Peer Specialist', 'CPRS', 'staff');
seed.run('counselor@test.shlc', 'Test Counselor', 'LSW', 'staff');
seed.run('supervisor@test.shlc', 'Test Supervisor', 'LICSW', 'supervisor');
const port = Number(process.env.PORT || 3001);
app.listen(port, () => {
  console.log(`\nSHLC Scribe TEST MODE: open http://localhost:${port}`);
  console.log('Switch test users with the bar at the top of each page. Test data is saved in the data-test folder.');
  console.log('Press Ctrl+C to stop.\n');
});
