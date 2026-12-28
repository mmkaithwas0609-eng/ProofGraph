// Synthetic demo data in the section 6 shapes. Every company and person is invented.
// Confidence is computed with the section 7.2 formula, so the demo behaves like the engine.

export const SOURCE_RULES = {
  gst: { reliability: 0.97, halfLife: 365, staleAfter: 730 },
  order: { reliability: 0.95, halfLife: 180, staleAfter: 365 },
  udyam: { reliability: 0.85, halfLife: 365, staleAfter: 730 },
  tender: { reliability: 0.75, halfLife: 30, staleAfter: 60 },
  enquiry: { reliability: 0.7, halfLife: 120, staleAfter: 180 },
  session: { reliability: 0.6, halfLife: 7, staleAfter: 14 },
  job: { reliability: 0.6, halfLife: 45, staleAfter: 90 },
};

// source: [record_id, type, days_ago, origin?]  (same origin counts once)
const c = (fact, value, sources, pii = false, person = null) => ({ fact, value, sources, pii, person });

export const ACCOUNTS = [
  {
    id: 'A_017',
    name: 'Acme Robotics Private Limited',
    pin: '560058',
    district: 'Bengaluru Urban',
    phone: '9845012345',
    domain: 'acmerobotics.in',
    state: 'Confirmed',
    confidence: 0.94,
    merged: { order: 3, enquiry: 1, session: 2, gst: 2, udyam: 1 },
    stage: 'Evaluating',
    value: 184000,
    lastOrder: 21,
    pitch: {
      items: ['Flight controller', 'LiPo battery'],
      build: 'Drone build',
      reason: 'Bought frame, motors and ESCs but no flight controller; browsed it this fortnight.',
      timing: null,
    },
    claims: [
      c('GSTIN', '29AAACA1234B1Z5 (Karnataka)', [
        ['R_0142', 'order', 21],
        ['R_0007', 'gst', 120],
      ]),
      c('Branch GSTIN', '33AAACA1234B1Z6 (Tamil Nadu)', [['R_0008', 'gst', 200]]),
      c('PIN code', '560058, Bengaluru Urban', [
        ['R_0142', 'order', 21],
        ['R_0007', 'gst', 120],
        ['R_0033', 'udyam', 300],
      ]),
      c(
        'Contact person',
        'Rahul Sharma',
        [
          ['R_0142', 'order', 21],
          ['R_0096', 'enquiry', 48],
        ],
        true,
        'P_031',
      ),
      c(
        'Phone',
        '98450 12345',
        [
          ['R_0142', 'order', 21],
          ['R_0096', 'enquiry', 48],
        ],
        true,
        'P_031',
      ),
      c('Email', 'rahul@acmerobotics.in', [['R_0096', 'enquiry', 48]], true, 'P_031'),
      c('Bought', 'Drone frame, BLDC motors, ESCs', [
        ['R_0142', 'order', 21],
        ['R_0090', 'order', 95],
      ]),
      c('Browsed', 'Flight controller, LiPo battery', [
        ['R_0311', 'session', 4],
        ['R_0312', 'session', 9],
      ]),
      c('Hiring', 'Embedded engineer', [['R_0350', 'job', 140]]),
    ],
  },
  {
    id: 'A_018',
    name: 'Acme Robotics Systems LLP',
    pin: '560066',
    district: 'Bengaluru Urban',
    phone: '9845012345',
    domain: 'acmesystems.co.in',
    state: 'Confirmed',
    confidence: 0.91,
    merged: { order: 1, gst: 1 },
    stage: 'Repeat due',
    value: 38500,
    lastOrder: 130,
    pitch: {
      items: ['Motor driver', 'LiDAR'],
      build: 'AMR build',
      reason: 'Sister company with a different PAN, so it is kept separate. Bought wheels and encoders only.',
      timing: null,
    },
    claims: [
      c('GSTIN', '29AAKFA9876M1Z2 (Karnataka)', [
        ['R_0161', 'order', 130],
        ['R_0015', 'gst', 210],
      ]),
      c('Bought', 'Drive wheels, wheel encoders', [['R_0161', 'order', 130]]),
    ],
  },
  {
    id: 'A_024',
    name: 'Utkarsh Additive Private Limited',
    pin: '560073',
    district: 'Bengaluru Urban',
    phone: '9463635296',
    domain: 'utkarshadditive.in',
    state: 'Probable',
    confidence: 0.78,
    merged: { order: 2, udyam: 1 },
    stage: 'Active buyer',
    value: 96400,
    lastOrder: 12,
    pitch: {
      items: ['Hardened nozzle set', 'Filament dryer'],
      build: '3D-printer farm',
      reason: 'Bought six printer boards and hotends; nothing yet to keep filament dry.',
      timing: null,
    },
    claims: [
      c('GSTIN', '29AAECU4521K1Z8 (Karnataka)', [['R_0188', 'order', 12]]),
      c('Bought', 'Printer boards, hotends', [
        ['R_0188', 'order', 12],
        ['R_0102', 'order', 77],
      ]),
      c('Employee count', '11 to 20', [['R_0041', 'udyam', 800]]),
    ],
  },
  {
    id: 'A_031',
    name: 'Sri Venkateshwara Automation',
    pin: '560058',
    district: 'Bengaluru Urban',
    phone: '9900112233',
    domain: 'svautomation.in',
    state: 'Confirmed',
    confidence: 0.89,
    merged: { order: 2, enquiry: 1, gst: 1 },
    stage: 'Repeat due',
    value: 241000,
    lastOrder: 88,
    pitch: {
      items: ['Safety relay', 'HMI panel'],
      build: 'Factory automation',
      reason: 'Bought PLCs and sensors but no safety relay or operator panel.',
      timing: null,
    },
    claims: [
      c('GSTIN', '29ABCPV7788Q1Z4 (Karnataka)', [
        ['R_0121', 'order', 88],
        ['R_0019', 'gst', 90],
      ]),
      c('Bought', 'PLC units, proximity sensors', [['R_0121', 'order', 88]]),
      c('Contact person', 'Meera Nair', [['R_0099', 'enquiry', 160]], true, 'P_044'),
    ],
  },
  {
    id: 'A_036',
    name: 'Deccan Institute of Technology',
    pin: '411038',
    district: 'Pune',
    phone: '9822011223',
    domain: 'deccanit.ac.in',
    state: 'Confirmed',
    confidence: 0.93,
    merged: { order: 1, enquiry: 1, gst: 1 },
    stage: 'Tendering',
    value: 72000,
    lastOrder: 230,
    pitch: {
      items: ['LiDAR', 'Motor driver'],
      build: 'AMR build',
      reason: 'Open tender for LiDAR; owns the chassis and controller already.',
      timing: 'Budget cycle: pitch in Feb–Mar',
    },
    claims: [
      c('GSTIN', '27AAATD1122C1Z9 (Maharashtra)', [
        ['R_0201', 'gst', 150],
        ['R_0133', 'order', 230],
      ]),
      c('Open tender', 'LiDAR sensors for robotics lab', [
        ['R_0260', 'tender', 9, 'T1'],
        ['R_0261', 'tender', 9, 'T1'],
      ]),
      c('Bought', 'Robot chassis, controller board', [['R_0133', 'order', 230]]),
    ],
  },
  {
    id: 'A_052',
    name: 'Garuda UAV Systems LLP',
    pin: '411045',
    district: 'Pune',
    phone: '9765000111',
    domain: 'garudauav.in',
    state: 'Probable',
    confidence: 0.72,
    merged: { gst: 1 },
    stage: 'Prospect',
    value: 0,
    lastOrder: null,
    pitch: { items: ['LiDAR'], build: 'Drone build', reason: 'Never ordered. Public tender asks for LiDAR.', timing: null },
    claims: [
      c('GSTIN', '27AAZFG5566H1Z1 (Maharashtra)', [['R_0205', 'gst', 60]]),
      c('Open tender', 'LiDAR payload', [['R_0270', 'tender', 14]]),
      c('Annual turnover', '₹1.5 Cr', [['R_0280', 'job', 60]]),
    ],
  },
  {
    id: 'A_057',
    name: 'Kaveri Agri Drones Private Limited',
    pin: '641004',
    district: 'Coimbatore',
    phone: '9443022110',
    domain: 'kaveridrones.in',
    state: 'Probable',
    confidence: 0.69,
    merged: { udyam: 1 },
    stage: 'Prospect',
    value: 0,
    lastOrder: null,
    pitch: {
      items: ['Flight controller'],
      build: 'Drone build',
      reason: 'Never ordered. Hiring drone assembly technicians.',
      timing: null,
    },
    claims: [c('Hiring', 'Drone assembly technician', [['R_0281', 'job', 20]])],
  },
];

export const PEOPLE = [
  {
    person_key: 'P_031',
    name: 'Rahul Sharma',
    email: 'rahul@acmerobotics.in',
    phone: '9845012345',
    account: 'A_017',
    records: [
      { record_id: 'R_0142', type: 'order', fields: ['person', 'phone'], purpose: 'Fulfilment and invoicing' },
      { record_id: 'R_0096', type: 'enquiry', fields: ['person', 'email', 'phone'], purpose: 'Replying to an enquiry' },
      { record_id: 'R_0311', type: 'session', fields: ['email', 'ip'], purpose: 'Website analytics' },
      { record_id: 'R_0312', type: 'session', fields: ['ip'], purpose: 'Website analytics' },
    ],
  },
  {
    person_key: 'P_044',
    name: 'Meera Nair',
    email: 'meera@svautomation.in',
    phone: '9900112233',
    account: 'A_031',
    records: [{ record_id: 'R_0099', type: 'enquiry', fields: ['person', 'email', 'phone'], purpose: 'Replying to an enquiry' }],
  },
];

// Example numbers from section 6 of the build plan. They are not measured results.
export const METRICS = {
  identity_records: 290,
  true_pairs: 512,
  proofgraph: { tp: 490, fp: 2, fn: 22 },
  naive: { match_rate: 0.962, false_merge_rate: 0.261 },
  errors: [
    { kind: 'missed', a: 'R_0201', b: 'R_0188', evidence: ['exact name'], points: 1.5, probability: 0.82, in_review_queue: true },
    {
      kind: 'wrong_merge',
      a: 'R_0044',
      b: 'R_0057',
      evidence: ['same phone', 'similar name'],
      points: 2,
      probability: 0.93,
      in_review_queue: false,
    },
  ],
};

export const REVIEW = [
  {
    a: { record_id: 'R_0201', type: 'enquiry', summary: 'Utkarsh Additive Ent. · 99481 10325' },
    b: { record_id: 'R_0188', type: 'order', summary: 'Utkarsh Additive · 94636 35296 · 560073' },
    probability: 0.82,
    points: 1.5,
    evidence: { strong: ['exact name'], weak: [], against: [] },
  },
  {
    a: { record_id: 'R_0099', type: 'enquiry', summary: 'Shree Venkateshwara Automations · Meera Nair' },
    b: { record_id: 'R_0121', type: 'order', summary: 'Sri Venkateshwara Automation · 560058' },
    probability: 0.88,
    points: 1.5,
    evidence: { strong: ['similar name'], weak: ['same district'], against: [] },
  },
];

export const LEADS = [
  {
    account_id: 'A_052',
    name: 'Garuda UAV Systems LLP',
    district: 'Pune',
    score: 6.5,
    evidence: ['Drone manufacturing, like 9 paying customers, 2 in Pune', 'GeM tender: LiDAR (Probable)'],
  },
  {
    account_id: 'A_057',
    name: 'Kaveri Agri Drones Private Limited',
    district: 'Coimbatore',
    score: 3,
    evidence: ['Drone manufacturing, like 2 paying customers elsewhere', 'Hiring: drone assembly technician'],
  },
];
