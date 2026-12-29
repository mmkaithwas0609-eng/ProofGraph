import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Review from '../src/screens/Review.jsx';
import { api } from '../src/api.js';
vi.mock('../src/api.js', () => ({ api: { review: vi.fn(), labelReview: vi.fn() } }));
const pair = {
  a: { record_id: 'R1', type: 'gst', summary: 'Acme Technologies' },
  b: { record_id: 'R2', type: 'order', summary: 'Acme Builders' },
  probability: 0.61,
  points: 2,
  evidence: { strong: ['Same phone'], weak: ['Similar name'], against: ['Different company suffix'] },
};
beforeEach(() => {
  vi.clearAllMocks();
  api.review.mockResolvedValue([pair]);
  api.labelReview.mockResolvedValue({});
});
describe('AC3 review queue', () => {
  it('shows one pair and its evidence', async () => {
    render(<Review />);
    expect(await screen.findByText('Acme Technologies')).toBeTruthy();
    expect(screen.getByText('Same phone')).toBeTruthy();
    expect(screen.queryByText('Acme Builders', { selector: 'h2' })).toBeTruthy();
  });
  it('saves the human decision and advances the queue', async () => {
    render(<Review />);
    fireEvent.click(await screen.findByRole('button', { name: 'Different companies' }));
    await waitFor(() => expect(api.labelReview).toHaveBeenCalledWith('R1', 'R2', 'different'));
    expect(await screen.findByText("You're all caught up.")).toBeTruthy();
  });
});
