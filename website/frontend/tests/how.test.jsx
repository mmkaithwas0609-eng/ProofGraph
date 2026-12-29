import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/api.js', () => ({
  api: {
    priority: vi.fn().mockResolvedValue({ checked_first: 20, checked_ms: 41, accounts: [] }),
    search: vi.fn().mockResolvedValue({ took_ms: 1.4, results: [] }),
    metrics: vi
      .fn()
      .mockResolvedValue({ proofgraph: { match_rate: 0.9881, false_merge_rate: 0.0075 }, naive: { false_merge_rate: 0.5712 } }),
  },
}));
import HowItWorks from '../src/screens/HowItWorks.jsx';

describe('How it works', () => {
  it('shows the four rules with live numbers from the server', async () => {
    render(
      <MemoryRouter>
        <HowItWorks />
      </MemoryRouter>,
    );
    expect(screen.getByText('priority = 100 × (0.45 × importance + 0.40 × recency + 0.15 × stage)')).toBeInTheDocument();
    expect(screen.getByText('score = 0.45 × keyword + 0.25 × meaning + 0.30 × spelling')).toBeInTheDocument();
    expect(await screen.findByText(/checked for false merges in 41 ms/)).toBeInTheDocument();
    expect(await screen.findByText(/“robotics” just took 1.4 ms/)).toBeInTheDocument();
    expect(await screen.findByText('98.8%')).toBeInTheDocument();
    expect(screen.getByText(/merge wrongly 57.1% of the time/)).toBeInTheDocument();
  });
});
