// The response examples from section 6.1 of the build plan, copied as written.
export const CONTRACT = {
  health: { db: true, records: 412, accounts: 61, dataset_seed: 7 },
  search: {
    query: 'acme',
    took_ms: 38,
    results: [
      {
        account_id: 'A_017',
        name: 'Acme Robotics Private Limited',
        matched_on: 'name',
        district: 'Bengaluru Urban',
        identity_state: 'Confirmed',
        records: 7,
      },
    ],
  },
  account: {
    account_id: 'A_017',
    legal_name: 'Acme Robotics Private Limited',
    identity: { state: 'Confirmed', confidence: 0.94, merged: { order: 3, enquiry: 1, session: 2, gst: 2, udyam: 1 } },
    stage: 'Evaluating',
    lifetime_value_inr: 184000,
    last_order_days: 21,
    pitch: {
      items: ['Flight controller', 'LiPo battery'],
      build: 'Drone build',
      reason: 'Bought frame, motors and ESCs but no flight controller; browsed it this fortnight.',
      timing: null,
    },
    claims: [
      {
        fact: 'GSTIN',
        value: '29AAACA1234B1Z5 (Karnataka)',
        state: 'Confirmed',
        confidence: 0.97,
        last_seen_days: 21,
        origins: 2,
        pii: false,
        sources: [{ record_id: 'R_0142', type: 'order', days_ago: 21, reliability: 0.95, freshness: 0.92 }],
      },
    ],
  },
  territory: {
    filter: { pin: '560058', district: 'Bengaluru Urban', build: null },
    accounts: [
      {
        account_id: 'A_017',
        name: 'Acme Robotics Private Limited',
        score: 142.6,
        lifetime_value_inr: 184000,
        last_order_days: 21,
        stage: 'Evaluating',
        top_gap: 'Flight controller',
      },
    ],
  },
  metrics: {
    identity_records: 290,
    true_pairs: 512,
    proofgraph: { match_rate: 0.957, false_merge_rate: 0.004, tp: 490, fp: 2, fn: 22 },
    naive: { match_rate: 0.962, false_merge_rate: 0.261 },
    errors: [{ kind: 'missed', a: 'R_0201', b: 'R_0188', evidence: ['exact name'], points: 1.5, probability: 0.82, in_review_queue: true }],
  },
  review: [
    {
      a: { record_id: 'R_0201', type: 'enquiry', summary: 'Utkarsh Additive Ent. · 99481 10325' },
      b: { record_id: 'R_0188', type: 'order', summary: 'Utkarsh Additive · 94636 35296 · 560073' },
      probability: 0.82,
      points: 1.5,
      evidence: { strong: ['exact name'], weak: [], against: [] },
    },
  ],
  leads: [
    {
      account_id: 'A_052',
      name: 'Garuda UAV Systems LLP',
      district: 'Pune',
      score: 6.5,
      evidence: ['Drone manufacturing, like 9 paying customers, 2 in Pune', 'GeM tender: LiDAR (Probable)'],
    },
  ],
  people: [
    {
      person_key: 'P_031',
      name: 'Rahul Sharma',
      records: [{ record_id: 'R_0142', type: 'order', fields: ['email', 'phone'], purpose: 'Fulfilment and invoicing' }],
    },
  ],
  receipt: {
    receipt_id: 'DPDP-000412',
    time: '2026-12-15T14:02:11+05:30',
    person_key: 'P_031',
    records_changed: 4,
    fields_erased: ['person', 'email', 'phone', 'ip'],
    kept: 'Business identifiers (GSTIN, PAN, company name) are not personal data',
  },
};
