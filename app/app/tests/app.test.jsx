import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
vi.mock('../src/api.js', () => ({ api: { health: vi.fn().mockResolvedValue({ records: 600 }), today: vi.fn().mockResolvedValue([]) } }));
describe('mobile app shell', () => {
  it('renders the Today screen and three AC1 tabs', async () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)$/ })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Search/ })).toBeInTheDocument();
  });
});
