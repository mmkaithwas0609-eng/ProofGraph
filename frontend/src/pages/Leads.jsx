import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { Empty, ErrorState, Loading, SourceNotice } from '../components/States.jsx';

export default function Leads() {
  const { data, source, reason, error, loading, reload } = useRequest((o) => api.leads(o), 'leads');
  return (
    <div>
      <h1>Leads</h1>
      <p className="muted">Companies seen in public records that have never ordered. Higher scores look more like your paying customers.</p>
      <SourceNotice source={source} reason={reason} onRetry={reload} />
      {loading && <Loading label="Finding leads" />}
      {error && <ErrorState error={error} onRetry={reload} what="leads" />}
      {data && data.length === 0 && (
        <Empty title="No leads yet">
          <p>No public record matches your customers’ industries.</p>
        </Empty>
      )}
      {data && data.length > 0 && (
        <ol className="list ranked">
          {data.map((l) => (
            <li key={l.account_id}>
              <Link className="row" to={`/account/${encodeURIComponent(l.account_id)}`}>
                <span className="row-main">
                  <strong>{l.name}</strong>
                  <span className="muted small">{l.district}</span>
                  {l.evidence.map((e) => (
                    <span key={e} className="small">
                      {e}
                    </span>
                  ))}
                </span>
                <span className="score">
                  {l.score ?? '—'}
                  <small>score</small>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
