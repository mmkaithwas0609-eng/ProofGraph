import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Badge from '../src/components/Badge.jsx';
describe('Badge', () => {
  it('shows confidence state and percentage', () => {
    render(<Badge state="Confirmed" confidence={0.97} />);
    expect(screen.getByText(/Confirmed/)).toBeInTheDocument();
    expect(screen.getByText(/97%/)).toBeInTheDocument();
  });
  it('falls back to Unknown for unsupported states', () => {
    render(<Badge state="Other" />);
    expect(screen.getByText(/Unknown/)).toBeInTheDocument();
  });
});
