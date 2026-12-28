import { useId, useState } from 'react';
import ConfidenceBar from './ConfidenceBar.jsx';
import StateBadge from './StateBadge.jsx';
import { ago, pct, typeName } from '../format.js';

export default function ClaimRow({ claim }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const unknown = claim.state === 'Unknown' || !claim.value;
  // Personal data stays hidden until asked for, so it is not shown on a shared screen by accident.
  const hidden = claim.pii && !open;
  let value = claim.value;
  if (unknown) value = 'Unknown';
  else if (hidden) value = 'Hidden personal data';

  return (
    <li className={`claim ${open ? 'is-open' : ''}`}>
      <button type="button" className="claim-head" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
        <span className="claim-fact">
          {claim.fact}
          {claim.pii && <span className="tag">Personal</span>}
        </span>
        <span className={`claim-value ${unknown || hidden ? 'muted' : ''}`}>{value}</span>
        <span className="claim-proof">
          <StateBadge state={claim.state} />
          <ConfidenceBar value={claim.confidence} state={claim.state} label={`Confidence in ${claim.fact}`} />
          <span className="claim-meta">
            {claim.sources.length} {claim.sources.length === 1 ? 'source' : 'sources'}, seen {ago(claim.last_seen_days)}
          </span>
        </span>
        <span className="chevron" aria-hidden="true" />
      </button>
      <div id={panel} className="reveal" aria-hidden={!open}>
        <div className="reveal-inner">
          <div className="sources">
            {unknown && <p className="muted">There is too little evidence to state this, so we do not guess.</p>}
            {claim.state === 'Stale' && <p className="muted">Every source is past its age limit. Check before relying on it.</p>}
            {claim.sources.length === 0 ? (
              <p className="muted">No source records were returned for this fact.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>Type</th>
                    <th>Seen</th>
                    <th className="num">Reliability × freshness</th>
                  </tr>
                </thead>
                <tbody>
                  {claim.sources.map((s) => (
                    <tr key={s.record_id}>
                      <td data-label="Record">
                        <code>{s.record_id}</code>
                      </td>
                      <td data-label="Type">{typeName(s.type)}</td>
                      <td data-label="Seen">{ago(s.days_ago)}</td>
                      <td data-label="Reliability × freshness" className="num">
                        {pct(s.reliability, 0)} × {pct(s.freshness, 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {claim.origins !== null && claim.origins < claim.sources.length && (
              <p className="muted small">Copies of the same origin count once: {claim.origins} independent.</p>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
