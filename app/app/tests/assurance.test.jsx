import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import WhySheet from '../src/components/WhySheet.jsx';
import FreshnessBar from '../src/components/FreshnessBar.jsx';
import { readSavedBriefs, saveBrief, getSavedBrief, clearSavedBriefs } from '../src/offlineBriefs.js';

beforeEach(() => {
  localStorage.clear();
});

describe('AC2 assurance', () => {
  it('explains a fact and displays source freshness', () => {
    render(
      <WhySheet
        claim={{
          fact: 'GSTIN',
          value: '29ABCDE1234F1Z5',
          confidence: 0.97,
          sources: [{ record_id: 'R1', type: 'gst', days_ago: 30, freshness: 0.89 }],
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('Why this score?')).toBeTruthy();
    expect(screen.getByText(/1 source record supports this fact/)).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: /gst freshness/i })).toBeTruthy();
  });
  it('renders freshness as a bounded progress value', () => {
    render(<FreshnessBar source={{ type: 'order', days_ago: 4, freshness: 1.4 }} />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
  });
});

describe('AC3 offline brief storage', () => {
  it('keeps only the 20 most recently saved unique briefs', () => {
    for (let i = 0; i < 22; i += 1) saveBrief({ account_id: `A${i}`, legal_name: `Company ${i}` });
    expect(readSavedBriefs()).toHaveLength(20);
    expect(getSavedBrief('A21').legal_name).toBe('Company 21');
    expect(getSavedBrief('A0')).toBeNull();
  });
  it('updates an existing brief rather than duplicating it', () => {
    saveBrief({ account_id: 'A1', legal_name: 'Old name' });
    saveBrief({ account_id: 'A1', legal_name: 'New name' });
    expect(readSavedBriefs()).toHaveLength(1);
    expect(getSavedBrief('A1').legal_name).toBe('New name');
  });
  it('clears saved briefs', () => {
    saveBrief({ account_id: 'A1' });
    clearSavedBriefs();
    expect(readSavedBriefs()).toHaveLength(0);
  });
});
