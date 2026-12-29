import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Ask from '../src/explain/Ask.jsx';
import { setUseMocks } from '../src/api.js';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setUseMocks(null);
});

describe('Ask retrieval page', () => {
  it('shows demo data in keyword, vector and fused result columns', async () => {
    setUseMocks(true);
    render(
      <MemoryRouter>
        <Ask />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Who bought flight controllers in Pune?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText('Demo data')).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: 'Keyword hits' })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Vector hits' })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Fused top 8' })).toHaveLength(1);
    expect(screen.getAllByText(/Mula Robotics Components bought Flight controllers/).length).toBeGreaterThan(0);
  });

  it('opens the score formula with the top result numbers', async () => {
    setUseMocks(true);
    render(
      <MemoryRouter>
        <Ask />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'flight controllers' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await screen.findByText('Demo data');
    fireEvent.click(screen.getByRole('button', { name: 'Show the formula' }));
    await waitFor(() => expect(screen.getByText('0.3 × 1.000 + 0.7 × 1.000 = 1.000')).toBeTruthy());
  });

  it('uses the saved demo response when the live backend is unavailable', async () => {
    setUseMocks(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('backend down'))),
    );
    render(
      <MemoryRouter>
        <Ask />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'flight controllers' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask', exact: true }));
    expect(await screen.findByText(/Saved demo data/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Fused top 8' })).toBeTruthy();
  });

  it.each([400, 404, 500])('uses the saved demo response when the Ask API returns %i', async (status) => {
    setUseMocks(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status }))),
    );
    render(
      <MemoryRouter>
        <Ask />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'flight controllers' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask', exact: true }));
    expect(await screen.findByText(/Saved demo data/)).toBeTruthy();
    expect(screen.getAllByText(/Mula Robotics Components bought Flight controllers/).length).toBeGreaterThan(0);
  });

  it('shows clickable evidence citations and struck-through rejected text', async () => {
    setUseMocks(false);
    const fact = {
      fact_id: 'F-abcdef01',
      text: 'Mula Robotics Components bought Flight controllers, confidence 0.88.',
      confidence: 0.88,
      state: 'Confirmed',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              question: 'Who bought flight controllers?',
              mode: 'keyword_only',
              vector_model: 'nomic-embed-text',
              llm: 'qwen2.5:3b',
              llm_status: 'offline',
              fallback_used: 'keyword_only',
              keyword_hits: [fact],
              vector_hits: [],
              fused_top8: [fact],
              answer_sentences: [
                {
                  text: 'Mula Robotics Components bought Flight controllers [F-abcdef01].',
                  fact_ids: ['F-abcdef01'],
                  kept: true,
                  reason: 'grounded',
                  cosine: 0.9,
                },
                {
                  text: 'It cost 5000 rupees [F-abcdef01].',
                  fact_ids: ['F-abcdef01'],
                  kept: false,
                  reason: 'number is not in cited facts: 5000',
                  cosine: null,
                },
              ],
              final_answer: 'Mula Robotics Components bought Flight controllers [F-abcdef01].',
              groundedness: 0.5,
              faithfulness: 0.9,
              assurance: 0.44,
              seconds: 1.25,
            }),
          ),
        ),
      ),
    );
    render(
      <MemoryRouter>
        <Ask />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Who bought flight controllers?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask', exact: true }));
    const citation = await screen.findByRole('button', { name: '[F-abcdef01]' });
    expect(citation.title).toContain('confidence 0.88');
    fireEvent.click(citation);
    expect(document.querySelector('.ask-citation-detail').textContent).toContain(fact.text);
    expect(screen.getByText('LLM offline')).toBeTruthy();
    expect(screen.getByText('Keyword-only answer fallback')).toBeTruthy();
    expect(screen.getByText(/number is not in cited facts: 5000/)).toBeTruthy();
    expect(document.querySelector('.ask-removed s').textContent).toContain('It cost 5000 rupees');
  });

  it('keeps fallback fact citations clickable when grounding rejects every sentence', async () => {
    setUseMocks(false);
    const fact = {
      fact_id: 'F-abcdef01',
      text: 'Mula Robotics Components bought Flight controllers, confidence 0.88.',
      confidence: 0.88,
      state: 'Confirmed',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              question: 'What did Mula Robotics buy?',
              mode: 'keyword_only',
              vector_model: 'nomic-embed-text',
              llm: 'qwen2.5:3b',
              llm_status: 'offline',
              keyword_hits: [fact],
              vector_hits: [],
              fused_top8: [fact],
              direct_facts: [fact],
              answer_sentences: [],
              final_answer:
                "I can't answer this from the records.\n[F-abcdef01] Mula Robotics Components bought Flight controllers, confidence 0.88.",
              groundedness: 0,
              faithfulness: 0,
              assurance: 0,
              seconds: 1.25,
            }),
          ),
        ),
      ),
    );
    render(
      <MemoryRouter>
        <Ask />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'What did Mula Robotics buy?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask', exact: true }));
    expect(await screen.findByText("I can't answer this from the records.")).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Direct from records' })).toBeTruthy();
    expect(document.querySelector('.ask-direct-records').textContent).toContain(fact.text);
    const citation = await screen.findByRole('button', { name: '[F-abcdef01]' });
    fireEvent.click(citation);
    expect(document.querySelector('.ask-citation-detail').textContent).toContain(fact.text);
  });
});
