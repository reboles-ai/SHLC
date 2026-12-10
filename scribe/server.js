'use strict';
const path = require('path');
const express = require('express');
const { open, audit } = require('./src/db');
const { makeAuth, requireRole, sameOrigin } = require('./src/auth');
const { TEMPLATES, SESSION_TYPES, PLACES, ASAM, isPeer } = require('./src/templates');
const { ICD10, F_CODES, SERVICES, PAYERS, LOC, PEER_CAP, serviceFor } = require('./src/codes');
const { checkNote, noteHash, minutesBetween, parse } = require('./src/checks');
const { transcribe } = require('./src/transcribe');
const { draftNote } = require('./src/draft');
const { scan } = require('./src/safety');
const views = require('./src/views');

const RESIDENT_RE = /^[A-Za-z0-9-]{1,12}$/;
const TIME_RE = /^\d\d:\d\d$/;
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).map(String);
const addMinutes = (hhmm, mins) => {
  const t = (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + mins) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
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
  // Test mode only: switch the signed-in test user. Refused on Azure by makeAuth.
  if (env.AUTH_MODE === 'dev') {
    app.post('/dev/as', (req, res) => {
      const email = String(req.body.email || '').toLowerCase();
      res.set('Set-Cookie', `dev_user=${encodeURIComponent(email)}; Path=/; SameSite=Strict; HttpOnly`);
      res.redirect('/');
    });
  }
  app.use(makeAuth(db, env));
  if (env.AUTH_MODE === 'dev') {
    app.use((req, res, next) => {
      res.locals.devUsers = [...db.prepare('SELECT email, name, role FROM staff WHERE active = 1 ORDER BY role, name').all(),
        ...(env.ADMIN_EMAILS || '').split(',').filter(Boolean).map((e) => ({ email: e.trim(), name: 'Test Admin', role: 'admin' }))];
      views.setDev(res.locals.devUsers);
      next();
    });
  }

  // Minimum necessary: sessions created but never recorded or typed are removed after 7 days.
  const purge = () => {
    const old = new Date(Date.now() - 7 * 864e5).toISOString();
    const r = db.prepare("DELETE FROM notes WHERE status = 'new' AND created_at < ?").run(old);
    if (r.changes) audit(db, 'system', 'purged_abandoned', null, `${r.changes} unrecorded session(s) older than 7 days`);
  };
  purge();
  setInterval(purge, 36e5).unref();
  app.locals.idle = { minutes: Number(env.IDLE_MINUTES || 15), logout: env.AUTH_MODE === 'dev' ? '/locked' : '/.auth/logout?post_logout_redirect_uri=/' };
  views.setIdle(app.locals.idle);
  app.get('/locked', (req, res) => res.send(views.message('Signed out for inactivity', 'Your session was locked after inactivity to protect resident information. Refresh to sign in again.')));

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
      const d = await draftNote({ ...n, dx: parse(n.dx_codes, []) }, transcript, env);
      const aiFlags = (d.risk_flags || []).map((f) => ({ ...f, source: 'ai' }));
      const flags = [...aiFlags, ...keywordFlags.filter((k) => !aiFlags.some((a) => a.evidence.includes(k.evidence.slice(0, 40))))];
      db.prepare(`UPDATE notes SET status = 'draft', sections = ?, risk_flags = ?, missing_info = ?, drafted_by = ?, asam = ?, z_suggestions = ?, updated_at = ? WHERE id = ?`)
        .run(JSON.stringify(d.sections), JSON.stringify(flags), JSON.stringify(d.missing_info || []), d.drafted_by,
          JSON.stringify(d.asam_dimensions || []), JSON.stringify(d.z_codes || []), now(), n.id);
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

  app.get('/notes/new', (req, res) => res.send(views.newForm(req.user, '', {}, env.RAS_LEVEL)));

  app.post('/notes', (req, res) => {
    const b = req.body;
    const dx = list(b.dx).filter((c) => F_CODES.includes(c));
    const err = !RESIDENT_RE.test(b.resident_ref || '') ? 'Resident ID or initials: 1-12 letters, numbers or dashes. Never a full name.'
      : !(b.session_type in SESSION_TYPES) ? 'Choose a session type.'
        : !(b.template in TEMPLATES) ? 'Choose a note format.'
          : !/^\d{4}-\d{2}-\d{2}$/.test(b.session_date || '') ? 'Enter the session date.'
            : !TIME_RE.test(b.start_time || '') ? 'Enter the start time.'
              : !(b.place in PLACES) ? 'Choose where the service took place.'
                : !(b.payer in PAYERS) ? 'Choose the payer.'
                  : b.payer === 'mcd_ras' && !(b.loc in LOC) ? 'Choose the residential level of care.'
                    : TEMPLATES[b.template].supervisorOnly && req.user.role === 'staff' ? 'Only a supervising clinician can write the weekly service plan review summary.'
                      : b.consent !== '1' ? 'Confirm consent to record. If there is no consent, continue and type your notes instead.' : '';
    if (err) return res.status(400).send(views.newForm(req.user, err, { ...b, dx }, env.RAS_LEVEL));
    const code = SESSION_TYPES[b.session_type].code;
    const r = db.prepare(`INSERT INTO notes (author_email, resident_ref, session_type, template, session_date, start_time, place, plan_goal,
      dx_codes, service_code, payer, loc, consent, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'new', ?, ?)`)
      .run(req.user.email, b.resident_ref.toUpperCase(), b.session_type, b.template, b.session_date, b.start_time, b.place,
        String(b.plan_goal || '').trim().slice(0, 300), JSON.stringify(dx), code, b.payer, b.payer === 'mcd_ras' ? b.loc : null, now(), now());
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
    if (minutes) {
      const svc = serviceFor(n.service_code, minutes, n.payer);
      db.prepare('UPDATE notes SET duration_min = ?, end_time = ?, service_code = ?, units = ? WHERE id = ?')
        .run(minutes, addMinutes(n.start_time, minutes), svc.code, svc.units, n.id);
    }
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
    if (n.status === 'signed' && n.content_hash !== noteHash(n)) audit(db, 'system', 'integrity_mismatch', n.id);
    res.send(views.noteView(req.user, n, addenda));
  });

  /** Applies the review form: sections, times, codes, ASAM. Recomputes units from the times. */
  function applyForm(n, b) {
    const sections = Object.fromEntries(TEMPLATES[n.template].sections.map(([k]) => [k, String(b[`s_${k}`] ?? '').slice(0, 8000)]));
    const start = TIME_RE.test(b.start_time || '') ? b.start_time : n.start_time;
    const end = TIME_RE.test(b.end_time || '') ? b.end_time : n.end_time;
    const code = b.service_code in SERVICES ? b.service_code : n.service_code;
    const payer = b.payer in PAYERS ? b.payer : n.payer;
    const loc = payer === 'mcd_ras' ? (b.loc in LOC ? b.loc : n.loc) : null;
    const svc = serviceFor(code, minutesBetween(start, end), payer);
    const dx = [...list(b.dx).filter((c) => F_CODES.includes(c)), ...list(b.z).filter((c) => c in ICD10 && c.startsWith('Z'))];
    const asam = list(b.asam).map(Number).filter((d) => d in ASAM);
    db.prepare(`UPDATE notes SET sections = ?, start_time = ?, end_time = ?, duration_min = ?, service_code = ?, units = ?, dx_codes = ?, asam = ?,
      plan_goal = ?, payer = ?, loc = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(sections), start, end, Math.max(0, minutesBetween(start, end)) || null, svc.code, svc.units,
        JSON.stringify([...new Set(dx)]), JSON.stringify(asam), String(b.plan_goal ?? n.plan_goal ?? '').trim().slice(0, 300), payer, loc, now(), n.id);
    return getNote(n.id);
  }

  app.post('/notes/:id/save', (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status !== 'draft') return res.redirect(`/notes/${n.id}`);
    applyForm(n, req.body);
    audit(db, req.user.email, 'edited', n.id);
    res.redirect(`/notes/${n.id}?m=Draft saved.`);
  });

  app.post('/notes/:id/sign', (req, res) => {
    const n = loadNote(req, res, { authorOnly: true });
    if (!n) return;
    if (n.status !== 'draft') return res.redirect(`/notes/${n.id}`);
    const fresh = req.body.start_time !== undefined ? applyForm(n, req.body) : n;
    audit(db, req.user.email, 'edited', n.id);
    const missing = checkNote(fresh).filter((c) => !c.ok);
    if (missing.length) return res.status(400).send(views.noteView(req.user, fresh, [], `Your edits are saved. Complete before signing: ${missing.map((m) => m.label).join('; ')}.`));
    if (req.body.attest !== '1') return res.status(400).send(views.noteView(req.user, fresh, [], 'Your edits are saved. Tick the review statement to sign.'));
    const keep = env.KEEP_TRANSCRIPT === '1';
    const signedAt = now();
    const hash = noteHash({ ...fresh, signed_at: signedAt });
    db.prepare(`UPDATE notes SET status = 'signed', signed_at = ?, content_hash = ?, updated_at = ?${keep ? '' : ', transcript = NULL'} WHERE id = ?`)
      .run(signedAt, hash, now(), n.id);
    audit(db, req.user.email, 'signed', n.id, `${keep ? 'transcript kept' : 'transcript deleted'}; integrity ${hash.slice(0, 12)}`);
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

  /**
   * Weekly clinically directed hours for WV Medicaid residential residents (BMS Chapter 504.18).
   * Counts signed, coded sessions. Peer hours count toward no more than 25% of the weekly minimum.
   */
  app.get('/hours', requireRole('supervisor', 'admin'), (req, res) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: process.env.TZ || 'America/New_York' });
    const pick = /^\d{4}-\d{2}-\d{2}$/.test(req.query.week || '') ? req.query.week : today;
    const d = new Date(`${pick}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const monday = d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 6);
    const sunday = d.toISOString().slice(0, 10);
    const rows = db.prepare(`SELECT resident_ref, session_type, duration_min, loc, session_date FROM notes
      WHERE status = 'signed' AND payer = 'mcd_ras' AND service_code != 'NB' AND session_date BETWEEN ? AND ? ORDER BY session_date`).all(monday, sunday);
    const byRes = new Map();
    for (const r of rows) {
      const x = byRes.get(r.resident_ref) || { resident: r.resident_ref, loc: r.loc, clinical: 0, peer: 0, sessions: 0 };
      if (isPeer(r.session_type)) x.peer += r.duration_min || 0; else x.clinical += r.duration_min || 0;
      x.loc = r.loc || x.loc;
      x.sessions += 1;
      byRes.set(r.resident_ref, x);
    }
    const residents = [...byRes.values()].map((x) => {
      const level = LOC[x.loc];
      const min = level ? level.minHours : null;
      const peerCountable = min ? Math.min(x.peer / 60, min * PEER_CAP) : x.peer / 60;
      const countable = x.clinical / 60 + peerCountable;
      return { ...x, level, min, peerHours: x.peer / 60, clinicalHours: x.clinical / 60, peerCountable, countable,
        meets: min ? countable >= min : null, over: level && level.maxHours ? countable > level.maxHours : false };
    }).sort((a, b) => a.resident.localeCompare(b.resident));
    audit(db, req.user.email, 'viewed_hours', null, `week of ${monday}`);
    res.send(views.hours(req.user, residents, monday, sunday));
  });

  app.get('/admin', requireRole('admin'), (req, res) => {
    res.send(views.admin(req.user, db.prepare('SELECT * FROM staff ORDER BY active DESC, name').all(),
      db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 200').all(), flash(req)));
  });

  app.get('/admin/audit.csv', requireRole('admin'), (req, res) => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = db.prepare('SELECT * FROM audit ORDER BY id').all();
    audit(db, req.user.email, 'audit_exported', null, `${rows.length} rows`);
    res.set({ 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="scribe-audit-log.csv"' });
    res.send(['at,actor,action,note_id,detail', ...rows.map((r) => [r.at, r.actor, r.action, r.note_id, r.detail].map(q).join(','))].join('\n'));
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
