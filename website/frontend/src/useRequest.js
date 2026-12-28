import { useCallback, useEffect, useState } from 'react';

// Runs an api call and tracks it. `key` identifies what is on screen: when it changes
// the old data is dropped (unless keepPrevious), so one account never shows under
// another's address. A null key means "nothing to load".
export function useRequest(call, key, { keepPrevious = false } = {}) {
  const [state, setState] = useState({ key: null, result: null, error: null, loading: key !== null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (key === null) {
      setState({ key: null, result: null, error: null, loading: false });
      return undefined;
    }
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    call({ signal: controller.signal }).then(
      (result) => !controller.signal.aborted && setState({ key, result, error: null, loading: false }),
      (error) => !controller.signal.aborted && setState({ key, result: null, error, loading: false }),
    );
    return () => controller.abort();
    // `call` is rebuilt on every render; `key` is what decides when to reload.
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const current = state.key === key;
  const result = key !== null && (current || keepPrevious) ? state.result : null;
  return {
    data: result?.data ?? null,
    source: result?.source ?? null,
    reason: result?.reason ?? null,
    error: current ? state.error : null,
    loading: key !== null && (state.loading || !current),
    reload,
  };
}
