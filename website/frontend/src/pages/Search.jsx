import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, usingMocks } from '../api.js';
import { useRequest } from '../useRequest.js';
import { cleanPin, isPin } from '../format.js';
import { getRecents } from '../recents.js';
import { useDataset } from '../lib/dataset.js';
import StateBadge from '../components/StateBadge.jsx';
import Converge from '../components/Converge.jsx';
import { Empty, ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const MATCHED = { name: 'name', gstin: 'GSTIN', phone: 'phone', email_domain: 'email domain', pin: 'PIN code' };

// Two names that really exist in the loaded dataset, to offer when a search finds nothing.
function Suggestions() {
  const recents = getRecents();
  const leads = useRequest((o) => api.leads(o), recents.length >= 2 ? null : 'suggest');
  const names = [...recents.map((r) => r.name), ...(leads.data || []).map((l) => l.name)];
  const two = [...new Set(names)].slice(0, 2);
  if (!two.length) return null;
  return (
    <p className="chips">
      Try{' '}
      {two.map((name) => (
        <Link key={name} className="chip" to={`/search?q=${encodeURIComponent(name)}`}>
          {name}
        </Link>
      ))}
    </p>
  );
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const q = (params.get('q') || '').trim();
  const [text, setText] = useState(q);

  useEffect(() => {
    setText((t) => (t.trim() === q ? t : q));
  }, [q]);

  // Search while typing, but wait on short digit strings: they may be a PIN or a half-typed phone.
  useEffect(() => {
    const value = text.trim();
    if (value === q || (value && (value.length < 3 || /^[\d\s]{1,7}$/.test(value)))) return undefined;
    const timer = setTimeout(() => setParams(value ? { q: value } : {}, { replace: true }), 250);
    return () => clearTimeout(timer);
  }, [text, q, setParams]);

  const { data, source, reason, error, loading, reload } = useRequest((o) => api.search(q, o), q || null, { keepPrevious: true });

  function submit(event) {
    event.preventDefault();
    const value = text.trim();
    if (isPin(value)) navigate(`/territory?pin=${cleanPin(value)}`);
    else if (value === q) reload();
    else setParams(value ? { q: value } : {});
  }

  const recents = getRecents();
  const real = useDataset().used === 'real';
  return (
    <div className={`search-page ${q ? 'has-query' : ''}`}>
      <div className={q ? 'search-top' : 'hero'}>
        <h1>{q ? 'Search' : 'Who are you calling on?'}</h1>
        {!q && <p className="hero-sub">Every fact about your customer, with its proof.</p>}
        <form className="searchbox" role="search" onSubmit={submit}>
          <label htmlFor="q" className="sr-only">
            Company name, GSTIN, phone, email domain or PIN code
          </label>
          <input
            id="q"
            type="search"
            value={text}
            maxLength={120}
            autoFocus
            autoComplete="off"
            enterKeyHint="search"
            placeholder="Name, GSTIN or PIN"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="btn btn-hot">
            Search
          </button>
        </form>
        {!q && usingMocks() && (
          <p className="chips start">
            Try
            <Link className="chip" to="/search?q=Acme%20Robotics">
              Acme Robotics
            </Link>
            <Link className="chip" to="/territory?pin=560058">
              560058
            </Link>
            <Link className="chip" to="/search?q=29AAACA">
              29AAACA
            </Link>
          </p>
        )}
      </div>

      {!q && (
        <>
          <Converge />
          {recents.length > 0 && (
            <>
              <h2 className="section-title">Recently opened</h2>
              <ul className="list">
                {recents.map((r) => (
                  <li key={r.id}>
                    <Link className="row" to={`/account/${encodeURIComponent(r.id)}`}>
                      <strong>{r.name}</strong>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {q && (
        <section aria-live="polite" aria-busy={loading}>
          <SourceNotice source={source} reason={reason} onRetry={reload} />
          {loading && !data?.results.length && <Loading label="Searching" />}
          {error && <ErrorState error={error} onRetry={reload} what="results" />}
          {data && data.results.length === 0 && !loading && (
            <Empty title="No account matches">
              <p>Nothing matches “{data.query || q}”. Try fewer letters, or the first characters of a GSTIN such as 29AAACA.</p>
              <Suggestions />
              <p className="muted small">
                {real
                  ? 'Real data covers drone, electronics, motor and battery companies in Bengaluru, and GeM buyers.'
                  : 'This is synthetic test data.'}
              </p>
            </Empty>
          )}
          {data && data.results.length > 0 && !error && (
            <div className={loading ? 'is-stale' : ''}>
              <p className="muted small">
                {data.results.length} {data.results.length === 1 ? 'account' : 'accounts'}
                {data.took_ms !== null && source === 'live' ? ` in ${data.took_ms} ms` : ''}
              </p>
              <ul className="list">
                {data.results.map((r) => (
                  <li key={r.account_id}>
                    <Link className="row" to={`/account/${encodeURIComponent(r.account_id)}`}>
                      <span className="row-main">
                        <strong>{r.name}</strong>
                        <span className="muted small">
                          {[
                            r.district,
                            r.records !== null && `${r.records} records`,
                            MATCHED[r.matched_on] && `matched on ${MATCHED[r.matched_on]}`,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </span>
                      <StateBadge state={r.identity_state} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
