import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { BUILDS } from '../config.js';
import { ago, cleanPin, inr, isPin } from '../format.js';
import { Empty, ErrorState, Loading, SourceNotice } from '../components/States.jsx';

export default function Territory() {
  const [params, setParams] = useSearchParams();
  const pin = params.get('pin') || '';
  const district = params.get('district') || '';
  const build = params.get('build') || '';
  const [place, setPlace] = useState(pin || district);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    setPlace(pin || district);
    setProblem('');
  }, [pin, district]);

  const key = pin || district ? JSON.stringify([pin, district, build]) : null;
  const { data, source, reason, error, loading, reload } = useRequest((o) => api.territory({ pin, district, build }, o), key);

  function go(value, nextBuild) {
    const next = isPin(value) ? { pin: cleanPin(value) } : { district: value };
    if (nextBuild) next.build = nextBuild;
    setParams(next);
  }

  function submit(event) {
    event.preventDefault();
    const value = place.trim();
    if (!value) setProblem('Enter a PIN code or a district.');
    else if (/^[\d\s]+$/.test(value) && !isPin(value)) setProblem('A PIN code has 6 digits and does not start with 0.');
    else {
      setProblem('');
      go(value, build);
    }
  }

  const where = [pin && `PIN ${pin}`, data?.filter.district || district].filter(Boolean).join(', ');
  const top = data ? Math.max(0, ...data.accounts.map((a) => a.score || 0)) : 0;

  return (
    <div>
      <h1>Territory</h1>
      <form className="filters" onSubmit={submit}>
        <label>
          PIN code or district
          <input value={place} maxLength={60} placeholder="560058 or Pune" onChange={(e) => setPlace(e.target.value)} />
        </label>
        <label>
          Build
          <select
            value={build}
            onChange={(e) => (pin || district ? go(pin || district, e.target.value) : setParams({ build: e.target.value }))}
          >
            <option value="">All builds</option>
            {BUILDS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn">
          Show accounts
        </button>
      </form>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}

      {!key && (
        <Empty title="Pick an area">
          <p>Accounts are ranked by what they have spent and how recently.</p>
        </Empty>
      )}
      <section aria-live="polite" aria-busy={loading}>
        <SourceNotice source={source} reason={reason} onRetry={reload} />
        {key && loading && !data && <Loading label="Ranking accounts" />}
        {error && <ErrorState error={error} onRetry={reload} what="this area" />}
        {data && data.accounts.length === 0 && (
          <Empty title="No account matches">
            <p>
              Nothing found for {where || 'this area'}
              {build ? ` with a ${build.toLowerCase()}` : ''}. Try the district name or another PIN.
            </p>
            {build && (
              <button type="button" className="btn" onClick={() => go(pin || district, '')}>
                Show all builds
              </button>
            )}
          </Empty>
        )}
        {data && data.accounts.length > 0 && (
          <>
            <p className="muted">
              {data.accounts.length} {data.accounts.length === 1 ? 'account' : 'accounts'} in {where}. Call the top one first.
            </p>
            <dl className="summary">
              <div>
                <dt>Bought in this list</dt>
                <dd>{inr(data.accounts.reduce((sum, a) => sum + (a.lifetime_value_inr || 0), 0))}</dd>
              </div>
              <div>
                <dt>Ordered in last 40 days</dt>
                <dd>{data.accounts.filter((a) => a.last_order_days !== null && a.last_order_days <= 40).length}</dd>
              </div>
              <div>
                <dt>With a part to pitch</dt>
                <dd>{data.accounts.filter((a) => a.top_gap).length}</dd>
              </div>
            </dl>
            <ol className="list ranked">
              {data.accounts.map((a) => (
                <li key={a.account_id}>
                  <Link className="row" to={`/account/${encodeURIComponent(a.account_id)}`}>
                    <span className="row-main">
                      <strong>{a.name}</strong>
                      <span className="muted small">
                        {inr(a.lifetime_value_inr)} bought,{' '}
                        {a.last_order_days === null ? 'no orders yet' : `last order ${ago(a.last_order_days)}`}
                      </span>
                      {a.top_gap && <span className="gap">Missing: {a.top_gap}</span>}
                      <span className="scorebar" aria-hidden="true">
                        <i style={{ width: `${top ? ((a.score || 0) / top) * 100 : 0}%` }} />
                      </span>
                    </span>
                    {a.stage && <span className="stage">{a.stage}</span>}
                  </Link>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}
