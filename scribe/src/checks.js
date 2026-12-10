'use strict';
const crypto = require('crypto');
const { TEMPLATES } = require('./templates');
const { SERVICES } = require('./codes');

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const minutesBetween = (a, b) => {
  if (!/^\d\d:\d\d$/.test(a || '') || !/^\d\d:\d\d$/.test(b || '')) return 0;
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return m(b) - m(a);
};
const EMPTY = /^\s*(not addressed in session\.?|not discussed in session\.?|n\/?a|none)?\s*$/i;

/** Payer documentation checklist. Every item must pass before the note can be signed. */
function checkNote(n) {
  const s = parse(n.sections, {});
  const dx = parse(n.dx_codes, []);
  const mins = minutesBetween(n.start_time, n.end_time);
  const billable = n.service_code && n.service_code !== 'NB';
  const items = [
    ['Start and end time recorded', mins > 0],
    ['At least one ICD-10 diagnosis code', dx.some((c) => !c.startsWith('Z')) || !billable],
    ['Treatment / recovery plan goal named', Boolean((n.plan_goal || '').trim())],
    ['Service code selected', Boolean(SERVICES[n.service_code])],
    ['Billable units greater than zero', !billable || Number(n.units) > 0],
    ...TEMPLATES[n.template].sections.map(([k, label]) => [`"${label}" completed`, !EMPTY.test(s[k] || '')]),
    ['No test placeholder text', !Object.values(s).some((v) => /^\[Test draft/.test(v))],
  ];
  return items.map(([label, ok]) => ({ label, ok: Boolean(ok) }));
}

/** Integrity fingerprint of everything that was signed. Any later change to the stored note breaks the match. */
function noteHash(n) {
  const payload = JSON.stringify([n.id, n.author_email, n.resident_ref, n.session_date, n.start_time, n.end_time, n.place,
    n.service_code, n.units, n.plan_goal, parse(n.dx_codes, []), parse(n.asam, []), parse(n.sections, {}), n.signed_at]);
  return crypto.createHash('sha256').update(payload).digest('hex');
}

module.exports = { checkNote, noteHash, minutesBetween, parse };
