import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Settings from '../src/screens/Settings.jsx';
import { loadSettings, resetSettingsForTests } from '../src/settings.js';

beforeEach(() => resetSettingsForTests());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = () =>
  render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>,
  );

describe('Settings screen', () => {
  it('saves the server address', () => {
    show();
    fireEvent.change(screen.getByPlaceholderText('http://192.168.1.20:8001'), { target: { value: '192.168.1.44:8000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(loadSettings().serverUrl).toBe('http://192.168.1.44:8000');
  });

  it('switches every label to Kannada', () => {
    show();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'kn' } });
    expect(screen.getByRole('heading', { name: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು' })).toBeTruthy();
  });

  it('shows the result of a connection test', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ records: 600, accounts: 120 }) });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('600 records, 120 accounts'));
  });
});
