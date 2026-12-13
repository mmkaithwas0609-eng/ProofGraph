import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSupabaseClient } from '../src/supabase.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Supabase browser client', () => {
  it('requires public config and returns a singleton client when configured', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    expect(() => getSupabaseClient()).toThrow(
      'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to use Supabase.',
    );
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test_key');

    const client = getSupabaseClient();
    expect(getSupabaseClient()).toBe(client);
  });
});
