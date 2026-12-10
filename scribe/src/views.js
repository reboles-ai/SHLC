'use strict';
const { TEMPLATES, SESSION_TYPES } = require('./templates');

const TZ = process.env.TZ || 'America/New_York';
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }) : '');
const STATUS = { new: 'Not recorded', draft: 'Draft - needs review', signed: 'Signed' };
const json = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

function layout(title, user, body, notice) {
  const nav = user ? `<nav><a href="/">My notes</a><a href="/notes/new">New session</a>
    ${user.role !== 'staff' ? '<a href="/review">Review</a>' : ''}${user.role === 'admin' ? '<a href="/admin">Admin</a>' : ''}</nav>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#f9f8f6"><link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/brand/icon-180.png"><link rel="icon" href="/brand/icon-192.png">
<title>${esc(title)} - SHLC Scribe</title><link rel="stylesheet" href="/style.css"></head><body>
<header><img class="emblem" src="/brand/emblem.png" alt="" width="480" height="254">
<img class="wordmark" src="/brand/wordmark.png" alt="Serenity Hills Life Center" width="720" height="219">
<p class="app">Scribe${user ? ` <span>&middot; ${esc(user.name)}</span>` : ''}</p></header>${nav}
<main>${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${body}</main></body></html>`;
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

function newForm(user, error, v = {}) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  return layout('New session', user, `<h1>New session</h1>${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/notes">
  <label>Resident ID or initials <small>Never a full name.</small>
    <input name="resident_ref" maxlength="12" pattern="[A-Za-z0-9\\-]{1,12}" required autocomplete="off" value="${esc(v.resident_ref)}"></label>
  <label>Session type<select name="session_type" id="stype" required>${Object.entries(SESSION_TYPES).map(([s, t]) =>
    `<option data-t="${t}"${s === v.session_type ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
  <label>Note format<select name="template" id="tmpl">${Object.entries(TEMPLATES).map(([k, t]) =>
    `<option value="${k}"${k === v.template ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
  <label>Session date<input type="date" name="session_date" required value="${esc(v.session_date || today)}"></label>
  <fieldset><legend>Consent to record</legend>
    <label class="radio"><input type="checkbox" name="consent" value="1" required> The resident (and everyone present) was told the session will be recorded to help write the note, and agreed.</label>
  </fieldset>
  <p class="muted">No consent? Choose "Type notes instead" on the next screen. Never record without consent.</p>
  <button class="go">Continue</button>
</form>
<script src="/new.js"></script>`);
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

function noteView(user, n, addenda, error) {
  const t = TEMPLATES[n.template];
  const sections = json(n.sections, {});
  const flags = json(n.risk_flags, []);
  const missing = json(n.missing_info, []);
  const mine = n.author_email === user.email;
  const editable = mine && n.status === 'draft';
  const flagBox = flags.length ? `<div class="risk"><h3>Risk flags - act on these now</h3><ul>${flags.map((f) =>
    `<li><b>${esc(f.type)}</b>${f.source === 'keyword' ? ' (keyword check)' : ''}: "${esc(f.evidence)}"</li>`).join('')}</ul>
<p>Follow the SHLC safety protocol and notify your supervisor. Flags do not replace your judgment, and no flag does not mean no risk.</p></div>` : '';
  const head = `<h1>${esc(/Note$/.test(t.name) ? t.name : `${t.name} note`)}</h1>${error ? `<p class="error">${esc(error)}</p>` : ''}
<div class="card"><p><strong>Resident ${esc(n.resident_ref)}</strong> &middot; ${esc(n.session_type)} &middot; ${esc(n.session_date)}</p>
<p class="muted">Author ${esc(n.author_name || n.author_email)} &middot; <span class="pill">${STATUS[n.status]}</span>
${n.signed_at ? `<br>Signed ${esc(when(n.signed_at))}` : ''}${n.reviewed_at ? `<br>Reviewed by ${esc(n.reviewed_by)} ${esc(when(n.reviewed_at))}${n.review_comment ? `: ${esc(n.review_comment)}` : ''}` : ''}
${n.drafted_by ? `<br>Drafted with AI (${esc(n.drafted_by)})` : ''}</p></div>${flagBox}`;

  if (n.status === 'new') {
    return layout('Note', user, `${head}${n.error ? `<p class="error">${esc(n.error)}</p>` : ''}
${n.transcript ? `<form method="post" action="/notes/${n.id}/redraft"><button class="go">Try drafting again</button></form>
<details><summary>Transcript</summary><pre>${esc(n.transcript)}</pre></details>` : `<a class="button go" href="/notes/${n.id}/record">Record or type this session</a>`}
<form method="post" action="/notes/${n.id}/discard"><button class="link-button">Discard</button></form>`);
  }
  const body = editable ? `
${missing.length ? `<div class="card warn"><b>Check before signing</b><ul>${missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
<form method="post" action="/notes/${n.id}/save">
${t.sections.map(([k, label]) => `<label>${esc(label)}<textarea name="s_${k}" rows="5" maxlength="8000">${esc(sections[k])}</textarea></label>`).join('')}
<button>Save draft</button>
<fieldset><legend>Sign</legend><label class="radio"><input type="checkbox" name="attest" value="1">
I reviewed and corrected this note. It accurately reflects the session I provided.</label></fieldset>
<button class="go" formaction="/notes/${n.id}/sign">Save and sign note</button></form>
${n.transcript ? `<details><summary>Transcript (deleted when you sign)</summary><pre>${esc(n.transcript)}</pre></details>` : ''}
<form method="post" action="/notes/${n.id}/discard"><button class="link-button">Discard this draft</button></form>`
    : `<div class="card note" id="noteText">${t.sections.map(([k, label]) => `<h3>${esc(label)}</h3><p>${esc(sections[k]).replace(/\n/g, '<br>')}</p>`).join('')}
${n.signed_at ? `<p class="muted">Electronically signed by ${esc(n.author_name || n.author_email)}${n.author_credentials ? `, ${esc(n.author_credentials)}` : ''} on ${esc(when(n.signed_at))}</p>` : ''}</div>
<button id="copy" data-target="noteText">Copy note for EHR</button>
${addenda.map((a) => `<div class="card"><h3>Addendum</h3><p>${esc(a.text).replace(/\n/g, '<br>')}</p><p class="muted">${esc(a.author_email)} &middot; ${esc(when(a.at))}</p></div>`).join('')}
${mine && n.status === 'signed' ? `<form method="post" action="/notes/${n.id}/addendum"><label>Add an addendum <small>Signed notes cannot be changed. Corrections go here.</small>
<textarea name="text" rows="3" maxlength="4000" required></textarea></label><button>Add addendum</button></form>` : ''}
${user.role !== 'staff' && n.status === 'signed' && !n.reviewed_at ? `<form method="post" action="/notes/${n.id}/review"><label>Supervisor review comment <small>Optional</small>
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
<h2>Audit log (latest 200)</h2><div class="scroll"><table><tr><th>When</th><th>Who</th><th>Action</th><th>Note</th><th>Detail</th></tr>
${auditRows.map((a) => `<tr><td>${esc(when(a.at))}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${a.note_id ?? ''}</td><td>${esc(a.detail)}</td></tr>`).join('')}</table></div>`, notice);
}

module.exports = { layout, message, home, newForm, record, noteView, review, admin };
