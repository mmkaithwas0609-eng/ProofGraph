// Which rows were merged into this customer, in the order they joined, and the clue that joined each.
// The same component is used by the app and the website.
import { useEffect, useState } from 'react';
import { api } from '../api.js';

const pct = (p) => (p == null ? '' : `${Math.min(99.9, p * 100).toFixed(p >= 0.995 ? 1 : 0)}%`);

function Fields({ row }) {
  const parts = [
    row.gstin && ['GSTIN', row.gstin],
    row.phone && ['Phone', row.phone],
    row.email && ['Email', row.email],
    row.pin && ['PIN', row.pin],
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <dl className="trace-fields">
      {parts.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className="id">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function MergeTrace({ accountId }) {
  const [trace, setTrace] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setTrace(null);
    setError('');
    api
      .mergeTrace(accountId)
      .then((d) => live && setTrace(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [accountId]);

  if (error) return <p className="empty">The merge trace needs the server: {error}</p>;
  if (!trace) return <p className="empty">Loading the merged rows…</p>;
  return (
    <section className="merge-trace" aria-label="How this customer was merged">
      <div className="section-heading">
        <h2>Merged rows</h2>
        <span>{trace.merged_rows}</span>
      </div>
      <ol className="ledger trace">
        {trace.rows.map((r) => (
          <li key={r.record_id} className="trace-row">
            <span className="trace-step" aria-hidden="true">
              {r.step}
            </span>
            <div className="trace-main">
              <div className="trace-head">
                <strong>{r.source}</strong>
                <span className="id">{r.record_id}</span>
                {r.days_ago != null && <small>{r.days_ago} days ago</small>}
              </div>
              <p className="trace-name">{r.name || 'No name on this row'}</p>
              <Fields row={r} />
              <p className="trace-how">
                {r.joined_to ? (
                  <>
                    Joined to <span className="id">{r.joined_to}</span> by <b>{r.how}</b>
                    {r.probability != null && <span className="trace-p">{pct(r.probability)}</span>}
                  </>
                ) : (
                  <>Starting row: the most reliable source</>
                )}
              </p>
              {r.clues?.length > 1 && <p className="trace-more">Also: {r.clues.slice(1).join(', ')}</p>}
              {r.against?.length > 0 && <p className="trace-against">Against: {r.against.join(', ')}</p>}
            </div>
          </li>
        ))}
      </ol>
      {trace.activity_rows > 0 && (
        <details className="trace-activity">
          <summary>
            {trace.activity_rows} activity row{trace.activity_rows === 1 ? '' : 's'} linked by name or website session
          </summary>
          <ul>
            {trace.activity.slice(0, 30).map((a) => (
              <li key={a.record_id}>
                <span className="id">{a.record_id}</span> {a.source}
                {a.days_ago != null ? `, ${a.days_ago} days ago` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
