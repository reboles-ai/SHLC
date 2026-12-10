'use strict';

/**
 * Note formats, worded for payer review. Every format ends with a medical-necessity section,
 * because "why does this person still need this service" is what auditors deny claims over.
 */
const NECESSITY = ['necessity', 'Medical necessity / continued need for services'];

const TEMPLATES = {
  peer: {
    name: 'Peer Recovery Support Note',
    sections: [
      ['goal', 'Recovery plan goal(s) addressed'],
      ['interventions', 'Peer recovery support interventions provided'],
      ['response', "Resident's response and progress toward goal"],
      NECESSITY,
      ['plan', 'Plan / next service'],
    ],
  },
  dap: { name: 'DAP', sections: [['data', 'Data'], ['assessment', 'Assessment and progress toward goals'], NECESSITY, ['plan', 'Plan']] },
  soap: { name: 'SOAP', sections: [['subjective', 'Subjective'], ['objective', 'Objective'], ['assessment', 'Assessment and progress toward goals'], NECESSITY, ['plan', 'Plan']] },
  birp: { name: 'BIRP', sections: [['behavior', 'Behavior / presenting problem'], ['intervention', 'Intervention'], ['response', 'Response and progress toward goals'], NECESSITY, ['plan', 'Plan']] },
  girp: { name: 'GIRP', sections: [['goals', 'Treatment plan goal(s) addressed'], ['intervention', 'Intervention'], ['response', 'Response and progress toward goals'], NECESSITY, ['plan', 'Plan']] },
};

/** Session type -> default note format and suggested service code. Codes must be confirmed against each payer. */
const SESSION_TYPES = {
  'Peer recovery support - individual': { template: 'peer', code: 'H0038' },
  'Peer recovery support - group': { template: 'peer', code: 'H0038-HQ' },
  'Recovery coaching': { template: 'peer', code: 'H0038' },
  'Case management': { template: 'dap', code: 'H0006' },
  'Targeted case management': { template: 'dap', code: 'T1017' },
  'Individual counseling': { template: 'dap', code: 'H0004' },
  'Individual psychotherapy': { template: 'soap', code: 'TIME' },
  'Group counseling': { template: 'girp', code: 'H0005' },
  'Crisis intervention': { template: 'birp', code: 'H2011' },
};

/** Place of service, in display order (residential first). Keys are prefixed so they keep this order. */
const PLACE_LIST = [
  ['55', 'SHLC residential facility (POS 55)'],
  ['57', 'Non-residential SUD facility (POS 57)'],
  ['99', 'Community setting (POS 99)'],
  ['12', "Resident's home (POS 12)"],
  ['10', 'Telehealth - resident at home (POS 10)'],
  ['02', 'Telehealth - other location (POS 02)'],
];
const PLACES = Object.fromEntries(PLACE_LIST);

const ASAM = {
  1: 'Acute intoxication / withdrawal potential',
  2: 'Biomedical conditions and complications',
  3: 'Emotional, behavioral or cognitive conditions',
  4: 'Readiness to change',
  5: 'Relapse, continued use or continued problem potential',
  6: 'Recovery / living environment',
};

module.exports = { TEMPLATES, SESSION_TYPES, PLACES, PLACE_LIST, ASAM };
