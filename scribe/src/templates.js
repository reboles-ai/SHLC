'use strict';

/** Note formats. Each section key becomes one editable box on the review screen. */
const TEMPLATES = {
  peer: {
    name: 'Peer Support Note',
    sections: [
      ['purpose', 'Purpose of contact / recovery goals addressed'],
      ['activities', 'Peer support activities'],
      ['response', "Resident's response and engagement"],
      ['strengths_barriers', 'Strengths and barriers identified'],
      ['plan', 'Plan and next steps'],
    ],
  },
  dap: {
    name: 'DAP',
    sections: [['data', 'Data'], ['assessment', 'Assessment'], ['plan', 'Plan']],
  },
  soap: {
    name: 'SOAP',
    sections: [['subjective', 'Subjective'], ['objective', 'Objective'], ['assessment', 'Assessment'], ['plan', 'Plan']],
  },
  birp: {
    name: 'BIRP',
    sections: [['behavior', 'Behavior'], ['intervention', 'Intervention'], ['response', 'Response'], ['plan', 'Plan']],
  },
  girp: {
    name: 'GIRP',
    sections: [['goals', 'Goals'], ['intervention', 'Intervention'], ['response', 'Response'], ['plan', 'Plan']],
  },
};

const SESSION_TYPES = {
  'Peer support - individual': 'peer',
  'Peer support - group': 'peer',
  'Recovery coaching': 'peer',
  'Case management': 'dap',
  'Individual counseling': 'dap',
  'Group counseling': 'girp',
  'Crisis / safety contact': 'birp',
};

module.exports = { TEMPLATES, SESSION_TYPES };
