// The app against the backend's real reply shapes.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alertList, createAlertStream, fetchAlerts, normaliseAlert } from '../src/notify/stream.js';

vi.mock('../src/api.js', () => ({
  api: {
    priority: vi.fn(),
    mergeTrace: vi.fn(),
    search: vi.fn(),
    imports: vi.fn().mockResolvedValue([]),
    uploadAnalysis: vi.fn(),
    uploadAnalysisUrl: (id, ext) => `http://x:8001/api/v1/imports/${id}/analysis.${ext}`,
  },
}));
import { fireEvent } from '@testing-library/react';
import { api } from '../src/api.js';
import MergeTrace from '../src/components/MergeTrace.jsx';
import Search from '../src/screens/Search.jsx';
import UploadAnalysis from '../src/components/UploadAnalysis.jsx';
import Today from '../src/screens/Today.jsx';

// One alert exactly as GET /api/v1/alerts returns it on the real data.
const REAL = {
  id: 'AL-0C6839F3AA',
  account_id: 'A_1960',
  account_name: 'YOTTEC SYSTEMS LLP',
  record_ids: ['UDY01980', 'UDY01981'],
  trigger: 'legal_form',
  title: 'Same name, two kinds of company',
  reason: 'An LLP and a limited company are separate legal entities.',
  probability: 0.9707,
  severity: 'Medium',
  suggested_action: 'split',
  groups: [
    [{ record_id: 'UDY01980', type: 'udyam', name: 'YOTTEC SYSTEMS LLP' }],
    [
      { record_id: 'UDY01981', type: 'udyam', name: 'YOTTEC SYSTEMS PRIVATE LIMITED' },
      { record_id: 'UDY01990', type: 'udyam', name: 'YOTTEC SYSTEMS PVT LTD' },
    ],
  ],
  created_at: '2026-12-29T05:24:24+05:30',
};

class FakeEventSource {
  static all = [];
  constructor(url) {
    this.url = url;
    this.handlers = {};
    FakeEventSource.all.push(this);
  }
  addEventListener(name, fn) {
    this.handlers[name] = fn;
  }
  emit(name, data) {
    this.handlers[name]?.({ data: JSON.stringify(data) });
  }
  close() {}
}

beforeEach(() => {
  FakeEventSource.all = [];
});
afterEach(() => vi.clearAllMocks());

describe('alerts from the final backend', () => {
  it('turns record groups into the two records shown side by side, and lowercases severity', () => {
    const a = normaliseAlert(REAL);
    expect(a.severity).toBe('medium');
    expect(a.records.map((r) => [r.record_id, r.name, r.more])).toEqual([
      ['UDY01980', 'YOTTEC SYSTEMS LLP', 0],
      ['UDY01981', 'YOTTEC SYSTEMS PRIVATE LIMITED', 1],
    ]);
  });

  it('reads both {alerts: [...]} and a plain list', async () => {
    expect(alertList({ alerts: [REAL], history: [] })).toHaveLength(1);
    expect(alertList([REAL])).toHaveLength(1);
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ alerts: [REAL], history: [] }) });
    const list = await fetchAlerts('http://x:8000', fetchImpl);
    expect(list[0].id).toBe('AL-0C6839F3AA');
  });

  it('passes each snapshot on, so an alert split on another phone disappears from this one', () => {
    const snaps = [];
    createAlertStream({ baseUrl: 'http://x:8000', EventSourceImpl: FakeEventSource, onAlert: () => {}, onSnapshot: (l) => snaps.push(l) });
    const es = FakeEventSource.all[0];
    es.emit('snapshot', [REAL]);
    es.emit('snapshot', []);
    expect(snaps.map((l) => l.length)).toEqual([1, 0]);
  });
});

const PRIORITY = {
  took_ms: 3,
  checked_first: 2,
  checked_ms: 1,
  accounts: [
    {
      account_id: 'A_1',
      name: 'Helios Robotics LLP',
      stage: 'Evaluating',
      district: 'Mysuru',
      priority: 92.3,
      why: ['₹152,000 bought so far', 'last website visit 3 days ago'],
      merge: { state: 'safe', label: 'Merge looks right', rows: 5, alert_id: null },
    },
    {
      account_id: 'A_2',
      name: 'Meridian Robotics Private Limited',
      stage: 'Active buyer',
      priority: 78.3,
      why: ['₹163,000 bought so far'],
      merge: { state: 'false_merge', label: 'Possible false merge', rows: 4, alert_id: 'AL-1' },
    },
  ],
};

describe('Today: who to approach first', () => {
  it('puts the top-priority customer first and shows the merge check for each', async () => {
    api.priority.mockResolvedValue(PRIORITY);
    render(
      <MemoryRouter>
        <Today />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Helios Robotics LLP')).toBeInTheDocument();
    expect(screen.getByText('₹152,000 bought so far; last website visit 3 days ago')).toBeInTheDocument();
    expect(screen.getByText('5 rows merged, looks right')).toBeInTheDocument();
    expect(screen.getByText('Possible false merge').closest('a')).toHaveAttribute('href', '/alerts#AL-1');
    expect(screen.getByText(/The top 2 were checked for false merges first/)).toBeInTheDocument();
    expect(screen.getByText('78')).toBeInTheDocument();
  });
});

describe('Merged rows', () => {
  it('lists each row in joining order with the clue that joined it', async () => {
    api.mergeTrace.mockResolvedValue({
      merged_rows: 2,
      activity_rows: 1,
      rows: [
        {
          step: 1,
          record_id: 'R00033',
          source: 'GST record',
          name: 'Helios Robotics LLP',
          gstin: '29JFVCP2596Z1ZZ',
          joined_to: null,
          how: 'first row',
        },
        {
          step: 2,
          record_id: 'R00030',
          source: 'order',
          name: 'Helios Robotics',
          gstin: '29JFVCP2596Z1ZZ',
          joined_to: 'R00033',
          probability: 0.9999,
          how: 'same GSTIN (29JFVCP2596Z1ZZ)',
          clues: ['same GSTIN (29JFVCP2596Z1ZZ)', 'same phone'],
          against: [],
        },
      ],
      activity: [{ record_id: 'S1', source: 'website visit', days_ago: 3 }],
    });
    render(<MergeTrace accountId="A_1" />);
    expect(await screen.findByText('same GSTIN (29JFVCP2596Z1ZZ)')).toBeInTheDocument();
    expect(screen.getByText('99.9%')).toBeInTheDocument();
    expect(screen.getByText('Also: same phone')).toBeInTheDocument();
    expect(screen.getByText(/1 activity row linked/)).toBeInTheDocument();
  });
});

describe('Hybrid search', () => {
  it('shows the time taken and how keyword, meaning and spelling matched', async () => {
    api.search.mockResolvedValue({
      took_ms: 1.1,
      results: [
        {
          account_id: 'A_9',
          name: 'Nova Electronics LLP',
          matched_on: 'semantic',
          records: 3,
          signals: { keyword: 0, semantic: 0.9, vector: 0.6 },
        },
      ],
    });
    render(
      <MemoryRouter>
        <Search />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Search customers'), { target: { value: 'novva' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Nova Electronics LLP')).toBeInTheDocument();
    expect(screen.getByText(/1 match in 1.1 ms/)).toBeInTheDocument();
    expect(screen.getByLabelText('How each signal matched')).toBeInTheDocument();
  });
});

describe('What an upload did', () => {
  it('shows each row, its customer, priority and merge check, and offers Excel and CSV downloads', async () => {
    api.uploadAnalysis.mockResolvedValue({
      import_id: 'IMP-0007',
      file_name: 'live_demo_orders.csv',
      took_ms: 42,
      summary: { rows: 2, joined_existing: 1, new_customers: 1, customers: 2, false_merges: 1, to_check: 0 },
      customers: [
        {
          account_id: 'A_5',
          name: 'Tridentra Automation',
          rank: 3,
          priority: 81.2,
          stage: 'Active buyer',
          why: ['last order 2 days ago'],
          rows_from_file: 1,
          merge: { state: 'false_merge', label: 'Possible false merge', alert_id: 'AL-9', rows: 3, order: 1 },
        },
      ],
      rows: [
        {
          line: 1,
          record_id: 'IMP000001',
          name: 'M/s TRIDENTRA AUTOMATION PVT LTD',
          result: 'Joined existing customer',
          customer: 'Tridentra Automation',
          joined_by: 'same GSTIN (29AAHCT2093K1ZU) (with R00100)',
          probability: 0.999,
          priority: 81.2,
          rank: 3,
          merge_check: 'Possible false merge',
        },
        {
          line: 2,
          record_id: 'IMP000002',
          name: 'Newco Drones',
          result: 'New customer',
          customer: 'Newco Drones',
          priority: 12,
          rank: 300,
        },
      ],
    });
    render(
      <MemoryRouter>
        <UploadAnalysis importId="IMP-0007" />
      </MemoryRouter>,
    );
    expect(await screen.findByText('What this upload did')).toBeInTheDocument();
    expect(screen.getByText('same GSTIN (29AAHCT2093K1ZU) (with R00100)')).toBeInTheDocument();
    expect(screen.getByText('Priority 81, rank #3, possible false merge')).toBeInTheDocument();
    expect(screen.getByText('Possible false merge').closest('a')).toHaveAttribute('href', '/alerts#AL-9');
    expect(screen.getByRole('link', { name: /Download Excel/ })).toHaveAttribute(
      'href',
      'http://x:8001/api/v1/imports/IMP-0007/analysis.xlsx',
    );
    expect(screen.getByRole('link', { name: 'Download CSV' })).toHaveAttribute(
      'href',
      'http://x:8001/api/v1/imports/IMP-0007/analysis.csv',
    );
  });
});
