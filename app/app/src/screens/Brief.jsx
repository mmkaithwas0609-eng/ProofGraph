import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import Badge from '../components/Badge.jsx';
import MergeTrace from '../components/MergeTrace.jsx';
import WhySheet from '../components/WhySheet.jsx';
import { getSavedBrief, saveBrief, readSavedBriefs } from '../offlineBriefs.js';
function money(n) {
  return n == null
    ? 'Not available'
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
}
export default function Brief() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [offline, setOffline] = useState(false);
  const [selected, setSelected] = useState(null);
  const [savedCount, setSavedCount] = useState(readSavedBriefs().length);
  useEffect(() => {
    let live = true;
    setBusy(true);
    setError('');
    setData(null);
    api
      .account(id)
      .then((d) => {
        if (live) {
          setData(d);
          setOffline(false);
          setSavedCount(saveBrief(d).length);
        }
      })
      .catch((e) => {
        if (live) {
          const saved = getSavedBrief(id);
          if (saved) {
            setData(saved);
            setOffline(true);
          } else setError(e.message);
        }
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [id]);
  if (busy) return <p className="empty">Loading customer brief…</p>;
  if (error || !data)
    return (
      <div className="empty">
        <p>{error || 'Customer not found.'}</p>
        <Link to="/search">Back to search</Link>
      </div>
    );
  return (
    <article>
      {offline && (
        <p className="offline-note" role="status">
          Offline · saved at {new Date(data._saved_at).toLocaleString()}
        </p>
      )}
      <header className="brief-hero">
        <h1>{data.legal_name}</h1>
        <span className="brief-stage">{data.stage}</span>
        <div className="identity-line">
          <button
            className="badge-button"
            onClick={() =>
              setSelected({
                fact: 'Identity confidence',
                value: `${data.identity?.state || 'Unknown'} identity`,
                state: data.identity?.state,
                confidence: data.identity?.confidence,
                // every record joined into this customer, once each
                sources: (data.claims || [])
                  .flatMap((c) => c.sources || [])
                  .filter((src, i, all) => all.findIndex((o) => o.record_id === src.record_id) === i),
                identity: true,
                // two records of this account, for the clue list
                pair: [...new Set((data.claims || []).flatMap((c) => (c.sources || []).map((s) => s.record_id)))].slice(0, 2),
              })
            }
            aria-label="Why this identity score?"
          >
            <Badge state={data.identity?.state} confidence={data.identity?.confidence} large />
          </button>
          <span className="identity-hint">Tap the stamp to see the proof</span>
        </div>
      </header>
      <dl className="figures">
        <div>
          <dt>Lifetime value</dt>
          <dd>{money(data.lifetime_value_inr)}</dd>
        </div>
        <div>
          <dt>Last order</dt>
          <dd>
            {data.last_order_days == null
              ? 'No orders'
              : `${Math.round(data.last_order_days)} day${Math.round(data.last_order_days) === 1 ? '' : 's'} ago`}
          </dd>
        </div>
      </dl>
      {data.pitch && (
        <section className="pitch-card">
          <p className="pitch-label">Suggested conversation</p>
          <h2>{data.pitch.build || 'Customer opportunity'}</h2>
          <p>{data.pitch.reason || 'Review the customer facts before your visit.'}</p>
          {data.pitch.items?.length > 0 && <p className="muted">Products: {data.pitch.items.join(', ')}</p>}
        </section>
      )}
      {!offline && <MergeTrace accountId={data.account_id} />}
      <div className="section-heading">
        <h2>Customer facts</h2>
        <span>{data.claims?.length || 0} facts</span>
      </div>
      <div className="ledger facts">
        {(data.claims || []).map((c, i) => (
          <div className="fact-card" key={`${c.fact}-${i}`}>
            <div className="fact-head">
              <strong>{c.fact}</strong>
              <button className="badge-button" onClick={() => setSelected(c)} aria-label={`Why this score for ${c.fact}`}>
                <Badge state={c.state} confidence={c.confidence} compact />
              </button>
            </div>
            <p className="id">{c.value || 'Not available'}</p>
            <span className="meta">
              {c.origins || 0} source{c.origins === 1 ? '' : 's'},{' '}
              {c.last_seen_days == null ? 'date unknown' : `seen ${Math.round(c.last_seen_days)} days ago`}
            </span>
          </div>
        ))}
      </div>
      {!data.claims?.length && <p className="empty">No verified facts are available for this customer.</p>}
      <p className="footnote">{savedCount} of 20 recent briefs are saved on this phone for offline use.</p>
      {selected && <WhySheet claim={selected} identity={Boolean(selected.identity)} onClose={() => setSelected(null)} />}
    </article>
  );
}
