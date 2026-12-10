'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const NOTE_COLUMNS = {
  start_time: 'TEXT', end_time: 'TEXT', place: 'TEXT', plan_goal: 'TEXT',
  service_code: 'TEXT', units: 'INTEGER', dx_codes: 'TEXT', z_suggestions: 'TEXT', asam: 'TEXT',
  content_hash: 'TEXT', payer: 'TEXT', loc: 'TEXT',
};

function open(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, 'scribe.db'));
  // Azure App Service keeps /home on a network share, where WAL mode is not supported.
  db.pragma(`journal_mode = ${process.env.WEBSITE_SITE_NAME ? 'DELETE' : 'WAL'}`);
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS staff (
      email TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      credentials TEXT,
      role TEXT NOT NULL CHECK (role IN ('staff','supervisor','admin')),
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY,
      author_email TEXT NOT NULL,
      resident_ref TEXT NOT NULL,
      session_type TEXT NOT NULL,
      template TEXT NOT NULL,
      session_date TEXT NOT NULL,
      duration_min INTEGER,
      consent INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('new','draft','signed')),
      transcript TEXT,
      sections TEXT,
      risk_flags TEXT,
      missing_info TEXT,
      drafted_by TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      signed_at TEXT,
      reviewed_by TEXT, reviewed_at TEXT, review_comment TEXT
    );
    CREATE INDEX IF NOT EXISTS notes_author ON notes(author_email, created_at);
    CREATE TABLE IF NOT EXISTS addenda (
      id INTEGER PRIMARY KEY,
      note_id INTEGER NOT NULL REFERENCES notes(id),
      author_email TEXT NOT NULL,
      at TEXT NOT NULL,
      text TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY,
      at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      note_id INTEGER,
      detail TEXT
    );
  `);
  const have = new Set(db.prepare('PRAGMA table_info(notes)').all().map((c) => c.name));
  for (const [col, type] of Object.entries(NOTE_COLUMNS)) if (!have.has(col)) db.exec(`ALTER TABLE notes ADD COLUMN ${col} ${type}`);
  return db;
}

function audit(db, actor, action, noteId, detail) {
  db.prepare('INSERT INTO audit (at, actor, action, note_id, detail) VALUES (?, ?, ?, ?, ?)')
    .run(new Date().toISOString(), actor, action, noteId ?? null, detail ?? null);
}

module.exports = { open, audit };
