import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api.js';
import Upload from '../src/screens/Upload.jsx';
import { resetSettingsForTests, saveSettings } from '../src/settings.js';

vi.mock('../src/api.js', () => ({
  api: {
    importPreview: vi.fn(),
    importFile: vi.fn(),
    imports: vi.fn(),
    resetDemo: vi.fn(),
    uploadAnalysis: vi.fn(() => new Promise(() => {})),
    uploadAnalysisUrl: (id, ext) => `http://x:8001/api/v1/imports/${id}/analysis.${ext}`,
  },
}));

const preview = {
  file_name: 'leads.csv',
  format: 'csv',
  rows_total: 2,
  headers: ['Party Name', 'Mobile No', 'Pin Code'],
  preset: null,
  suggested_mapping: { company_name: 'Party Name', phone: ['Mobile No'], pin: 'Pin Code' },
  suggested_record_type: null,
  record_types: ['order', 'enquiry'],
  sample: [{ 'Party Name': 'Nova Drones', 'Mobile No': '9845012345', 'Pin Code': '560058' }],
};
const imported = {
  import_id: 'IMP-0001',
  file_name: 'leads.csv',
  format: 'csv',
  record_type: 'enquiry',
  rows_in: 2,
  rows_added: 2,
  rows_skipped: 1,
  skipped: [{ line: 3, reason: 'No company name' }],
  accounts_after: 551,
};

const show = () =>
  render(
    <MemoryRouter>
      <Upload />
    </MemoryRouter>,
  );

beforeEach(() => {
  resetSettingsForTests();
  vi.clearAllMocks();
  api.imports.mockResolvedValue([{ import_id: 'IMP-0000', file_name: 'old.csv', rows_added: 5, rows_skipped: 0 }]);
  api.importPreview.mockResolvedValue(preview);
  api.importFile.mockResolvedValue(imported);
});

describe('Upload screen', () => {
  it('previews a file, keeps the suggested columns and imports with the chosen type', async () => {
    show();
    expect(await screen.findByText('old.csv')).toBeInTheDocument();
    const file = new File(['x'], 'leads.csv', { type: 'text/csv' });
    fireEvent.change(document.querySelector('input[type=file]'), { target: { files: [file] } });
    expect(await screen.findByText(/2 rows found · CSV/)).toBeInTheDocument();
    expect(screen.getByText('Nova Drones')).toBeInTheDocument();
    expect(screen.getByLabelText('Phone')).toHaveValue('Mobile No');
    fireEvent.change(screen.getByLabelText('What kind of rows?'), { target: { value: 'enquiry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 rows' }));
    await waitFor(() => expect(api.importFile).toHaveBeenCalled());
    const [sent, mapping, type, parent] = api.importFile.mock.calls[0];
    expect(sent.name).toBe('leads.csv');
    expect(mapping).toMatchObject({ company_name: 'Party Name', phone: 'Mobile No', pin: 'Pin Code', gstin: '' });
    expect(type).toBe('enquiry');
    expect(parent).toBe('');
    expect(await screen.findByText('Imported 2 rows')).toBeInTheDocument();
    expect(screen.getByText('1 skipped · 551 customers now')).toBeInTheDocument();
    expect(screen.getByText('Line 3: No company name')).toBeInTheDocument();
  });

  it('uploads a demo sample in one tap (Tally XML keeps only customers)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, blob: async () => new Blob(['<ENVELOPE/>']) });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Tally customer ledgers (.xml)' }));
    await waitFor(() => expect(api.importFile).toHaveBeenCalled());
    expect(globalThis.fetch).toHaveBeenCalledWith('/samples/tally_ledgers.xml');
    const [sent, mapping, type, parent] = api.importFile.mock.calls[0];
    expect([sent.name, mapping, type, parent]).toEqual(['tally_ledgers.xml', null, undefined, 'Sundry Debtors']);
    expect(await screen.findByText('Imported 2 rows')).toBeInTheDocument();
  });

  it('asks before putting the starting data back', async () => {
    api.resetDemo.mockResolvedValue({ records: 600, accounts: 89, alerts: 3, review: 22 });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Put the starting data back' }));
    expect(api.resetDemo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, put it back' }));
    await waitFor(() => expect(api.resetDemo).toHaveBeenCalled());
    expect(await screen.findByText('The starting data is back: 600 rows, 89 customers, 3 open alerts')).toBeInTheDocument();
  });

  it('shows the server reason when an upload is refused', async () => {
    api.importPreview.mockRejectedValue(new Error('Old .xls files are not supported.'));
    show();
    fireEvent.change(document.querySelector('input[type=file]'), { target: { files: [new File(['x'], 'a.xls')] } });
    expect(await screen.findByText('Upload failed: Old .xls files are not supported.')).toBeInTheDocument();
  });

  it('explains that uploading needs the server in demo mode', () => {
    saveSettings({ demoData: true });
    show();
    expect(screen.getByText(/Uploading needs the server/)).toBeInTheDocument();
    expect(api.imports).not.toHaveBeenCalled();
  });
});
