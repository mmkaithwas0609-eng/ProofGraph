// Words and figures on the landing page. Market figures come from slide 6 of the finale deck.
export const NAV = [
  ['overview', 'Overview'],
  ['problem', 'Problem'],
  ['solution', 'Solution'],
  ['features', 'Features'],
  ['architecture', 'Architecture'],
  ['market', 'Market'],
  ['team', 'Team'],
];

export const PROBLEMS = [
  ['No shared ID', 'Phone, WhatsApp, IndiaMART, walk-ins, web and tenders each keep their own list.'],
  ['GSTIN changes by state', 'A company with three branches has three GSTINs. Only the PAN inside them is the same.'],
  ['Personal numbers hide the firm', 'A buyer writes from Gmail and a private mobile. The company name never appears.'],
  ['Names are spelled many ways', 'Sri and Shree, Pvt Ltd and Private Limited, Hindi and Kannada.'],
  ['Two reps call one buyer', 'Each one has half the history, and the buyer hears two different pitches.'],
  ['Old facts look current', 'A two-year-old phone number sits next to last week’s order with nothing to tell them apart.'],
];

export const FLOW = [
  ['Collect', 'Orders, enquiries, GST and Udyam records, web sessions, tenders and job posts.', '/how/upload'],
  ['Clean', 'Names, GSTINs, phones and PINs are brought to one form.', '/how/pipeline'],
  ['Match', 'Clues add up to a probability. Anyone can check the sum.', '/how/scoring'],
  ['Claims', 'Each fact keeps its sources and fades with a half-life.', '/how/confidence'],
  ['Watch', 'An alert fires when an account may hold two companies.', '/how/alerts'],
];

export const PEOPLE = [
  [
    'Field rep',
    'Who am I meeting, and what do I pitch?',
    'A one-screen brief that names the missing part and why.',
    '/search',
    'Find a customer',
  ],
  [
    'Telecaller',
    'Who should I call today?',
    'A PIN or district gives a call list, ranked by value and recency.',
    '/territory',
    'Open a territory',
  ],
  [
    'Marketer',
    'Which builders lack a flight controller?',
    'Segments come from what each build is missing.',
    '/how/segments',
    'See segments',
  ],
  [
    'Sales leader',
    'Where will the next order come from?',
    'Lookalike companies that have never ordered, from public records.',
    '/leads',
    'See leads',
  ],
];

// [name, what it does, page] - no page means it is not built yet.
export const FEATURES = [
  [
    'Matching you can trust',
    [
      ['False-merge guard', 'A merge needs 0.90 and two independent points. A shared IP address gives none.', '/how/scoring'],
      ['Blocked by PAN', 'Two companies with different PANs never merge.', '/how/scoring'],
      ['GSTIN to PAN linking', 'Branches in different states join one legal company.', '/how/scoring'],
      ['Indian name cleaning', 'Pvt Ltd, M/s, Shree and Sri are treated as one.', '/how/pipeline'],
      ['PIN typo tolerance', 'A PIN one digit off is checked against its district.', '/simulator'],
      ['False-merge alerts', 'Split or keep, with the reason written out.', '/how/alerts'],
      ['Learned weights', 'Logistic regression, next to the hand-set rules.', '/how/scoring'],
      ['Benchmark on 15 datasets', 'Run it live with your own settings.', '/simulator'],
    ],
  ],
  [
    'Proof for every fact',
    [
      ['Claims with sources', 'Value, sources, last seen and confidence.', '/search'],
      ['Copies count once', 'A tender and its mirror are one source.', '/how/confidence'],
      ['Freshness decay', 'Each kind of source has its own half-life.', '/how/confidence'],
      ['Honest states', 'Confirmed, Probable, Unknown or Stale.', '/how/confidence'],
      ['Knowledge graph', 'See which record joined which, and by what.', '/how/graph'],
    ],
  ],
  [
    'Help for the rep',
    [
      ['Account brief', 'Identity, purchases, browsing and tenders on one screen.', '/search'],
      ['Missing-part pitch', 'Bought a frame and motors but no flight controller? Pitch that.', '/search'],
      ['Buying stage', 'Tendering, evaluating, active or repeat due.', '/how/segments'],
      ['Budget timing', 'Schools and colleges are flagged for February and March.', '/search'],
      ['Voice brief', 'Hear the pitch in English or Hindi, using your device’s own voice.', '/search'],
      ['Offline briefs', 'Tomorrow’s visits saved on the phone.', null],
      ['Visit notes as claims', 'What a rep hears becomes a sourced fact.', null],
    ],
  ],
  [
    'Data and privacy',
    [
      ['Live file upload', 'CSV, Excel and Tally XML, row by row.', '/how/upload'],
      ['Find and erase a person', 'With a numbered DPDP receipt.', '/privacy'],
      ['One-tap review', 'Reps answer “same company?” and the score moves.', '/review'],
      ['Sign-in for writes', 'Decisions carry the name of the person who made them.', '/signin'],
      ['Live CRM and ERP connectors', 'Changes flow in on their own.', null],
    ],
  ],
];

export const MARKET = [
  ['10.53 crore', 'MSME registrations in India', 'Ministry of MSME dashboard, 27 Dec 2026'],
  ['₹1,500–3,000', 'per rep per month, as an add-on to Tally or Zoho', 'Our planned price'],
  ['₹2,700 crore', 'serviceable market a year: 1,00,000 sellers with 10 reps', 'Our base case at ₹2,250 per rep'],
  ['13 May 2027', 'most DPDP Act duties begin', 'DPDP timeline'],
];

export const COMPARE = {
  columns: ['ProofGraph', 'Company data', 'Contact tools', 'CRMs'],
  rows: [
    ['Merges duplicate customers', 'Yes', 'Partial', 'Partial', 'Yes'],
    ['Explains each merge', 'Yes', 'No', 'No', 'Partial'],
    ['Source, date and confidence', 'Yes', 'Partial', 'Partial', 'No'],
    ['Pitches the missing part', 'Yes', 'No', 'No', 'Partial'],
    ['Runs privately', 'Yes', 'No', 'No', 'Partial'],
    ['Supplies new phone numbers', 'No', 'Partial', 'Yes', 'No'],
    ['Full CRM workflow', 'No', 'No', 'Partial', 'Yes'],
  ],
};

export const TEAM = [
  ['Milind Kaithwas', 'Team leader'],
  ['Riddhima Utreja', 'Member'],
  ['Shreya Upadhyay', 'Member'],
  ['Zayd Anees', 'Member'],
];
