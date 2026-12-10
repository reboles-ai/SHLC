'use strict';
const path = require('path');
const express = require('express');
const { open, audit } = require('./src/db');
const { makeAuth, requireRole, sameOrigin } = require('./src/auth');
const { TEMPLATES, SESSION_TYPES } = require('./src/templates');
const { transcribe } = require('./src/transcribe');
const { draftNote } = require('./src/draft');
const { scan } = require('./src/safety');
const views = require('./src/views');

const RESIDENT_RE = /^[A-Za-z0-9-]{1,12}$/;
const NOTE_SQL = `SELECT n.*, s.name AS author_name, s.credentials AS author_credentials
  FROM notes n LEFT JOIN staff s ON s.email = n.author_email`;

function createApp(env = process.env) {
  const db = open(env.DATA_DIR || path.join(__dirname, 'data'));
  const app = express();
  app.locals.views = views;
  app.locals.db = db;
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': 'no-store',
      'Strict-Transport-Security': 'max-age=31536000',
      'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
    });
    next();
  });
  app.get('/healthz', (req, res) => res.send('ok'));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(sameOrigin);
  app.use(makeAuth(db, env));

  const flash = (req) => (typeof req.query.m === 'string' ? req.query.m.slice(0, 120) : '');
  const now = () => new Date().toISOString();
  const getNote = (id) => db.prepare(`${NOTE_SQL} WHERE n.id = ?`).get(Number(id));

  /** Loads the note and checks access: authors see their own; supervisors and admins see all. */
  function loadNote(req, res, { authorOnly = false } = {}) {
    const n = getNote(req.params.id);
    const isAuthor = n && n.author_email === req.user.email;
    if (!n || (!isAuthor && (authorOnly || req.user.role === 'staff'))) {
      res.status(404).send(views.message('Not found', 'That note does not exist or is not yours.'));
      return null;
    }
    return n;
  }

  /** Transcript -> AI draft + keyword safety net. Leaves the transcript saved if drafting fails so it can be retried. */
  async function makeDraft(n, transcript, actor) {
    const keywordFlags = scan(transcript);
    db.prepare('UPDATE notes SET transcript = ?, updated_at = ?, error = NULL WHERE id = ?').run(transcript, now(), n.id);
    try {
      const d = await draftNote(n, transcript, env);
      const aiFlags = (d.risk_flags || []).map((f) => ({ ...f, source: 'ai' }));
      const flags = [...aiFlags, ...keywordFlags.filter((k) => !aiFlags.some((a) => a.evidence.includes(k.evidence.slice(0, 40))))];
      db.prepare(`UPDATE notes SET status = 'draft', sections = ?, risk_flags = ?, missing_info = ?, drafted_by = ?, updated_at = ? WHERE id = ?`)
        .run(JSON.stringify(d.sections), JSON.stringify(flags), JSON.stringify(d.missing_info || []), d.drafted_by, now(), n.id);
      audit(db, actor, 'drafted', n.id, `${d.drafted_by}; ${flags.length} risk flag(s)`);
    } catch (e) {
      db.prepare('UPDATE notes SET error = ?, risk_flags = ?, updated_at = ? WHERE id = ?')
        .run(`Drafting failed: ${e.message}`.slice(0, 300), JSON.stringify(keywordFlags), now(), n.id);
      audit(db, actor, 'draft_failed', n.id, e.message.slice(0, 200));
      throw e;
    }
  }

  app.get('/', (req, res) => {
    const notes = db.prepare(`${NOTE_SQL} WHERE n.author_email = ? AND (n.status != 'signed' OR n.id IN
      (SELECT id FROM notes WHERE author_email = ? AND status = 'signed' ORDER BY signed_at DESC LIMIT 30)) ORDER BY n.created_at DESC`)
      .all(req.user.email, req.user.email);
    res.send(views.home(req.user, notes, flash(req)));
  });

  app.get('/notes/new', (req, res) => res.send(views.newForm(req.user)));

  app.post('/notes', (req, res) => {
    const b = req.body;
    const err = !RESIDENT_RE.test(b.resident_ref || '') ? 'Resident ID or initials: 1-12 letters, numbers or dashes. Never a full name.'
      : !(b.session_type in SESSION_TYPES) ? 'Choose a session type.'
        : !(b.template in TEMPLATES) ? 'Choose a note format.'
          : !/^\d{4}-\d{2}-\d{2}$/.test(b.session_date || '') ? 'Enter the session date.'
            : b.consent !== '1' ? 'Confirm consent to record. If there is no consent, continue and type your notes instead.' : '';
    if (err) return res.status(400).send(views.newForm(req.user, err, b));
    const r = db.prepare(`INSERT INTO notes (author_email, resident_ref, session_type, template, session_date, consent, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, 'new', ?, ?)`).run(req.user.email, b.resident_ref.toUpperCase(), b.session_type, b.template, b.session_date, now(), now());
    audit(db, req.user.email, 'created', r.lastInsertRowid, `consent confirmed; ${b.session_type}`);
    res.redirect(`/notes/${r.lastInsertRowid}/record`);
  });

  app.get('/notes/:id/record', (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status !== 'new') return res.redirect(`/notes/${n.id}`);
    res.send(views.record(req.user, n));
  });

  // Audio arrives as the raw request body, is transcribed from memory and is never written to disk.
  app.post('/notes/:id/audio', express.raw({ type: ['audio/*', 'video/webm', 'application/octet-stream'], limit: env.MAX_AUDIO || '150mb' }), async (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status !== 'new') return res.status(409).json({ error: 'This note already has a draft.' });
    if (!Buffer.isBuffer(req.body) || req.body.length < 1000) return res.status(400).json({ error: 'The recording was empty. Try again.' });
    const minutes = Math.round(Number(req.query.seconds || 0) / 60);
    if (minutes) db.prepare('UPDATE notes SET duration_min = ? WHERE id = ?').run(minutes, n.id);
    let transcript;
    try {
      transcript = await transcribe(req.body, req.get('content-type'), env);
      audit(db, req.user.email, 'transcribed', n.id, `${Math.round(req.body.length / 1024)} KB audio, discarded after transcription`);
    } catch (e) {
      audit(db, req.user.email, 'transcribe_failed', n.id, e.message.slice(0, 200));
      return res.status(502).json({ error: `${e.message} Your recording is still on this screen: press Upload again.` });
    }
    if (!transcript.trim()) return res.status(422).json({ error: 'No speech was heard in the recording.' });
    try {
      await makeDraft({ ...n, duration_min: minutes || null }, transcript, req.user.email);
    } catch {
      // Transcript is saved; the note page offers a retry.
    }
    res.json({ redirect: `/notes/${n.id}` });
  });

  app.post('/notes/:id/text', async (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    const text = String(req.body.transcript || '').trim();
    if (n.status !== 'new' || !text) return res.redirect(`/notes/${n.id}`);
    audit(db, req.user.email, 'typed_notes', n.id, `${text.length} characters`);
    try { await makeDraft(n, text, req.user.email); } catch { /* shown on the note page */ }
    res.redirect(`/notes/${n.id}`);
  });

  app.post('/notes/:id/redraft', async (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status === 'new' && n.transcript) { try { await makeDraft(n, n.transcript, req.user.email); } catch { /* shown */ } }
    res.redirect(`/notes/${n.id}`);
  });

  app.get('/notes/:id', (req, res) => {
    const n = loadNote(req, res);
    if (!n) return;
    if (n.author_email !== req.user.email) audit(db, req.user.email, 'viewed', n.id);
    const addenda = db.prepare('SELECT * FROM addenda WHERE note_id = ? ORDER BY at').all(n.id);
    res.send(views.noteView(req.user, n, addenda));
  });

  const sectionsFrom = (n, body) => Object.fromEntries(TEMPLATES[n.template].sections.map(([k]) => [k, String(body[`s_${k}`] ?? '').slice(0, 8000)]));

  app.post('/notes/:id/save', (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status !== 'draft') return res.redirect(`/notes/${n.id}`);
    db.prepare('UPDATE notes SET sections = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(sectionsFrom(n, req.body)), now(), n.id);
    audit(db, req.user.email, 'edited', n.id);
    res.redirect(`/notes/${n.id}?m=Draft saved.`);
  });

  app.post('/notes/:id/sign', (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status !== 'draft') return res.redirect(`/notes/${n.id}`);
    const sections = req.body[`s_${TEMPLATES[n.template].sections[0][0]}`] !== undefined ? sectionsFrom(n, req.body) : JSON.parse(n.sections || '{}');
    db.prepare('UPDATE notes SET sections = ? WHERE id = ?').run(JSON.stringify(sections), n.id);
    const fresh = getNote(n.id);
    if (req.body.attest !== '1') return res.status(400).send(views.noteView(req.user, fresh, [], 'Your edits are saved. Tick the review statement to sign.'));
    if (Object.values(sections).some((v) => /^\[Test draft/.test(v))) {
      return res.status(400).send(views.noteView(req.user, fresh, [], 'Replace the test placeholder text before signing.'));
    }
    const keep = env.KEEP_TRANSCRIPT === '1';
    db.prepare(`UPDATE notes SET status = 'signed', signed_at = ?, updated_at = ?${keep ? '' : ', transcript = NULL'} WHERE id = ?`).run(now(), now(), n.id);
    audit(db, req.user.email, 'signed', n.id, keep ? 'transcript kept' : 'transcript deleted');
    res.redirect('/?m=Note signed.');
  });

  app.post('/notes/:id/discard', (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status === 'signed') return res.redirect(`/notes/${n.id}`);
    db.prepare('DELETE FROM notes WHERE id = ?').run(n.id);
    audit(db, req.user.email, 'discarded', n.id, `Resident ${n.resident_ref}, ${n.session_date}`);
    res.redirect('/?m=Session discarded.');
  });

  app.post('/notes/:id/addendum', (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    const text = String(req.body.text || '').trim().slice(0, 4000);
    if (n.status === 'signed' && text) {
      db.prepare('INSERT INTO addenda (note_id, author_email, at, text) VALUES (?, ?, ?, ?)').run(n.id, req.user.email, now(), text);
      audit(db, req.user.email, 'addendum', n.id);
    }
    res.redirect(`/notes/${n.id}`);
  });

  app.get('/review', requireRole('supervisor', 'admin'), (req, res) => {
    const f = ['open', 'unreviewed', 'flags', 'all'].includes(req.query.f) ? req.query.f : 'open';
    const where = { open: "n.status != 'signed'", unreviewed: "n.status = 'signed' AND n.reviewed_at IS NULL", flags: "n.risk_flags NOT IN ('[]', '') AND n.risk_flags IS NOT NULL", all: '1=1' }[f];
    const notes = db.prepare(`${NOTE_SQL} WHERE ${where} ORDER BY n.created_at DESC LIMIT 300`).all();
    res.send(views.review(req.user, notes, f));
  });

  app.post('/notes/:id/review', requireRole('supervisor', 'admin'), (req, res) => {
    const n = loadNote(req, res);
    if (!n) return;
    if (n.author_email === req.user.email) return res.status(403).send(views.message('Not allowed', 'You cannot review your own note.'));
    if (n.status === 'signed' && !n.reviewed_at) {
      db.prepare('UPDATE notes SET reviewed_by = ?, reviewed_at = ?, review_comment = ? WHERE id = ?')
        .run(req.user.email, now(), String(req.body.comment || '').slice(0, 300), n.id);
      audit(db, req.user.email, 'reviewed', n.id);
    }
    res.redirect('/review?f=unreviewed');
  });

  app.get('/admin', requireRole('admin'), (req, res) => {
    res.send(views.admin(req.user, db.prepare('SELECT * FROM staff ORDER BY active DESC, name').all(),
      db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 200').all(), flash(req)));
  });

  app.post('/admin/staff', requireRole('admin'), (req, res) => {
    const { name, email, credentials, role } = req.body;
    if (!name || !/^[^@\s]+@[^@\s]+$/.test(email || '') || !['staff', 'supervisor', 'admin'].includes(role)) return res.redirect('/admin?m=Check the staff details.');
    db.prepare(`INSERT INTO staff (email, name, credentials, role) VALUES (?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET name = excluded.name, credentials = excluded.credentials, role = excluded.role, active = 1`)
      .run(email.toLowerCase().trim(), name.trim(), (credentials || '').trim(), role);
    audit(db, req.user.email, 'staff_saved', null, `${email} as ${role}`);
    res.redirect('/admin?m=Staff saved.');
  });

  app.post('/admin/staff/:email/toggle', requireRole('admin'), (req, res) => {
    db.prepare('UPDATE staff SET active = 1 - active WHERE email = ?').run(req.params.email);
    audit(db, req.user.email, 'staff_toggled', null, req.params.email);
    res.redirect('/admin');
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3001);
  createApp().listen(port, () => console.log(`SHLC Scribe on http://localhost:${port}`));
}

module.exports = { createApp };
