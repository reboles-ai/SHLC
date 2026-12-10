'use strict';
const { TEMPLATES, SESSION_TYPES, PLACES, PLACE_LIST, ASAM } = require('./templates');
const { ICD10, F_CODES, SERVICES, PAYERS, LOC, UNIT_BASIS, serviceFor } = require('./codes');
const { checkNote, billingWarnings, noteHash, minutesBetween } = require('./checks');

let idle = { minutes: 15, logout: '/locked' };
const setIdle = (v) => { idle = v; };
let devUsers = null;
const setDev = (v) => { devUsers = v; };
const PART2 = '42 CFR part 2 prohibits unauthorized use or disclosure of these records.';

const TZ = process.env.TZ || 'America/New_York';
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }) : '');
const STATUS = { new: 'Not recorded', draft: 'Draft - needs review', signed: 'Signed' };
const json = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

function layout(title, user, body, notice) {
  const nav = user ? `<nav><a href="/">My notes</a><a href="/notes/new">New session</a>
    ${user.role !== 'staff' ? '<a href="/review">Review</a><a href="/hours">Weekly hours</a>' : ''}${user.role === 'admin' ? '<a href="/admin">Admin</a>' : ''}</nav>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#f9f8f6"><link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/brand/icon-180.png"><link rel="icon" href="/brand/icon-192.png">
<title>${esc(title)} - SHLC Scribe</title><link rel="stylesheet" href="/style.css"></head>
<body${user ? ` data-idle="${idle.minutes}" data-logout="${esc(idle.logout)}"` : ''}>
${devUsers && user ? `<form class="devbar" method="post" action="/dev/as"><b>TEST MODE</b> &middot; no real resident data &middot; Testing as
<select name="email">${devUsers.map((d) => `<option value="${esc(d.email)}"${d.email === user.email ? ' selected' : ''}>${esc(d.name)} (${esc(d.role)})</option>`).join('')}</select>
<button>Switch</button></form>` : ''}
<header><img class="emblem" src="/brand/emblem.png" alt="" width="480" height="254">
<img class="wordmark" src="/brand/wordmark.png" alt="Serenity Hills Life Center" width="720" height="219">
<p class="app">Scribe${user ? ` <span>&middot; ${esc(user.name)}</span>` : ''}</p></header>${nav}
<main>${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${body}</main>
<footer><p class="tag">Transforming Lives in Extraordinary Ways.</p>
<p>Confidential &middot; Contains protected health information. ${PART2}</p></footer>
${user ? '<script src="/idle.js"></script>' : ''}</body></html>`;
}

const message = (title, text) => layout(title, null, `<h1>${esc(title)}</h1><p>${esc(text)}</p>`);

function noteRow(n, showAuthor) {
  return `<a class="card link ${n.status}" href="/notes/${n.id}"><div class="row"><strong>Resident ${esc(n.resident_ref)}</strong>
<span class="pill">${STATUS[n.status]}</span></div>
<p class="muted">${esc(n.session_type)} &middot; ${esc(n.session_date)}${showAuthor ? ` &middot; ${esc(n.author_name || n.author_email)}` : ''}
${json(n.risk_flags, []).length ? ' &middot; <b class="risk-text">Risk flag</b>' : ''}${n.reviewed_at ? ' &middot; Supervisor reviewed' : ''}</p></a>`;
}

function home(user, notes, notice) {
  const open = notes.filter((n) => n.status !== 'signed');
  const done = notes.filter((n) => n.status === 'signed');
  return layout('My notes', user, `<h1>My notes</h1>
<a class="button go" href="/notes/new">Start a new session</a>
<h2>Needs your signature (${open.length})</h2>${open.map((n) => noteRow(n)).join('') || '<p class="muted">Nothing waiting.</p>'}
<h2>Signed, last 30</h2>${done.map((n) => noteRow(n)).join('') || '<p class="muted">None yet.</p>'}`, notice);
}

/** Searchable checkbox list of diagnosis codes (F and O codes, copied from the chart). */
function dxPicker(selected = []) {
  return `<fieldset class="codes"><legend>ICD-10 diagnoses from the chart</legend>
<small>Copy from the resident's chart. Scribe never assigns a diagnosis.</small>
<input type="search" class="code-filter" placeholder="Search code or name, e.g. F11 or opioid" aria-label="Search diagnoses">
<div class="code-list">${F_CODES.map((c) => `<label class="radio code${selected.includes(c) ? ' on' : ''}"><input type="checkbox" name="dx" value="${c}"${selected.includes(c) ? ' checked' : ''}>
<span><b>${c}</b> ${esc(ICD10[c])}</span></label>`).join('')}</div></fieldset>`;
}

/** Payer and residential level of care. Level of care applies only to WV Medicaid residential. */
function payerFields(v = {}, defaultLoc) {
  const loc = v.loc || defaultLoc || '';
  return `<label>Payer <small>Sets how units are counted. WV Medicaid residential services are bundled into the daily rate.</small>
<select name="payer" required>${Object.entries(PAYERS).map(([k, l]) => `<option value="${k}"${k === (v.payer || 'mcd_ras') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
<label>Residential level of care <small>WV Medicaid residential only. Sets the weekly clinical hours minimum.</small>
<select name="loc"><option value="">Not residential</option>${Object.entries(LOC).map(([k, l]) => `<option value="${k}"${String(k) === String(loc) ? ' selected' : ''}>${esc(l.name)} (${l.minHours}+ hrs/week)</option>`).join('')}</select></label>`;
}

function newForm(user, error, v = {}, defaultLoc) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  const nowTime = new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  return layout('New session', user, `<h1>New session</h1>${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/notes">
  <label>Resident ID or initials <small>Never a full name.</small>
    <input name="resident_ref" maxlength="12" pattern="[A-Za-z0-9\\-]{1,12}" required autocomplete="off" value="${esc(v.resident_ref)}"></label>
  <label>Session type<select name="session_type" id="stype" required>${Object.entries(SESSION_TYPES).filter(([, t]) => user.role !== 'staff' || !TEMPLATES[t.template].supervisorOnly).map(([s, t]) =>
    `<option data-t="${t.template}"${s === v.session_type ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
  <label>Note format<select name="template" id="tmpl">${Object.entries(TEMPLATES).filter(([, t]) => user.role !== 'staff' || !t.supervisorOnly).map(([k, t]) =>
    `<option value="${k}"${k === v.template ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
  <div class="two"><label>Session date<input type="date" name="session_date" required value="${esc(v.session_date || today)}"></label>
  <label>Start time<input type="time" name="start_time" required value="${esc(v.start_time || nowTime)}"></label></div>
  ${payerFields(v, defaultLoc)}
  <label>Place of service<select name="place" required>${PLACE_LIST.map(([k, l]) => `<option value="${k}"${k === v.place ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
  <label>Treatment / recovery plan goal for this session <small>Copy the goal from the plan. Payers need every note tied to a goal.</small>
    <input name="plan_goal" maxlength="300" value="${esc(v.plan_goal)}" placeholder="e.g. Goal 2: Develop relapse prevention plan with 3 coping skills"></label>
  ${dxPicker(v.dx || [])}
  <fieldset><legend>Consent to record</legend>
    <label class="radio"><input type="checkbox" name="consent" value="1" required> The resident (and everyone present) was told the session will be recorded to help write the note, and agreed.</label>
  </fieldset>
  <p class="muted">No consent? Choose "Type notes instead" on the next screen. Never record without consent.</p>
  <button class="go">Continue</button>
</form>
<script src="/new.js"></script><script src="/codes.js"></script>`);
}

function record(user, n) {
  return layout('Record', user, `<h1>Record session</h1>
<div class="card soft"><p><strong>Resident ${esc(n.resident_ref)}</strong> &middot; ${esc(n.session_type)}</p>
<div class="timer" id="timer">0:00:00</div><p class="muted" id="state">Ready. Keep this screen open while recording.</p></div>
<div id="rec" data-id="${n.id}">
  <button class="go" id="start">Start recording</button>
  <button id="pause" hidden>Pause</button>
  <button class="stop" id="stop" hidden>Stop and draft note</button>
  <button id="retry" hidden>Upload again</button>
</div>
<details><summary>Type notes instead</summary>
<form method="post" action="/notes/${n.id}/text">
  <label>Session notes or dictation <small>What happened, what the resident said, plan. No full names.</small>
  <textarea name="transcript" rows="10" maxlength="60000" required></textarea></label>
  <button>Draft note from text</button></form></details>
<form method="post" action="/notes/${n.id}/discard"><button class="link-button">Cancel this session</button></form>
<script src="/record.js"></script>`);
}

function checklist(n) {
  const items = checkNote(n);
  const done = items.every((i) => i.ok);
  const warn = billingWarnings(n);
  return `${warn.map((w) => `<p class="flag">${esc(w)}</p>`).join('')}<div class="card ${done ? 'soft' : 'warn'}"><b>Payer documentation checklist</b>${done ? ' &middot; ready to sign' : ''}
<ul class="checks">${items.map((i) => `<li class="${i.ok ? 'ok' : 'no'}">${i.ok ? '&#10003;' : '&#10007;'} ${esc(i.label)}</li>`).join('')}</ul>
<small>Updates when you save.</small></div>`;
}

function billingSummary(n) {
  const dx = json(n.dx_codes, []);
  const asam = json(n.asam, []);
  const svc = SERVICES[n.service_code];
  const basis = serviceFor(n.service_code, n.duration_min || 0, n.payer || 'commercial').basis;
  const level = LOC[n.loc];
  const billing = basis === 'bundled'
    ? `Billed under ${esc(level ? level.code : 'H2036')} residential per diem &middot; ${esc(n.duration_min ?? 0)} clinically directed minutes`
    : `Units ${esc(n.units ?? 0)} &middot; ${esc(UNIT_BASIS[basis])}`;
  return `<h3>Service</h3><p>Date ${esc(n.session_date)} &middot; ${esc(n.start_time || '?')}-${esc(n.end_time || '?')} (${esc(n.duration_min ?? '?')} min)<br>
${esc(PLACES[n.place] || '')}<br>Payer ${esc(PAYERS[n.payer] || 'Not recorded')}${level ? ` &middot; ${esc(level.name)}` : ''}<br>
Service code ${esc(n.service_code)}${svc ? ` - ${esc(svc.name)}` : ''}<br>${billing}</p>
<h3>Diagnoses (ICD-10-CM)</h3><p>${dx.map((c) => `${esc(c)} ${esc(ICD10[c] || '')}`).join('<br>') || 'None'}</p>
<h3>Treatment plan goal</h3><p>${esc(n.plan_goal || 'Not recorded')}</p>
<h3>ASAM dimensions addressed</h3><p>${asam.map((d) => `${d}. ${esc(ASAM[d])}`).join('<br>') || 'None recorded'}</p>`;
}

function noteView(user, n, addenda, error) {
  const t = TEMPLATES[n.template];
  const sections = json(n.sections, {});
  const flags = json(n.risk_flags, []);
  const missing = json(n.missing_info, []);
  const dx = json(n.dx_codes, []);
  const zs = json(n.z_suggestions, []);
  const asam = json(n.asam, []);
  const mine = n.author_email === user.email;
  const editable = mine && n.status === 'draft';
  const intact = n.status !== 'signed' || n.content_hash === noteHash(n);
  const flagBox = flags.length ? `<div class="risk"><h3>Risk flags - act on these now</h3><ul>${flags.map((f) =>
    `<li><b>${esc(f.type)}</b>${f.source === 'keyword' ? ' (keyword check)' : ''}: "${esc(f.evidence)}"</li>`).join('')}</ul>
<p>Follow the SHLC safety protocol and notify your supervisor. Flags do not replace your judgment, and no flag does not mean no risk.</p></div>` : '';
  const head = `<h1>${esc(/Note$/.test(t.name) ? t.name : `${t.name} note`)}</h1>${error ? `<p class="error">${esc(error)}</p>` : ''}
${intact ? '' : '<p class="error">Integrity check failed: this signed note was changed after signing. Report to the Compliance Officer.</p>'}
<div class="card"><p><strong>Resident ${esc(n.resident_ref)}</strong> &middot; ${esc(n.session_type)} &middot; ${esc(n.session_date)}</p>
<p class="muted">Author ${esc(n.author_name || n.author_email)} &middot; <span class="pill">${STATUS[n.status]}</span>
${n.signed_at ? `<br>Signed ${esc(when(n.signed_at))}` : ''}${n.reviewed_at ? `<br>Reviewed by ${esc(n.reviewed_by)} ${esc(when(n.reviewed_at))}${n.review_comment ? `: ${esc(n.review_comment)}` : ''}` : ''}
${n.drafted_by ? `<br>Drafted with AI (${esc(n.drafted_by)}), reviewed and edited by author` : ''}</p></div>${flagBox}`;

  if (n.status === 'new') {
    return layout('Note', user, `${head}${n.error ? `<p class="error">${esc(n.error)}</p>` : ''}
${n.transcript ? `<form method="post" action="/notes/${n.id}/redraft"><button class="go">Try drafting again</button></form>
<details><summary>Transcript</summary><pre>${esc(n.transcript)}</pre></details>` : `<a class="button go" href="/notes/${n.id}/record">Record or type this session</a>`}
<form method="post" action="/notes/${n.id}/discard"><button class="link-button">Discard</button></form>`);
  }
  const body = editable ? `
${missing.length ? `<div class="card warn"><b>AI could not find in the session</b><ul>${missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
<form method="post" action="/notes/${n.id}/save">
<fieldset><legend>Service details</legend>
<div class="two"><label>Start time<input type="time" name="start_time" value="${esc(n.start_time)}" required></label>
<label>End time<input type="time" name="end_time" value="${esc(n.end_time)}"></label></div>
<label>Service code <small>Suggested from the session type. Confirm against the payer.</small><select name="service_code">${Object.entries(SERVICES).map(([c, sv]) =>
    `<option value="${c}"${c === n.service_code ? ' selected' : ''}>${c} - ${esc(sv.name)}</option>`).join('')}</select></label>
${payerFields(n)}
<p class="muted">${serviceFor(n.service_code, minutesBetween(n.start_time, n.end_time), n.payer || 'commercial').basis === 'bundled'
    ? `Bundled in the residential per diem. Counts <b>${esc(Math.max(0, minutesBetween(n.start_time, n.end_time)))}</b> minutes toward weekly clinical hours`
    : `Units: <b>${esc(n.units ?? 0)}</b> &middot; ${esc(UNIT_BASIS[serviceFor(n.service_code, minutesBetween(n.start_time, n.end_time), n.payer || 'commercial').basis])}`}. Recalculated when you save.</p>
<label>Treatment / recovery plan goal<input name="plan_goal" maxlength="300" value="${esc(n.plan_goal)}"></label></fieldset>
${dxPicker(dx.filter((c) => !c.startsWith('Z')))}
<fieldset><legend>Social factor codes (Z codes)</legend>
${zs.length ? '<small>Suggested by AI from the session. Tick only the ones that are accurate.</small>' : '<small>No social factors were suggested.</small>'}
${zs.map((z) => `<label class="radio code"><input type="checkbox" name="z" value="${esc(z.code)}"${dx.includes(z.code) ? ' checked' : ''}>
<span><b>${esc(z.code)}</b> ${esc(ICD10[z.code] || '')}<br><small>"${esc(z.evidence)}"</small></span></label>`).join('')}
${dx.filter((c) => c.startsWith('Z') && !zs.some((z) => z.code === c)).map((c) => `<input type="hidden" name="z" value="${esc(c)}">`).join('')}</fieldset>
<fieldset><legend>ASAM dimensions addressed</legend>${Object.entries(ASAM).map(([d, l]) =>
    `<label class="radio"><input type="checkbox" name="asam" value="${d}"${asam.includes(Number(d)) ? ' checked' : ''}> ${d}. ${esc(l)}</label>`).join('')}</fieldset>
${t.sections.map(([k, label]) => `<label>${esc(label)}<textarea name="s_${k}" rows="6" maxlength="8000">${esc(sections[k])}</textarea></label>`).join('')}
<button>Save draft</button>
${checklist(n)}
<fieldset><legend>Sign</legend><label class="radio"><input type="checkbox" name="attest" value="1">
I provided this service, reviewed and corrected this note, and it accurately reflects the session.</label></fieldset>
<button class="go" formaction="/notes/${n.id}/sign">Save and sign note</button></form>
${n.transcript ? `<details><summary>Transcript (deleted when you sign)</summary><pre>${esc(n.transcript)}</pre></details>` : ''}
<form method="post" action="/notes/${n.id}/discard"><button class="link-button">Discard this draft</button></form>
<script src="/codes.js"></script>`
    : `<div class="card note" id="noteText"><p><b>Serenity Hills Life Center</b> &middot; ${esc(t.name)}<br>Resident ${esc(n.resident_ref)} &middot; ${esc(n.session_type)}</p>
${billingSummary(n)}
${t.sections.map(([k, label]) => `<h3>${esc(label)}</h3><p>${esc(sections[k]).replace(/\n/g, '<br>')}</p>`).join('')}
${n.signed_at ? `<p class="muted">Electronically signed by ${esc(n.author_name || n.author_email)}${n.author_credentials ? `, ${esc(n.author_credentials)}` : ''} on ${esc(when(n.signed_at))}<br>
Integrity code ${esc((n.content_hash || '').slice(0, 16))}</p>` : ''}
<p class="muted">${PART2}</p></div>
<button id="copy" data-target="noteText">Copy note for EHR</button>
${addenda.map((a) => `<div class="card"><h3>Addendum</h3><p>${esc(a.text).replace(/\n/g, '<br>')}</p><p class="muted">${esc(a.author_email)} &middot; ${esc(when(a.at))}</p></div>`).join('')}
${mine && n.status === 'signed' ? `<form method="post" action="/notes/${n.id}/addendum"><label>Add an addendum <small>Signed notes cannot be changed. Corrections go here.</small>
<textarea name="text" rows="3" maxlength="4000" required></textarea></label><button>Add addendum</button></form>` : ''}
${user.role !== 'staff' && n.status === 'signed' && !n.reviewed_at && !mine ? `<form method="post" action="/notes/${n.id}/review"><label>Supervisor review comment <small>Optional</small>
<input name="comment" maxlength="300"></label><button class="go">Mark reviewed</button></form>` : ''}
<script src="/copy.js"></script>`;
  return layout('Note', user, head + body);
}

function review(user, notes, filter) {
  const tabs = [['open', 'Unsigned'], ['unreviewed', 'Signed, not reviewed'], ['flags', 'Risk flags'], ['all', 'All']];
  const lateIds = new Set(notes.filter((n) => n.status !== 'signed' && Date.now() - new Date(n.created_at) > 864e5).map((n) => n.id));
  return layout('Review', user, `<h1>Review</h1>
<p class="tabs">${tabs.map(([k, l]) => `<a href="/review?f=${k}"${k === filter ? ' class="on"' : ''}>${l}</a>`).join('')}</p>
${lateIds.size ? `<p class="flag">${lateIds.size} note(s) unsigned more than 24 hours.</p>` : ''}
${notes.map((n) => noteRow(n, true)).join('') || '<p class="muted">Nothing here.</p>'}`);
}

const hrs = (h) => (Math.round(h * 10) / 10).toFixed(1);

function hours(user, residents, monday, sunday) {
  const prev = new Date(`${monday}T12:00:00Z`); prev.setUTCDate(prev.getUTCDate() - 7);
  const next = new Date(`${monday}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 7);
  const below = residents.filter((r) => r.meets === false).length;
  return layout('Weekly hours', user, `<h1>Weekly clinical hours</h1>
<p class="muted">WV Medicaid residential residents, week of ${esc(monday)} to ${esc(sunday)}. Signed notes only.
Peer services count toward no more than 25% of the weekly minimum. AA/NA meetings never count.</p>
<p class="tabs"><a href="/hours?week=${prev.toISOString().slice(0, 10)}">Previous week</a><a href="/hours">This week</a><a href="/hours?week=${next.toISOString().slice(0, 10)}">Next week</a></p>
${below ? `<p class="flag">${below} resident(s) below the weekly minimum. Schedule services or document why in the weekly service plan review.</p>` : ''}
<div class="scroll"><table><tr><th>Resident</th><th>Level</th><th>Clinical hrs</th><th>Peer hrs (counted)</th><th>Counted total</th><th>Minimum</th><th>Status</th></tr>
${residents.map((r) => `<tr><td>${esc(r.resident)}</td><td>${esc(r.level ? `ASAM ${r.loc}` : 'Not set')}</td><td>${hrs(r.clinicalHours)}</td>
<td>${hrs(r.peerHours)}${r.peerHours > r.peerCountable ? ` (${hrs(r.peerCountable)})` : ''}</td><td><b>${hrs(r.countable)}</b></td>
<td>${r.min ?? '?'}${r.level && r.level.maxHours ? `-${r.level.maxHours}` : ''}</td>
<td>${r.meets === null ? 'Set level of care' : r.meets ? (r.over ? 'Above 3.1 range: review level of care' : 'Meets minimum') : `<b class="risk-text">Below by ${hrs(r.min - r.countable)}</b>`}</td></tr>`).join('')
  || '<tr><td colspan="7" class="muted">No signed WV Medicaid residential notes this week.</td></tr>'}</table></div>`);
}

function admin(user, staff, auditRows, notice) {
  return layout('Admin', user, `<h1>Admin</h1>
<h2>Staff</h2><div class="scroll"><table><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr>
${staff.map((s) => `<tr><td>${esc(s.name)}${s.credentials ? `, ${esc(s.credentials)}` : ''}</td><td>${esc(s.email)}</td><td>${esc(s.role)}</td>
<td><form method="post" action="/admin/staff/${encodeURIComponent(s.email)}/toggle"><button>${s.active ? 'Deactivate' : 'Activate'}</button></form></td></tr>`).join('')}</table></div>
<form method="post" action="/admin/staff"><h3>Add or update staff</h3>
<label>Name<input name="name" required maxlength="80"></label>
<label>SHLC email<input name="email" type="email" required maxlength="120"></label>
<label>Credentials <small>Shown on the signature, e.g. CPRS, LSW</small><input name="credentials" maxlength="40"></label>
<label>Role<select name="role"><option value="staff">Staff</option><option value="supervisor">Supervisor</option><option value="admin">Admin</option></select></label>
<button class="go">Save staff</button></form>
<h2>Audit log (latest 200)</h2><a class="button" href="/admin/audit.csv">Download full audit log (CSV)</a><div class="scroll"><table><tr><th>When</th><th>Who</th><th>Action</th><th>Note</th><th>Detail</th></tr>
${auditRows.map((a) => `<tr><td>${esc(when(a.at))}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${a.note_id ?? ''}</td><td>${esc(a.detail)}</td></tr>`).join('')}</table></div>`, notice);
}

module.exports = { setIdle, setDev, layout, message, home, newForm, record, noteView, review, hours, admin };
