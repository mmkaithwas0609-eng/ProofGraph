import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDataset } from '../lib/dataset.js';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { inr, pct, typeName } from '../format.js';
import { useCountUp } from '../motion.js';
import PageIntro from '../components/PageIntro.jsx';
import Formula from '../components/Formula.jsx';
import { SOURCE_COLOR } from '../components/SourceTag.jsx';
import Bubbles from '../fx/Bubbles.jsx';
import { ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const BY = [
  ['district', 'City'],
  ['build', 'Build type'],
  ['stage', 'Customer stage'],
  ['source', 'Source'],
];
const METRICS = [
  ['lifetime_value_inr', 'Bought so far', inr],
  ['accounts', 'Accounts', String],
  ['pitches', 'With a part to pitch', String],
  ['review_pairs', 'Pairs to review', String],
  ['open_alerts', 'Open alerts', String],
];
const HUES = ['#ff4655', '#ff9142', '#ffd166', '#ff86be', '#ae7bff'];

function Total({ label, value, show }) {
  const n = useCountUp(value, 900);
  return (
    <div>
      <dt>{label}</dt>
      <dd>{show(Math.round(n))}</dd>
    </div>
  );
}

export default function Segments() {
  const [by, setBy] = useState('district');
  const [picked, setMetric] = useState(null);
  const real = useDataset().used === 'real';
  const metric = picked || (real ? 'accounts' : 'lifetime_value_inr'); // public records hold no order values
  const [open, setOpen] = useState(null);
  const [bubbles, setBubbles] = useState(true);
  const { data, source, reason, error, loading, reload } = useRequest((o) => api.segments(by, o), by, { keepPrevious: true });
  const [, metricLabel, show] = METRICS.find(([k]) => k === metric);
  const rows = data ? [...data.segments].sort((a, b) => b[metric] - a[metric] || b.accounts - a.accounts) : [];
  const top = Math.max(1, ...rows.map((r) => r[metric]));
  const name = (r) => (data.by === 'source' ? typeName(r.segment, 2) : r.segment);
  const color = (r, i) => (data.by === 'source' ? SOURCE_COLOR[r.segment] : HUES[i % HUES.length]);
  const bodies = useMemo(
    () =>
      rows.map((r, i) => ({
        key: r.segment,
        name: name(r),
        value: r[metric],
        shown: show(r[metric]),
        color: color(r, i),
        alerts: r.open_alerts,
      })),
    [data, metric],
  );
  const chosen = rows.find((r) => r.segment === open) || rows[0];

  return (
    <div className="lab">
      <PageIntro title="Segments">
        Where the money, the missing parts and the risk are. Use it to decide which city or customer group gets attention first.
      </PageIntro>
      <div className="lab-controls">
        <div className="segmented" role="group" aria-label="Group by">
          {BY.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={by === key}
              onClick={() => {
                setBy(key);
                setOpen(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="field">
          <span>Rank by</span>
          <select value={metric} onChange={(e) => setMetric(e.target.value)}>
            {METRICS.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <SourceNotice source={source} reason={reason} onRetry={reload} />
      {error && <ErrorState error={error} onRetry={reload} what="the segments" />}
      {!data && !error && <Loading label="Loading segments" rows={5} />}
      {data && (
        <>
          <dl className="summary wide">
            <Total label="Accounts" value={data.totals.accounts} show={String} />
            <Total label="Bought so far" value={data.totals.lifetime_value_inr} show={inr} />
            <Total label="Pairs to review" value={data.totals.review_pairs} show={String} />
            <Total label="Open alerts" value={data.totals.open_alerts} show={String} />
          </dl>
          <div className={`seg-grid ${loading ? 'is-stale' : ''}`}>
            <section className="panel" aria-label={`${metricLabel} by segment`}>
              <div className="panel-head">
                <h2>{metricLabel}</h2>
                <div className="segmented" role="group" aria-label="How to draw it">
                  <button type="button" aria-pressed={bubbles} onClick={() => setBubbles(true)}>
                    Bubbles
                  </button>
                  <button type="button" aria-pressed={!bubbles} onClick={() => setBubbles(false)}>
                    Bars
                  </button>
                </div>
              </div>
              {bubbles && (
                <Bubbles
                  key={data.by}
                  rows={bodies}
                  chosen={chosen?.segment}
                  onPick={setOpen}
                  label={`${metricLabel} by segment. Switch to Bars for a list you can use from the keyboard.`}
                />
              )}
              <ul className="seg-bars" key={`${data.by}|bars`} hidden={bubbles}>
                {rows.map((r, i) => (
                  <li key={r.segment}>
                    <button
                      type="button"
                      aria-pressed={chosen?.segment === r.segment}
                      style={{ '--c': color(r, i), '--i': Math.min(i, 12) }}
                      onClick={() => setOpen(r.segment)}
                    >
                      <span className="seg-name">
                        {name(r)}
                        {r.open_alerts > 0 && (
                          <b className="seg-alert">
                            {r.open_alerts} alert{r.open_alerts > 1 ? 's' : ''}
                          </b>
                        )}
                      </span>
                      <span className="seg-track">
                        <i style={{ width: `${Math.max(r[metric] > 0 ? 1.5 : 0, (r[metric] / top) * 100)}%` }} />
                      </span>
                      <span className="seg-value">{show(r[metric])}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {data.overlapping && (
                <p className="muted small">An account counts in every channel it has a record from, so channels overlap.</p>
              )}
            </section>
            {chosen && (
              <aside className="panel seg-detail" aria-live="polite">
                <h2>{name(chosen)}</h2>
                <dl className="kv">
                  <div>
                    <dt>Accounts</dt>
                    <dd>{chosen.accounts}</dd>
                  </div>
                  <div>
                    <dt>Records</dt>
                    <dd>{chosen.records}</dd>
                  </div>
                  <div>
                    <dt>Bought so far</dt>
                    <dd>{inr(chosen.lifetime_value_inr)}</dd>
                  </div>
                  <div>
                    <dt>With a part to pitch</dt>
                    <dd>
                      {chosen.pitches} of {chosen.accounts}
                    </dd>
                  </div>
                  <div>
                    <dt>Most often missing</dt>
                    <dd>{chosen.top_part || 'Nothing yet'}</dd>
                  </div>
                  <div>
                    <dt>Pairs to review</dt>
                    <dd>{chosen.review_pairs}</dd>
                  </div>
                  <div>
                    <dt>Alert rate</dt>
                    <dd>{pct(chosen.alert_rate)}</dd>
                  </div>
                  <div>
                    <dt>Biggest account</dt>
                    <dd>
                      <Link to={`/account/${chosen.top_account.account_id}`}>{chosen.top_account.name}</Link>
                    </dd>
                  </div>
                </dl>
                {data.by === 'district' && chosen.segment !== 'Unknown district' && (
                  <Link className="btn btn-small" to={`/territory?district=${encodeURIComponent(chosen.segment)}`}>
                    Open the call list
                  </Link>
                )}
              </aside>
            )}
          </div>
          {chosen && (
            <Formula
              general="alert rate = accounts with an open alert ÷ accounts in the segment"
              filled={`${chosen.open_alerts} ÷ ${chosen.accounts} = ${pct(chosen.alert_rate)} for ${name(chosen)}`}
            >
              <p>Order values exist only in the synthetic data: a unit price times a quantity fixed by the record.</p>
            </Formula>
          )}
        </>
      )}
    </div>
  );
}
