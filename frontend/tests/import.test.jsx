import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Import from '../src/pages/Import.jsx';
import { setUseMocks } from '../src/api.js';
import { guessMapping, parseCsv, SAMPLE_CSV } from '../src/lib/csv.js';

afterEach(cleanup);

describe('import', () => {
  it('reads quoted fields and guesses the columns', () => {
    const { header, rows } = parseCsv(SAMPLE_CSV);
    expect(rows[0]).toContain('Frame, carbon');
    expect(guessMapping(header).company_name).toBe('Party Name');
  });

  it('previews the sample and does not import in demo mode', () => {
    setUseMocks(true);
    render(<Import />);
    fireEvent.click(screen.getByRole('button', { name: 'Try the sample file' }));
    expect(screen.getByText(/Preview, first 3 of 3 rows/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import 3 rows' }).disabled).toBe(true);
  });
});
