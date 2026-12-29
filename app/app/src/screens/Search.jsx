import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Upload from './Upload.jsx';
import { api } from '../api.js';
import Badge from '../components/Badge.jsx';
import Icon from '../components/Icon.jsx';
// How much each of the three signals agreed with the search (0 to 100%).
const SIGNALS = [
  ['keyword', 'Keyword'],
  ['semantic', 'Meaning'],
  ['vector', 'Spelling'],
];
function Signals({ signals }) {
  return (
    <span className="signals" aria-label="How each signal matched">
      {SIGNALS.map(([key, label]) => (
        <span key={key} className="signal">
          <span className="signal-track">
            <span style={{ width: `${Math.round((signals[key] || 0) * 100)}%` }} />
          </span>
          <small>{label}</small>
        </span>
      ))}
    </span>
  );
}

export default function Search() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const [took, setTook] = useState(null);
  const location = useLocation();
  // Links to /search#upload open this page at the upload box.
  useEffect(() => {
    if (location.hash === '#upload') document.getElementById('upload')?.scrollIntoView?.({ block: 'start' });
  }, [location.hash]);
  async function submit(e) {
    e.preventDefault();
    const value = q.trim();
    if (!value) return;
    setBusy(true);
    setError('');
    setSearched(true);
    try {
      const data = await api.search(value);
      setResults(data.results || []);
      setTook(data.took_ms ?? null);
    } catch (err) {
      setError(err.message);
      setResults([]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h1>Find or upload</h1>
      <p className="lede">Type a company name, GSTIN, phone number or PIN code. Spelling mistakes are fine.</p>
      <form className="search-form" onSubmit={submit} role="search">
        <Icon name="search" className="search-icon" />
        <input
          aria-label="Search customers"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Name, GSTIN, phone or PIN"
          enterKeyHint="search"
        />
        <button disabled={busy || !q.trim()}>{busy ? 'Searching…' : 'Search'}</button>
      </form>
      {error && <p className="notice">{error}</p>}
      {searched && !busy && !error && results.length === 0 && (
        <p className="empty">No customer matches “{q.trim()}”. Try part of the name, or the GSTIN.</p>
      )}
      {results.length > 0 && (
        <>
          <p className="count-line">
            {results.length} match{results.length === 1 ? '' : 'es'}
            {took != null && ` in ${took} ms`}, by keyword, meaning and spelling together
          </p>
          <div className="ledger results">
            {results.map((r) => (
              <Link className="ledger-row result-card" key={r.account_id} to={`/brief/${encodeURIComponent(r.account_id)}`}>
                <span className="ledger-main">
                  <strong>{r.name}</strong>
                  <span className="meta">
                    {[r.district, r.matched_on ? `matched by ${r.matched_on}` : '', r.records != null ? `${r.records} rows` : '']
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                  {r.signals && <Signals signals={r.signals} />}
                </span>
                <Badge state={r.identity_state} compact />
              </Link>
            ))}
          </div>
        </>
      )}
      <hr className="page-rule" />
      <Upload embedded />
    </section>
  );
}
