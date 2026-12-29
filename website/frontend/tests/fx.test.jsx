import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CountUp from '../src/fx/CountUp.jsx';
import GraphField from '../src/fx/GraphField.jsx';

afterEach(() => {
  delete window.matchMedia;
  vi.useRealTimers();
});

describe('website motion', () => {
  it('shows the final number at once when motion is reduced', () => {
    window.matchMedia = () => ({ matches: true });
    render(<CountUp value={94} />);
    expect(screen.getByText('94')).toBeInTheDocument();
  });

  it('counts up to the number when motion is allowed', async () => {
    window.matchMedia = () => ({ matches: false });
    render(<CountUp value={98.8} decimals={1} suffix="%" duration={50} />);
    expect(screen.getByText('0.0%')).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 200)));
    expect(screen.getByText('98.8%')).toBeInTheDocument();
  });

  it('draws the merging-graph background only where a canvas exists, without errors', () => {
    const { container } = render(<GraphField />);
    expect(container.querySelector('canvas.constellation')).toHaveAttribute('aria-hidden', 'true');
  });
});
