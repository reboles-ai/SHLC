'use strict';

/**
 * ICD-10-CM codes common in SUD and co-occurring care. F and O codes are diagnoses: staff copy them from
 * the resident's chart; the AI never assigns them. Z codes describe social factors (housing, legal,
 * work); the AI may suggest them with evidence and staff accept or reject each one.
 * Review this list against the current ICD-10-CM release every October 1.
 */
const ICD10 = {
  'F10.10': 'Alcohol abuse, uncomplicated',
  'F10.20': 'Alcohol dependence, uncomplicated',
  'F10.21': 'Alcohol dependence, in remission',
  'F11.10': 'Opioid abuse, uncomplicated',
  'F11.20': 'Opioid dependence, uncomplicated',
  'F11.21': 'Opioid dependence, in remission',
  'F12.10': 'Cannabis abuse, uncomplicated',
  'F12.20': 'Cannabis dependence, uncomplicated',
  'F12.21': 'Cannabis dependence, in remission',
  'F13.20': 'Sedative, hypnotic or anxiolytic dependence, uncomplicated',
  'F14.10': 'Cocaine abuse, uncomplicated',
  'F14.20': 'Cocaine dependence, uncomplicated',
  'F14.21': 'Cocaine dependence, in remission',
  'F15.10': 'Other stimulant abuse, uncomplicated',
  'F15.20': 'Other stimulant dependence, uncomplicated',
  'F15.21': 'Other stimulant dependence, in remission',
  'F17.210': 'Nicotine dependence, cigarettes, uncomplicated',
  'F19.20': 'Other psychoactive substance dependence, uncomplicated',
  'F20.9': 'Schizophrenia, unspecified',
  'F25.9': 'Schizoaffective disorder, unspecified',
  'F31.9': 'Bipolar disorder, unspecified',
  'F32.9': 'Major depressive disorder, single episode, unspecified',
  'F32.A': 'Depression, unspecified',
  'F33.1': 'Major depressive disorder, recurrent, moderate',
  'F33.9': 'Major depressive disorder, recurrent, unspecified',
  'F41.1': 'Generalized anxiety disorder',
  'F41.9': 'Anxiety disorder, unspecified',
  'F43.10': 'Post-traumatic stress disorder, unspecified',
  'F43.12': 'Post-traumatic stress disorder, chronic',
  'F43.20': 'Adjustment disorder, unspecified',
  'F53.0': 'Postpartum depression',
  'O99.310': 'Alcohol use complicating pregnancy, unspecified trimester',
  'O99.320': 'Drug use complicating pregnancy, unspecified trimester',
  'F90.9': 'Attention-deficit hyperactivity disorder, unspecified type',
  'Z33.1': 'Pregnant state, incidental',
  'Z55.6': 'Problems related to health literacy',
  'Z56.0': 'Unemployment, unspecified',
  'Z59.00': 'Homelessness, unspecified',
  'Z59.01': 'Sheltered homelessness',
  'Z59.02': 'Unsheltered homelessness',
  'Z59.41': 'Food insecurity',
  'Z59.811': 'Housing instability, housed, with risk of homelessness',
  'Z59.82': 'Transportation insecurity',
  'Z59.86': 'Financial insecurity',
  'Z60.2': 'Problems related to living alone',
  'Z63.0': 'Problems in relationship with spouse or partner',
  'Z63.4': 'Disappearance and death of family member',
  'Z63.8': 'Other specified problems related to primary support group',
  'Z65.1': 'Imprisonment and other incarceration',
  'Z65.3': 'Problems related to other legal circumstances',
  'Z71.41': 'Alcohol abuse counseling and surveillance of alcoholic',
  'Z71.51': 'Drug abuse counseling and surveillance of drug abuser',
};
const Z_CODES = Object.keys(ICD10).filter((c) => c.startsWith('Z'));
const F_CODES = Object.keys(ICD10).filter((c) => !c.startsWith('Z'));

/** HCPCS/CPT service codes. Per-15-minute codes use the 8-minute rule for units. */
const SERVICES = {
  H0038: { name: 'Self-help/peer services, per 15 min', per15: true },
  'H0038-HQ': { name: 'Self-help/peer services, group, per 15 min', per15: true },
  H0004: { name: 'Behavioral health counseling and therapy, per 15 min', per15: true },
  H0005: { name: 'Alcohol and/or drug services, group counseling', per15: false },
  H0006: { name: 'Alcohol and/or drug services, case management', per15: false },
  T1017: { name: 'Targeted case management, each 15 min', per15: true },
  H2011: { name: 'Crisis intervention service, per 15 min', per15: true },
  90832: { name: 'Psychotherapy, 30 min (16-37 min)', per15: false },
  90834: { name: 'Psychotherapy, 45 min (38-52 min)', per15: false },
  90837: { name: 'Psychotherapy, 60 min (53+ min)', per15: false },
  90853: { name: 'Group psychotherapy', per15: false },
  NB: { name: 'Not billable (documentation only)', per15: false },
};

/** Who pays for the service. Sets how units are counted and whether the code is billed at all. */
const PAYERS = {
  mcd_ras: 'WV Medicaid - residential (H2036 per diem)',
  mcd: 'WV Medicaid - outpatient / community',
  commercial: 'Commercial insurance / other payer',
  none: 'Not billed (self-pay, grant or documentation only)',
};
const MEDICAID = ['mcd_ras', 'mcd'];

/** WV Medicaid codes allowed to round (BMS Chapter 503.27): month's minutes / 15, rounded to the nearest whole unit. */
const ROUND_OK = ['H0032', 'H0032AH', 'G9008', '90887', 'H2010', 'H2011', 'H2019HO', 'H2019'];

/** ASAM residential level of care: weekly minimum clinically directed hours (BMS Chapter 504.18). */
const LOC = {
  3.1: { name: 'ASAM 3.1 - clinically managed low-intensity', code: 'H2036U1HF', minHours: 9, maxHours: 19 },
  3.5: { name: 'ASAM 3.5 - clinically managed high-intensity', code: 'H2036U5HF', minHours: 20 },
  3.7: { name: 'ASAM 3.7 - medically monitored intensive', code: 'H2036U7HF', minHours: 22 },
};
const PEER_CAP = 0.25; // Peer services may satisfy no more than 25% of the weekly minimum.

/**
 * Picks the psychotherapy code by time and counts units by payer.
 * - WV Medicaid: whole 15-minute units only; no 8-minute rule. Rounding codes are totaled monthly, so units stay 0 here.
 * - Medicaid residential: every session code is bundled into the H2036 per diem, so nothing is billed separately.
 * - Commercial: 8-minute rule (confirm with each payer).
 * Returns { code, units, basis } where basis explains the count.
 */
function serviceFor(code, minutes, payer = 'commercial') {
  let c = code;
  if (c === 'TIME') c = minutes >= 53 ? '90837' : minutes >= 38 ? '90834' : '90832';
  const s = SERVICES[c];
  if (!s || c === 'NB') return { code: c, units: 0, basis: 'none' };
  if (payer === 'none') return { code: c, units: 0, basis: 'none' };
  if (payer === 'mcd_ras') return { code: c, units: 0, basis: 'bundled' };
  if (!s.per15) return { code: c, units: minutes >= 16 || !/^9083/.test(c) ? 1 : 0, basis: 'encounter' };
  if (payer === 'mcd') {
    if (ROUND_OK.includes(c)) return { code: c, units: 0, basis: 'monthly' };
    return { code: c, units: Math.floor(Math.max(0, minutes) / 15), basis: 'whole' };
  }
  return { code: c, units: minutes >= 8 ? Math.floor((minutes + 7) / 15) : 0, basis: 'eight' };
}

const UNIT_BASIS = {
  whole: 'WV Medicaid: whole 15-minute units only (Chapter 503.27)',
  monthly: 'WV Medicaid rounding code: billing totals the month\'s minutes / 15, rounded',
  bundled: 'Bundled in the H2036 residential per diem: not billed separately',
  eight: '15-minute units by the 8-minute rule: confirm with the payer',
  encounter: 'Billed per encounter',
  none: 'Not billed',
};

module.exports = { ICD10, Z_CODES, F_CODES, SERVICES, PAYERS, MEDICAID, ROUND_OK, LOC, PEER_CAP, UNIT_BASIS, serviceFor };
