import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AlertsProvider } from '../src/notify/AlertsProvider.jsx';
import Alerts from '../src/screens/Alerts.jsx';
import { resetSettingsForTests, saveSettings } from '../src/settings.js';

beforeEach(() => resetSettingsForTests());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function show(props) {
  return render(
    <MemoryRouter initialEntries={['/alerts']}>
      <AlertsProvider {...props}>
        <Alerts />
      </AlertsProvider>
    </MemoryRouter>,
  );
}

describe('Alerts in demo mode', () => {
  it('shows the saved alerts, then a live one arrives and notifies once', async () => {
    saveSettings({ demoData: true });
    const notify = vi.fn();
    show({ notify, demoLiveAfterMs: 20 });
    expect(screen.getByText('Acme Robotics Private Limited')).toBeTruthy();
    expect(screen.getByText('Demo alerts (server not connected)')).toBeTruthy();
    expect(notify).not.toHaveBeenCalled(); // the starting list is not news
    await waitFor(() => expect(screen.getAllByText('Deccan Drone Works LLP').length).toBeGreaterThan(0));
    expect(notify).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert').textContent).toContain('Possible wrong merge');
  });

  it('Split removes the alert and thanks the rep', async () => {
    saveSettings({ demoData: true });
    show({ notify: vi.fn(), demoLiveAfterMs: 999999 });
    const card = screen.getByText('Acme Robotics Private Limited').closest('article');
    fireEvent.click(card.querySelector('button'));
    await waitFor(() => expect(screen.queryByText('Acme Robotics Private Limited')).toBeNull());
    expect(screen.getByText('Split. The records are separate again.')).toBeTruthy();
  });
});

describe('Alerts from the live server', () => {
  it('loads the list quietly, notifies on a pushed alert, removes a resolved one', async () => {
    saveSettings({ serverUrl: 'http://10.0.0.5:8000' });
    const existing = {
      id: 'AL-9',
      account_name: 'Old Alert Co',
      reason: 'r',
      probability: 0.6,
      severity: 'medium',
      created_at: '2026-12-28T10:00:00Z',
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => ({
      ok: true,
      json: async () => (options?.method === 'POST' ? { ok: true } : [existing]),
    }));
    let handlers;
    const createStream = (h) => {
      handlers = h;
      return { close() {} };
    };
    const notify = vi.fn();
    show({ notify, createStream });
    await waitFor(() => expect(screen.getByText('Old Alert Co')).toBeTruthy());
    act(() => handlers.onStatus('live'));
    expect(screen.getByText('Live')).toBeTruthy();
    act(() =>
      handlers.onAlert({
        id: 'AL-10',
        account_name: 'New Merge Pvt Ltd',
        reason: 'r2',
        probability: 0.5,
        severity: 'high',
        created_at: '2026-12-28T12:00:00Z',
      }),
    );
    expect(notify).toHaveBeenCalledTimes(1);
    act(() => handlers.onResolved('AL-9'));
    expect(screen.queryByText('Old Alert Co')).toBeNull();
    const card = screen.getAllByText('New Merge Pvt Ltd').at(-1).closest('article');
    fireEvent.click(card.querySelectorAll('button')[1]);
    await waitFor(() =>
      expect(globalThis.fetch).toHaveBeenCalledWith(
        'http://10.0.0.5:8000/api/v1/alerts/AL-10/resolve',
        expect.objectContaining({ body: '{"action":"keep"}' }),
      ),
    );
  });
});
