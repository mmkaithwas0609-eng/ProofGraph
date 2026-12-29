import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ModelCompare from '../src/explain/ModelCompare.jsx';
import { setUseMocks } from '../src/api.js';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setUseMocks(null);
});

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('Model comparison', () => {
  it('shows saved machine results, highlights the demo pair, and polls run progress', async () => {
    setUseMocks(false);
    let started = false;
    const report = {
      machine_name: 'P15',
      generated_at: '2026-12-28T10:00:00Z',
      chosen_for_demo: { vector_model: 'nomic-embed-text', llm: 'qwen2.5:3b' },
      results: [
        {
          vector_model: 'nomic-embed-text',
          llm: 'qwen2.5:3b',
          status: 'complete',
          hit_at_8: 0.8,
          'hit@8': 0.8,
          groundedness: 0.96,
          faithfulness: 0.9,
          answer_accuracy: '25/30',
          median_seconds: 4.2,
          peak_gpu_memory_mib: 3200,
          chosen_for_demo: true,
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url, options = {}) => {
        if (options.method === 'POST') {
          started = true;
          return Promise.resolve(jsonResponse({ running: true, progress: 10, current_pair: 'nomic-embed-text / llama3.2:3b' }, 202));
        }
        return Promise.resolve(
          jsonResponse({
            machines: {
              P15: report,
              'demo-laptop': {
                ...report,
                machine_name: 'demo-laptop',
                chosen_for_demo: null,
                results: report.results.map((row) => ({ ...row, chosen_for_demo: false })),
              },
            },
            current_run: started
              ? { running: true, progress: 35, current_pair: 'nomic-embed-text / qwen2.5:3b' }
              : { running: false, progress: 100 },
          }),
        );
      }),
    );

    render(<ModelCompare />);
    expect(await screen.findByRole('heading', { name: 'P15' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'demo-laptop' })).toBeTruthy();
    expect(screen.getByText('Chosen for demo')).toBeTruthy();
    expect(screen.getAllByText('25/30')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Show the formula' }));
    expect(screen.getByText('A = G × mean confidence of facts cited by kept sentences')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Run on this laptop' }));
    await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('35'));
  });
});
