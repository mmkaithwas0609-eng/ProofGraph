import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { useCountUp } from '../motion.js';
import { combine, strength } from '../lib/scoring.js';
import { typeName } from '../format.js';
import PageIntro from '../components/PageIntro.jsx';
import Formula from '../components/Formula.jsx';
import AccountPicker from '../components/AccountPicker.jsx';
import StateBadge from '../components/StateBadge.jsx';
import SourceTag, { colorOf } from '../components/SourceTag.jsx';
import Dial from '../fx/Dial.jsx';
import { ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const W = 640;
const H = 280;
const P = { l: 44, r: 16, t: 14, b: 34 };
const SPAN = 730;
const x = (age) => P.l + (Math.min(SPAN, age) / SPAN) * (W - P.l - P.r);
const y = (v) => P.t + (1 - v) * (H - P.t - P.b);
const path = (r, h) =>
  Array.from({ length: 74 }, (_, i) => i * 10)
    .map((age, i) => `${i ? 'L' : 'M'}${x(age).toFixed(1)} ${y(strength(r, age, h)).toFixed(1)}`)
    .join('');

function DecayChart({ sources, counted }) {
  const kinds = [...new Map(sources.map((s) => [s.type, s])).values()];
  return (
    <svg className="decay" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="How much each source is worth as it gets older">
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v} className="grid">
          <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} />
          <text x={P.l - 8} y={y(v) + 4} textAnchor="end">
            {v * 100}%
          </text>
        </g>
      ))}
      {[0, 180, 365, 545, 730].map((d) => (
        <text key={d} className="tick-x" x={x(d)} y={H - 10} textAnchor={d === 730 ? 'end' : 'middle'}>
          {d === 0 ? 'today' : `${d} days`}
        </text>
      ))}
      {kinds.map((s) => (
        <path key={s.type} d={path(s.reliability, s.half_life)} style={{ stroke: colorOf(s.type) }} pathLength="1" />
      ))}
      {sources.map((s) => (
        <circle
          key={s.record_id}
          className={counted.has(s.record_id) ? '' : 'is-copy'}
          cx={x(s.age_days)}
          cy={y(strength(s.reliability, s.age_days, s.half_life))}
          r="6"
          style={{ fill: colorOf(s.type) }}
        >
          <title>{`${typeName(s.type)} ${s.record_id}`}</title>
        </circle>
      ))}
    </svg>
  );
}

function Gauge({ value, state }) {
  const shown = useCountUp(value, 500);
  return (
    <div className={`gauge is-${state.toLowerCase()}`}>
      <Dial value={Math.min(1, Math.max(0, value))} marks={[0.5, 0.85]}>
        <p className="gauge-num">{value > 0.995 ? '>0.99' : shown.toFixed(2)}</p>
        <StateBadge state={state} />
      </Dial>
      <span
        className="sr-only"
        role="meter"
        aria-label="Confidence"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
      />
    </div>
  );
}

export default function ConfidenceLab() {
  const [params, setParams] = useSearchParams();
  const example = useRequest((o) => api.pipeline('', o), params.get('account') ? null : 'example');
  const account = params.get('account') || example.data?.example.account_id || '';
  const [index, setIndex] = useState(undefined);
  const { data, source, reason, error, reload } = useRequest(
    (o) => api.fact(account, { index }, o),
    account ? `${account}|${index ?? ''}` : null,
    { keepPrevious: true },
  );
  const [ages, setAges] = useState({});
  const [ahead, setAhead] = useState(0);
  useEffect(() => {
    setAges({});
    setAhead(0);
  }, [data]);

  const sources = useMemo(
    () => (data?.sources || []).map((s) => ({ ...s, age_days: (ages[s.record_id] ?? s.age_days) + ahead })),
    [data, ages, ahead],
  );
  const result = combine(sources, data?.signal_only);
  const moved = ahead > 0 || Object.keys(ages).length > 0;
  const terms = sources.filter((s) => result.counted.has(s.record_id));

  return (
    <div className="lab">
      <PageIntro title="Confidence Lab">
        A fact is only as good as its sources, and every source fades with age. Drag the ages and watch the confidence follow.
      </PageIntro>
      <div className="lab-controls">
        <AccountPicker
          value={data?.account_name}
          onPick={(id) => {
            setIndex(undefined);
            setParams({ account: id }, { replace: true });
          }}
        />
        <label className="field">
          <span>Fact</span>
          <select value={data?.index ?? ''} onChange={(e) => setIndex(Number(e.target.value))}>
            {(data?.facts || []).map((f) => (
              <option key={f.index} value={f.index}>
                {f.fact}: {f.value} ({f.sources} {f.sources === 1 ? 'source' : 'sources'})
              </option>
            ))}
          </select>
        </label>
      </div>
      <SourceNotice source={source} reason={reason} onRetry={reload} />
      {(error || example.error) && <ErrorState error={error || example.error} onRetry={error ? reload : example.reload} what="this fact" />}
      {!data && !error && !example.error && <Loading label="Loading the fact" rows={4} />}

      {data && (
        <>
          <div className="conf-grid">
            <section className="panel">
              <p className="muted small">
                <Link to={`/account/${data.account_id}`}>{data.account_name}</Link>
              </p>
              <h2>
                {data.fact}: {data.value}
              </h2>
              <Gauge value={result.confidence} state={result.state} />
              {data.signal_only && (
                <p className="muted small">Tenders, job posts and anonymous sessions can support a fact only up to Probable.</p>
              )}
              <label className="slider">
                <span>
                  Look ahead <b>{ahead === 0 ? 'today' : `${ahead} days`}</b>
                </span>
                <input type="range" min="0" max="730" step="5" value={ahead} onChange={(e) => setAhead(Number(e.target.value))} />
              </label>
              {moved && (
                <button
                  type="button"
                  className="btn btn-plain btn-small"
                  onClick={() => {
                    setAges({});
                    setAhead(0);
                  }}
                >
                  Back to the real ages
                </button>
              )}
            </section>
            <section className="panel">
              <h2>How each source fades</h2>
              <DecayChart sources={sources} counted={result.counted} />
            </section>
          </div>

          <h2 className="section-title">
            {sources.length} {sources.length === 1 ? 'source' : 'sources'} behind this fact
          </h2>
          <ul className="fact-sources">
            {sources.map((s) => {
              const value = strength(s.reliability, s.age_days, s.half_life);
              const counts = result.counted.has(s.record_id);
              const own = s.age_days - ahead;
              return (
                <li key={s.record_id} style={{ '--c': colorOf(s.type) }} className={counts ? '' : 'is-copy'}>
                  <div className="fs-head">
                    <SourceTag type={s.type} />
                    <code>{s.record_id}</code>
                    {s.age_days > s.stale_after && <span className="tag stale-tag">Past its {s.stale_after}-day limit</span>}
                    {!counts && <span className="tag">Copy of the same source, counted once</span>}
                  </div>
                  <label className="slider">
                    <span>
                      Age <b>{Math.round(s.age_days)} days</b>
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="730"
                      value={own}
                      aria-label={`Age of ${s.record_id} in days`}
                      onChange={(e) => setAges({ ...ages, [s.record_id]: Number(e.target.value) })}
                    />
                  </label>
                  <p className="fs-math">
                    {s.reliability.toFixed(2)} × 0.5
                    <sup>
                      {Math.round(s.age_days)}/{s.half_life}
                    </sup>{' '}
                    = <b>{value.toFixed(2)}</b>
                  </p>
                  <span className="fs-bar" aria-hidden="true">
                    <i style={{ width: `${value * 100}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>

          <Formula
            general={
              <>
                c = 1 − Π (1 − r<sub>i</sub> × 0.5<sup>age / half-life</sup>)
              </>
            }
            filled={
              <>
                c = 1 − {terms.map((s) => `(1 − ${strength(s.reliability, s.age_days, s.half_life).toFixed(2)})`).join(' × ')} ={' '}
                {result.confidence.toFixed(3)}
              </>
            }
          >
            <p>
              r is how often that kind of source is right. The half-life is how long it takes to lose half its worth. Independent sources
              combine like independent chances of being right, so two good sources beat one.
            </p>
          </Formula>
        </>
      )}
    </div>
  );
}
