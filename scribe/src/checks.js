'use strict';
const crypto = require('crypto');
const { TEMPLATES } = require('./templates');
const { SERVICES, PAYERS, LOC, ROUND_OK } = require('./codes');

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
  const payer = n.payer || 'commercial';
  const coded = n.service_code && n.service_code !== 'NB';
  const unitsNeeded = coded && ['mcd', 'commercial'].includes(payer) && !(payer === 'mcd' && ROUND_OK.includes(n.service_code));
  const items = [
    ['Payer selected', payer in PAYERS],
    ...(payer === 'mcd_ras' ? [['Residential level of care (ASAM 3.1 / 3.5 / 3.7) selected', String(n.loc) in LOC]] : []),
    ['Start and end time recorded', mins > 0],
    ['At least one ICD-10 diagnosis code', dx.some((c) => !c.startsWith('Z')) || !coded],
    ['Treatment / recovery plan goal named', Boolean((n.plan_goal || '').trim())],
    ['Service code selected', Boolean(SERVICES[n.service_code])],
    ['Billable units greater than zero (WV Medicaid: at least 15 full minutes)', !unitsNeeded || Number(n.units) > 0],
    ...(payer === 'mcd' && n.service_code === 'H0038-HQ' ? [['Group peer support is not covered by WV Medicaid: change the code or payer', false]] : []),
    ...TEMPLATES[n.template].sections.map(([k, label]) => [`"${label}" completed`, !EMPTY.test(s[k] || '')]),
    ['No test placeholder text', !Object.values(s).some((v) => /^\[Test draft/.test(v))],
  ];
  return items.map(([label, ok]) => ({ label, ok: Boolean(ok) }));
}

/** Non-blocking billing warnings shown above the checklist. */
function billingWarnings(n) {
  const w = [];
  if (n.payer === 'mcd_ras' && n.service_code === 'H0038-HQ') w.push('Group peer support: WV Medicaid does not cover group peer support outside the residential per diem. It still counts toward weekly peer hours here.');
  if (n.payer === 'mcd' && ROUND_OK.includes(n.service_code)) w.push(`${n.service_code} is a WV Medicaid rounding code: billing totals the month's minutes, so no units are set on this note.`);
  return w;
}

/** Integrity fingerprint of everything that was signed. Any later change to the stored note breaks the match. */
function noteHash(n) {
  const payload = JSON.stringify([n.id, n.author_email, n.resident_ref, n.session_date, n.start_time, n.end_time, n.place,
    n.service_code, n.units, n.plan_goal, parse(n.dx_codes, []), parse(n.asam, []), parse(n.sections, {}), n.signed_at,
    ...(n.payer ? [n.payer, n.loc ?? null] : [])]);
  return crypto.createHash('sha256').update(payload).digest('hex');
}

module.exports = { checkNote, billingWarnings, noteHash, minutesBetween, parse };
