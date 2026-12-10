'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { scan } = require('../src/safety');
const { formatAzure } = require('../src/transcribe');
const { schemaFor } = require('../src/draft');
const { serviceFor } = require('../src/codes');
const { noteHash } = require('../src/checks');

test('keyword safety net catches risk statements', () => {
  const f = scan("Speaker 2: I don't want to be here anymore. Speaker 1: Okay.\nSpeaker 2: I relapsed Friday.");
  assert.deepEqual(f.map((x) => x.type), ['Suicide / self-harm', 'Overdose / use']);
  assert.deepEqual(scan('We talked about the job fair.'), []);
});
test('Azure phrases become speaker lines', () => {
  const out = formatAzure({ phrases: [{ speaker: 1, text: 'Hi.' }, { speaker: 1, text: 'How are you?' }, { speaker: 2, text: 'Good.' }] });
  assert.equal(out, 'Speaker 1: Hi. How are you?\nSpeaker 2: Good.');
});
test('draft schema requires every template section', () => {
  const s = schemaFor('soap');
  assert.deepEqual(s.properties.sections.required, ['subjective', 'objective', 'assessment', 'necessity', 'plan']);
  assert.ok(!s.properties.z_codes.items.properties.code.enum.some((c) => c.startsWith('F')), 'AI can only suggest Z codes');
  assert.equal(s.additionalProperties, false);
});

test('units follow the payer: WV Medicaid whole units, residential bundled, commercial 8-minute rule', () => {
  assert.deepEqual(serviceFor('H0038', 22, 'mcd'), { code: 'H0038', units: 1, basis: 'whole' }, 'no 8-minute rule for WV Medicaid');
  assert.equal(serviceFor('H0038', 14, 'mcd').units, 0);
  assert.equal(serviceFor('H0004', 59, 'mcd').units, 3);
  assert.deepEqual(serviceFor('H2011', 40, 'mcd'), { code: 'H2011', units: 0, basis: 'monthly' }, 'rounding codes are totaled monthly');
  assert.deepEqual(serviceFor('H0038', 50, 'mcd_ras'), { code: 'H0038', units: 0, basis: 'bundled' });
  assert.equal(serviceFor('H0038', 25, 'commercial').units, 2);
  assert.equal(serviceFor('H0038', 7, 'commercial').units, 0);
  assert.equal(serviceFor('TIME', 45, 'mcd').code, '90834');
  assert.equal(serviceFor('TIME', 60, 'commercial').code, '90837');
});

let server, base, dir;
const as = (user) => async (url, body) => {
  const res = await fetch(base + url, {
    method: body ? 'POST' : 'GET', redirect: 'manual',
    headers: { 'x-dev-user': user, ...(body ? { 'content-type': 'application/x-www-form-urlencoded', origin: base } : {}) },
    body: body ? new URLSearchParams(Object.entries(body).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]))) : undefined,
  });
  return { status: res.status, text: await res.text(), res };
};
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scribe-'));
  const app = createApp({ AUTH_MODE: 'dev', ADMIN_EMAILS: 'admin@x.org', DATA_DIR: dir, TRANSCRIBE_PROVIDER: 'mock', DRAFT_PROVIDER: 'mock' });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('full flow: consent, record, draft, sign, lock, review', async () => {
  const admin = as('admin@x.org'), peer = as('jenna@x.org'), sup = as('sup@x.org'), other = as('erica@x.org');
  const db = server._events.request.locals.db;
  assert.equal((await peer('/')).status, 403, 'unknown accounts are refused');
  await admin('/admin/staff', { email: 'sup@x.org', name: 'Sup', role: 'supervisor' });
  await admin('/admin/staff', { email: 'jenna@x.org', name: 'Jenna Test', credentials: 'CPRS', role: 'staff' });
  await admin('/admin/staff', { email: 'erica@x.org', name: 'Erica Test', role: 'staff' });
  assert.equal((await peer('/review')).status, 403, 'staff cannot open review');

  const form = { resident_ref: 'R-12', session_type: 'Peer recovery support - individual', template: 'peer', session_date: '2026-12-09',
    start_time: '14:00', place: '55', plan_goal: 'Goal 2: relapse prevention plan', payer: 'mcd', consent: '1' };
  assert.equal((await peer('/notes', { ...form, resident_ref: 'John Smith' })).status, 400, 'names are rejected');
  assert.equal((await peer('/notes', { ...form, consent: '' })).status, 400, 'consent is required');
  assert.equal((await peer('/notes', form)).status, 302);
  const id = db.prepare('SELECT id FROM notes').get().id;

  const upload = (user, bytes) => fetch(`${base}/notes/${id}/audio?seconds=1500`, {
    method: 'POST', headers: { 'x-dev-user': user, origin: base, 'content-type': 'audio/webm' }, body: Buffer.alloc(bytes, 1) });
  assert.equal((await upload('erica@x.org', 5000)).status, 404, 'another staff member cannot upload to my note');
  assert.equal((await upload('jenna@x.org', 10)).status, 400, 'empty recordings are refused');
  const up = await upload('jenna@x.org', 5000);
  assert.deepEqual(await up.json(), { redirect: `/notes/${id}` });
  let n = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  assert.equal(n.status, 'draft'); assert.equal(n.duration_min, 25); assert.match(n.transcript, /sober 47 days/);
  assert.deepEqual([n.end_time, n.service_code, n.units], ['14:25', 'H0038', 1], 'WV Medicaid: 25 minutes is 1 whole unit');
  assert.equal(JSON.parse(n.z_suggestions)[0].code, 'Z59.82');
  assert.equal(fs.readdirSync(dir).filter((f) => !f.startsWith('scribe.db')).length, 0, 'no audio file is written');

  assert.equal((await other(`/notes/${id}`)).status, 404, 'staff cannot see other staff notes');
  assert.match((await sup(`/notes/${id}`)).text, /Peer Recovery Support Note/, 'supervisors can see all notes');

  await peer(`/notes/${id}/sign`, { attest: '1' });
  assert.equal(db.prepare('SELECT status FROM notes WHERE id = ?').get(id).status, 'draft', 'test placeholders block signing');
  const sections = { s_goal: 'Goal 2.', s_interventions: 'Used shared lived experience.', s_response: 'Engaged; progressing.',
    s_necessity: 'Cravings and no transport to court; continued services needed.', s_plan: 'Meet Thursday 2 PM.',
    start_time: '14:00', end_time: '14:25', service_code: 'H0038', plan_goal: 'Goal 2: relapse prevention plan', asam: ['5', '6'], z: 'Z59.82' };
  let r = await peer(`/notes/${id}/sign`, { ...sections, attest: '1' });
  assert.equal(r.status, 400); assert.match(r.text, /ICD-10 diagnosis/, 'a diagnosis code is required to sign');
  assert.equal((await peer(`/notes/${id}/sign`, { ...sections, dx: 'F11.20' })).status, 400, 'attestation is required');
  assert.equal(JSON.parse(db.prepare('SELECT sections FROM notes WHERE id = ?').get(id).sections).plan, 'Meet Thursday 2 PM.', 'edits are kept when signing is refused');
  r = await peer(`/notes/${id}/sign`, { ...sections, dx: ['F11.20', 'F99.99'], attest: '1' });
  assert.equal(r.status, 302, r.text.match(/class="error">([^<]+)/)?.[1]);
  n = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  assert.equal(n.status, 'signed'); assert.equal(n.transcript, null, 'transcript deleted on signing');
  assert.deepEqual(JSON.parse(n.dx_codes), ['F11.20', 'Z59.82'], 'unknown codes are dropped; accepted Z code kept');
  assert.deepEqual(JSON.parse(n.asam), [5, 6]);
  assert.equal(n.content_hash, noteHash(n), 'integrity code matches');
  const signedView = (await peer(`/notes/${id}`)).text;
  assert.match(signedView, /F11.20 Opioid dependence/); assert.match(signedView, /42 CFR part 2/); assert.doesNotMatch(signedView, /Integrity check failed/);
  db.prepare("UPDATE notes SET sections = replace(sections, 'Thursday', 'Friday') WHERE id = ?").run(id);
  assert.match((await peer(`/notes/${id}`)).text, /Integrity check failed/, 'tampering is detected');
  assert.ok(db.prepare("SELECT 1 FROM audit WHERE action = 'integrity_mismatch' AND note_id = ?").get(id), 'tampering is logged');
  db.prepare("UPDATE notes SET sections = replace(sections, 'Friday', 'Thursday') WHERE id = ?").run(id);

  await peer(`/notes/${id}/save`, { ...sections, s_plan: 'changed' });
  assert.equal(JSON.parse(db.prepare('SELECT sections FROM notes WHERE id = ?').get(id).sections).plan, 'Meet Thursday 2 PM.', 'signed notes are locked');
  await peer(`/notes/${id}/addendum`, { text: 'Court date confirmed for the 18th.' });
  assert.match((await peer(`/notes/${id}`)).text, /Court date confirmed/);
  assert.match((await peer(`/notes/${id}`)).text, /Jenna Test, CPRS/);

  assert.equal((await admin(`/notes/${id}/review`, {})).status, 302);
  assert.ok(db.prepare('SELECT reviewed_at FROM notes WHERE id = ?').get(id).reviewed_at);
  const actions = db.prepare("SELECT action FROM audit WHERE note_id = ? AND actor != 'system' ORDER BY id").all(id).map((a) => a.action);
  assert.deepEqual([...new Set(actions.filter((a) => a !== 'viewed'))], ['created', 'transcribed', 'drafted', 'edited', 'signed', 'addendum', 'reviewed']);
  const csv = await admin('/admin/audit.csv');
  assert.equal(csv.status, 200); assert.match(csv.text, /^at,actor,action/);
  assert.equal((await peer('/admin/audit.csv')).status, 403);

  const cross = await fetch(`${base}/notes`, { method: 'POST', headers: { 'x-dev-user': 'jenna@x.org', origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
  assert.equal(cross.status, 403, 'cross-site posts are blocked');
});

test('typed notes path and keyword flags', async () => {
  const peer = as('jenna@x.org');
  const db = server._events.request.locals.db;
  await peer('/notes', { resident_ref: 'AB', session_type: 'Case management', template: 'dap', session_date: '2026-12-09', start_time: '09:00', place: '55', payer: 'mcd_ras', loc: '3.5', consent: '1' });
  const id = db.prepare('SELECT MAX(id) id FROM notes').get().id;
  await peer(`/notes/${id}/text`, { transcript: 'Resident said she relapsed on Saturday and called her sponsor.' });
  const n = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  assert.equal(n.status, 'draft');
  assert.equal(JSON.parse(n.risk_flags)[0].type, 'Overdose / use');
  assert.match((await peer(`/notes/${id}`)).text, /Risk flags - act on these now/);
});

test('abandoned sessions are purged after 7 days', () => {
  const db = server._events.request.locals.db;
  db.prepare(`INSERT INTO notes (author_email, resident_ref, session_type, template, session_date, consent, status, created_at, updated_at)
    VALUES ('x', 'OLD', 'Case management', 'dap', '2026-01-01', 1, 'new', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`).run();
  const app2 = createApp({ AUTH_MODE: 'dev', DATA_DIR: dir });
  assert.equal(app2.locals.db.prepare("SELECT COUNT(*) n FROM notes WHERE resident_ref = 'OLD'").get().n, 0);
});

test('Medicaid residential: bundled billing, weekly hours with peer cap, supervisor-only weekly review', async () => {
  const peer = as('jenna@x.org'), sup = as('sup@x.org');
  const db = server._events.request.locals.db;
  const base = { resident_ref: 'RAS-1', session_date: '2026-12-07', place: '55', plan_goal: 'Goal 1', payer: 'mcd_ras', loc: '3.5', consent: '1' };
  assert.match((await peer('/notes', { ...base, session_type: 'Individual counseling', template: 'dap', start_time: '09:00', loc: '' })).text,
    /residential level of care/, 'level of care required for Medicaid residential');
  const r = await peer('/notes', { ...base, session_type: 'Weekly service plan review (team)', template: 'wsr', start_time: '09:00' });
  assert.match(r.text, /Only a supervising clinician/, 'staff cannot write the weekly review');
  assert.doesNotMatch((await peer('/notes/new')).text, /Weekly service plan review/);
  assert.match((await sup('/notes/new')).text, /Weekly service plan review/);

  // Insert signed sessions directly: 18 h counseling + 8 h peer in the week of Dec 7.
  const ins = db.prepare(`INSERT INTO notes (author_email, resident_ref, session_type, template, session_date, duration_min, consent, status,
    service_code, payer, loc, created_at, updated_at) VALUES ('jenna@x.org', 'RAS-1', ?, 'dap', ?, ?, 1, 'signed', ?, 'mcd_ras', '3.5', 'x', 'x')`);
  for (let i = 0; i < 6; i++) ins.run('Individual counseling', '2026-12-08', 180, 'H0004');
  for (let i = 0; i < 4; i++) ins.run('Peer recovery support - individual', '2026-12-09', 120, 'H0038');
  ins.run('Individual counseling', '2026-12-14', 600, 'H0004'); // next week: not counted
  assert.equal((await peer('/hours')).status, 403, 'staff cannot open weekly hours');
  const h = (await sup('/hours?week=2026-12-10')).text;
  assert.match(h, /2026-12-07 to 2026-12-13/);
  assert.match(h, /<td>RAS-1<\/td><td>ASAM 3.5<\/td><td>18.0<\/td>\s*<td>8.0 \(5.0\)<\/td><td><b>23.0<\/b><\/td>/, 'peer hours capped at 25% of the 20-hour minimum');
  assert.match(h, /Meets minimum/);

  await peer('/notes', { ...base, resident_ref: 'G-1', session_type: 'Peer recovery support - group', template: 'peer', start_time: '10:00', payer: 'mcd' });
  const g = db.prepare("SELECT * FROM notes WHERE resident_ref = 'G-1'").get();
  await peer(`/notes/${g.id}/text`, { transcript: 'Group discussed triggers.' });
  assert.match((await peer(`/notes/${g.id}`)).text, /Group peer support is not covered by WV Medicaid/);
});
