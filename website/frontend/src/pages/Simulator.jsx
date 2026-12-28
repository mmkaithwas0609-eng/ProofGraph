import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, usingMocks } from '../api.js';
import { load, save } from '../lib/store.js';
import { inr, pct, typeName } from '../format.js';
import { useCountUp } from '../motion.js';
import PageIntro from '../components/PageIntro.jsx';
import StateBadge from '../components/StateBadge.jsx';
import ConfidenceBar from '../components/ConfidenceBar.jsx';
import SourceTag, { colorOf, SOURCE_COLOR } from '../components/SourceTag.jsx';
import { ErrorState, Loading } from '../components/States.jsx';

const START = {
  seed: 7,
  companies: 24,
  noise: 0.35,
  shared_ips: 0.3,
  merge_threshold: 0.9,
  probable_threshold: 0.5,
  guard: true,
  pan_linking: true,
  normalise: true,
  pin_typo: true,
  days_ahead: 0,
  events: [],
  labels: [],
};
const SLIDERS = [
  ['companies', 'Customer companies', 12, 60, 1, String],
  ['noise', 'Mess level', 0, 0.8, 0.05, (v) => pct(v, 0)],
  ['shared_ips', 'Shared office IPs', 0, 1, 0.05, (v) => pct(v, 0)],
];
const RESOLVER = [
  ['merge_threshold', 'Merge at', 0.5, 0.99, 0.01, (v) => v.toFixed(2)],
  ['probable_threshold', 'Ask a person at', 0.1, 0.9, 0.05, (v) => v.toFixed(2)],
];
const SWITCHES = [
  ['guard', 'False-merge guard', 'Two points needed, different PANs blocked'],
  ['pan_linking', 'GSTIN to PAN linking', 'Joins branches in other states'],
  ['normalise', 'Indian name cleaning', 'Pvt Ltd, Shree and Sri, M/s'],
  ['pin_typo', 'PIN typo tolerance', 'One wrong digit, same district'],
];
const EVENTS = [
  ['order', 'New order'],
  ['session', 'Web session'],
  ['tender', 'Tender'],
];
const CRITERIA = [
  ['resolution', 'Resolution quality', 'Run the benchmark, or switch the guard off.'],
  ['provenance', 'Proof and provenance', 'Open a fact, or move time forward.'],
  ['sales', 'Useful in a meeting', 'Click a cluster and read the pitch.'],
  ['query', 'Easy to ask', 'Search the clusters by name.'],
  ['privacy', 'Data handling', 'Open Privacy and find a person.'],
  ['production', 'Path to production', 'Fire a live event, or answer a pair.'],
];
const TABS = [
  ['brief', 'Brief'],
  ['review', 'Review'],
  ['mistakes', 'Mistakes'],
];
const SEEN = 'proofgraph.judging';

function Range({ id, label, min, max, step, show, value, onChange }) {
  return (
    <label className="slider">
      <span>
        {label} <b>{show(value)}</b>
      </span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Score({ label, value, show, note, tone }) {
  const n = useCountUp(value, 600);
  return (
    <div className={tone}>
      <dt>{label}</dt>
      <dd>{show(n)}</dd>
      <p>{note}</p>
    </div>
  );
}

function Cluster({ cluster, open, dim, fresh, onOpen }) {
  const n = cluster.records.length;
  const size = 58 + Math.min(n, 14) * 4;
  const ring = size / 2 - 11;
  const spots = cluster.records.map((r, i) => {
    const turn = (i / n) * Math.PI * 2 - Math.PI / 2;
    return n === 1 ? [size / 2, size / 2] : [size / 2 + Math.cos(turn) * ring, size / 2 + Math.sin(turn) * ring];
  });
  return (
    <button
      type="button"
      className={`cluster ${cluster.companies > 1 ? 'is-wrong' : ''} ${open ? 'is-open' : ''} ${dim ? 'is-dim' : ''} ${fresh ? 'is-fresh' : ''}`}
      aria-pressed={open}
      aria-label={`${cluster.name}, ${n} records${cluster.companies > 1 ? ', false merge' : ''}`}
      onClick={onOpen}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="cluster-ring" cx={size / 2} cy={size / 2} r={size / 2 - 2} />
        {n > 1 && spots.map(([x, y], i) => <line key={i} x1={x} y1={y} x2={size / 2} y2={size / 2} />)}
        {n > 1 && <circle className="cluster-core" cx={size / 2} cy={size / 2} r="4" />}
        {spots.map(([x, y], i) => (
          <circle
            key={cluster.records[i].record_id}
            cx={x}
            cy={y}
            r={cluster.records[i].signal ? 3.4 : 5}
            fill={colorOf(cluster.records[i].type)}
          />
        ))}
      </svg>
      <span>{cluster.name.replace(/ (Private Limited|Pvt Ltd|P Ltd|Limited|LLP)$/i, '')}</span>
    </button>
  );
}

function BriefPanel({ cluster, onProof }) {
  const [open, setOpen] = useState('');
  if (!cluster) return <p className="muted">Click a cluster to open its brief.</p>;
  const counts = {};
  cluster.records.forEach((r) => {
    counts[r.type] = (counts[r.type] || 0) + 1;
  });
  return (
    <div className="sim-brief">
      <p className="muted small">{[cluster.district, cluster.stage].filter(Boolean).join(', ')}</p>
      <h3>{cluster.name}</h3>
      {cluster.companies > 1 && <p className="field-error">False merge: the answer key says this is {cluster.companies} companies.</p>}
      <p className="tag-row">
        {Object.entries(counts).map(([t, c]) => (
          <SourceTag key={t} type={t} count={c} />
        ))}
      </p>
      {cluster.pitch.items.length > 0 && (
        <div className="sim-pitch">
          <strong>Pitch {cluster.pitch.items.join(' + ')}</strong>
          <p>{cluster.pitch.reason}</p>
        </div>
      )}
      <p className="muted small">Bought so far: {inr(cluster.value_inr)}</p>
      <ul className="sim-claims">
        {cluster.claims.map((c) => {
          const key = `${c.fact}${c.value}`;
          const shown = open === key;
          return (
            <li key={key}>
              <button
                type="button"
                aria-expanded={shown}
                onClick={() => {
                  setOpen(shown ? '' : key);
                  onProof();
                }}
              >
                <span className="muted small">{c.fact}</span>
                <strong>{c.pii && !shown ? 'Hidden personal data' : c.value}</strong>
                <span className="sim-state">
                  <StateBadge state={c.state} /> <ConfidenceBar value={c.confidence} state={c.state} label={`Confidence in ${c.fact}`} />
                </span>
              </button>
              {shown && (
                <ul className="sim-sources">
                  {c.sources.map((s, i) => (
                    <li key={i}>
                      <SourceTag type={s.type} /> {Math.round(s.days_ago)} days old: {s.reliability.toFixed(2)} × {s.freshness.toFixed(2)} ={' '}
                      {(s.reliability * s.freshness).toFixed(2)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PairRow({ pair, children, note }) {
  return (
    <li className="sim-pair">
      {[pair.a, pair.b].map((r) => (
        <p key={r.record_id}>
          <SourceTag type={r.type} /> {r.name || r.record_id}
        </p>
      ))}
      <p className="muted small">
        {pair.blocked ? 'Blocked: different PANs' : `p = ${pair.probability.toFixed(2)}, ${pair.points} points`}
        {pair.reasons.length > 0 && `. ${pair.reasons.map((r) => r.split(' (')[0]).join(', ')}`}
      </p>
      {note && <p className="small">{note}</p>}
      {children}
    </li>
  );
}

export default function Simulator() {
  const [settings, setSettings] = useState(START);
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState('');
  const [tab, setTab] = useState('brief');
  const [q, setQ] = useState('');
  const [bench, setBench] = useState({ busy: false, data: null, error: '' });
  const [seen, setSeen] = useState(() => new Set(load(SEEN, [])));
  const before = useRef(null);
  const demo = usingMocks();

  const did = (key) =>
    setSeen((s) => {
      if (s.has(key)) return s;
      const next = new Set(s).add(key);
      save(SEEN, [...next]);
      return next;
    });

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    const timer = setTimeout(
      () =>
        api.simulate(settings, { signal: controller.signal }).then(
          ({ data }) => {
            setOut((old) => {
              before.current = old;
              return data;
            });
            if (data.last_event?.account_id && settings.events.length) setPicked(data.last_event.record_id);
            setError(null);
            setBusy(false);
          },
          (problem) => {
            if (controller.signal.aborted) return;
            setError(problem);
            setBusy(false);
          },
        ),
      140,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [settings, attempt]);

  const set = (key, value) => {
    // A new dataset has new records, so events and answers about the old ones go.
    const fresh = ['seed', 'companies', 'noise', 'shared_ips'].includes(key);
    setSettings((s) => ({ ...s, [key]: value, ...(fresh && { events: [], labels: [] }) }));
    setBench((b) => ({ ...b, data: null }));
    if (key === 'guard') did('resolution');
    if (key === 'days_ahead') did('provenance');
  };

  async function benchmark() {
    setBench({ busy: true, data: null, error: '' });
    did('resolution');
    try {
      const { data } = await api.benchmark({ ...settings, events: [], labels: [] });
      setBench({ busy: false, data, error: '' });
    } catch (problem) {
      setBench({ busy: false, data: null, error: problem.detail || problem.message });
    }
  }

  // Account numbers move between runs, so the open cluster is remembered by one of its records.
  const cluster = useMemo(() => {
    if (!out) return null;
    return out.clusters.find((c) => c.records.some((r) => r.record_id === picked)) || out.clusters[0];
  }, [out, picked]);
  const wanted = q.trim().toLowerCase();
  const matches = (c) =>
    !wanted || c.name.toLowerCase().includes(wanted) || c.claims.some((x) => x.fact === 'GSTIN' && x.value.toLowerCase().includes(wanted));
  const event = out?.last_event;

  return (
    <div className="lab sim">
      <PageIntro
        title="Simulator"
        actions={
          <>
            <button type="button" className="btn" disabled={bench.busy || demo} onClick={benchmark}>
              {bench.busy ? 'Running 15 datasets…' : 'Run the benchmark'}
            </button>
            <button type="button" className="btn btn-plain" onClick={() => setSettings({ ...START, events: [], labels: [] })}>
              Reset
            </button>
          </>
        }
      >
        Make a messy dataset with a known answer key, change the rules, and see what breaks. It runs the real engine and stores nothing.
      </PageIntro>

      <ol className="judging" aria-label="What the judges score">
        {CRITERIA.map(([key, name, hint]) => (
          <li key={key} className={seen.has(key) ? 'done' : ''}>
            <b aria-hidden="true">{seen.has(key) ? '✓' : ''}</b>
            <span>
              <strong>{name}</strong>
              {key === 'privacy' ? (
                <Link to="/privacy" onClick={() => did('privacy')}>
                  {hint}
                </Link>
              ) : (
                <small>{hint}</small>
              )}
            </span>
          </li>
        ))}
      </ol>

      {demo && <p className="notice">Demo mode shows one saved run. Start the backend to change the settings.</p>}
      {bench.error && (
        <p className="field-error" role="alert">
          {bench.error}
        </p>
      )}
      {bench.data && (
        <section className="panel bench" role="status">
          <div>
            <h2>{bench.data.passed} of 15 datasets meet both targets</h2>
            <p className="muted">
              Pooled: {pct(bench.data.ours.match_rate)} of matches found, {pct(bench.data.ours.false_merge_rate, 2)} of merges wrong. Key
              matching gets {pct(bench.data.naive.false_merge_rate)} of its merges wrong.
            </p>
          </div>
          <ul className="bench-bars" aria-label="False-merge rate of each run">
            {bench.data.runs.map((r, i) => (
              <li
                key={r.seed}
                className={r.match_rate >= 0.95 && r.false_merge_rate <= 0.01 ? 'pass' : 'fail'}
                style={{ '--h': `${Math.max(6, r.match_rate * 100 - Math.min(60, r.false_merge_rate * 100))}%`, '--i': i }}
                title={`Dataset ${r.seed}: ${pct(r.match_rate)} found, ${pct(r.false_merge_rate, 2)} wrong`}
              />
            ))}
          </ul>
        </section>
      )}
      {error && !out && <ErrorState error={error} onRetry={() => setAttempt(attempt + 1)} what="the simulator" />}
      {error && out && (
        <p className="field-error" role="alert">
          {error.message} The last good run is still shown.
        </p>
      )}
      {!out && !error && <Loading label="Resolving the dataset" rows={5} />}

      {out && (
        <>
          <dl className={`sim-scores ${busy ? 'is-stale' : ''}`}>
            <Score
              label="Matches found"
              value={out.ours.match_rate}
              show={(n) => pct(n)}
              note="target 95% or more"
              tone={out.ours.match_rate >= 0.95 ? 'good' : 'bad'}
            />
            <Score
              label="Wrong merges"
              value={out.ours.false_merge_rate}
              show={(n) => pct(n)}
              note="target 1% or less"
              tone={out.ours.false_merge_rate <= 0.01 ? 'good' : 'bad'}
            />
            <Score label="Accounts" value={out.accounts} show={(n) => String(Math.round(n))} note={`answer key: ${out.companies_true}`} />
            <Score label="Waiting for a person" value={out.review_total} show={(n) => String(Math.round(n))} note="pairs in review" />
            <Score
              label="Wrong with key matching"
              value={out.naive.false_merge_rate}
              show={(n) => pct(n)}
              note="the usual shortcut"
              tone="bad"
            />
          </dl>

          <div className="sim-grid">
            <fieldset className="panel sim-controls" disabled={demo}>
              <legend className="sr-only">Settings</legend>
              <h2>Data</h2>
              {SLIDERS.map(([key, label, min, max, step, show]) => (
                <Range key={key} id={key} {...{ label, min, max, step, show }} value={settings[key]} onChange={(v) => set(key, v)} />
              ))}
              <button type="button" className="btn btn-plain btn-small" onClick={() => set('seed', 1 + Math.floor(Math.random() * 9998))}>
                New dataset
              </button>
              <h2>Rules</h2>
              {RESOLVER.map(([key, label, min, max, step, show]) => (
                <Range key={key} id={key} {...{ label, min, max, step, show }} value={settings[key]} onChange={(v) => set(key, v)} />
              ))}
              {SWITCHES.map(([key, label, note]) => (
                <label key={key} className="switch">
                  <input type="checkbox" role="switch" checked={settings[key]} onChange={(e) => set(key, e.target.checked)} />
                  <span>
                    {label}
                    <small>{note}</small>
                  </span>
                </label>
              ))}
              <h2>Time</h2>
              <Range
                id="days_ahead"
                label="Look ahead"
                min={0}
                max={730}
                step={10}
                show={(v) => (v ? `${v} days` : 'today')}
                value={settings.days_ahead}
                onChange={(v) => set('days_ahead', v)}
              />
              <h2>Live events</h2>
              <div className="event-row">
                {EVENTS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    style={{ '--c': SOURCE_COLOR[key] }}
                    disabled={settings.events.length >= 30}
                    onClick={() => {
                      did('production');
                      setTab('brief');
                      set('events', [...settings.events, key]);
                    }}
                  >
                    + {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="sim-main">
              <section className="panel">
                <div className="panel-head">
                  <h2>
                    {out.records} records, {out.accounts} accounts
                  </h2>
                  <input
                    type="search"
                    className="sim-search"
                    aria-label="Find a cluster by name or GSTIN"
                    placeholder="Name or GSTIN"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      did('query');
                    }}
                  />
                </div>
                {event && (
                  <p className="event-note" role="status" key={event.record_id}>
                    <SourceTag type={event.kind} />{' '}
                    {event.account_id ? `joined ${event.account_name}` : 'did not match anyone, so it stands alone'}
                  </p>
                )}
                <div className={`clusters ${busy ? 'is-stale' : ''}`}>
                  {out.clusters.map((c) => (
                    <Cluster
                      key={c.records[0].record_id}
                      cluster={c}
                      open={c === cluster}
                      dim={!matches(c)}
                      fresh={Boolean(event) && c.records.some((r) => r.record_id === event.record_id)}
                      onOpen={() => {
                        setPicked(c.records[0].record_id);
                        setTab('brief');
                        did('sales');
                      }}
                    />
                  ))}
                </div>
                <ul className="legend">
                  {Object.keys(SOURCE_COLOR).map((t) => (
                    <li key={t} style={{ '--c': colorOf(t) }}>
                      {typeName(t)}
                    </li>
                  ))}
                  <li className="legend-wrong">false merge</li>
                </ul>
              </section>

              <section className="panel">
                <div className="segmented" role="group" aria-label="Details">
                  {TABS.map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
                      {label}
                      {key === 'review' && ` (${out.review_total})`}
                      {key === 'mistakes' && ` (${out.ours.fp + out.ours.fn})`}
                    </button>
                  ))}
                </div>
                {tab === 'brief' && <BriefPanel key={cluster?.records[0].record_id} cluster={cluster} onProof={() => did('provenance')} />}
                {tab === 'review' && (
                  <ul className="sim-pairs">
                    {out.review.length === 0 && <li className="muted">Nothing is waiting for a person.</li>}
                    {out.review.slice(0, 8).map((p) => (
                      <PairRow
                        key={`${p.a.record_id}${p.b.record_id}`}
                        pair={p}
                        note={
                          p.probability >= settings.merge_threshold && p.points >= 2
                            ? 'Strong enough to join, but the two accounts carry different PANs.'
                            : ''
                        }
                      >
                        <div className="actions">
                          {['same', 'different'].map((label) => (
                            <button
                              key={label}
                              type="button"
                              className="btn btn-plain btn-small"
                              disabled={demo || settings.labels.length >= 100}
                              onClick={() => {
                                did('production');
                                setSettings((s) => ({ ...s, labels: [...s.labels, [p.a.record_id, p.b.record_id, label]] }));
                              }}
                            >
                              {label === 'same' ? 'Same company' : 'Different'}
                            </button>
                          ))}
                        </div>
                      </PairRow>
                    ))}
                  </ul>
                )}
                {tab === 'mistakes' && (
                  <div className="sim-mistakes">
                    <h3>{out.ours.fp} pairs merged by mistake</h3>
                    <ul className="sim-pairs">
                      {out.mistakes.wrong_merge.map((p) => (
                        <PairRow key={`${p.a.record_id}${p.b.record_id}`} pair={p} />
                      ))}
                    </ul>
                    <h3>{out.ours.fn} pairs missed</h3>
                    <ul className="sim-pairs">
                      {out.mistakes.missed.map((p) => (
                        <PairRow key={`${p.a.record_id}${p.b.record_id}`} pair={p}>
                          {p.in_review && <p className="ok small">Waiting in the review queue</p>}
                        </PairRow>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
