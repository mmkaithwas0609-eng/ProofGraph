import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, usingMocks } from '../api.js';
import { useRequest } from '../useRequest.js';
import { RULES } from '../config.js';
import { mergeGates, pct } from '../format.js';
import { motionOK } from '../motion.js';
import MetricTile from '../components/MetricTile.jsx';
import { Empty, ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const COLOURS = { ProofGraph: '#e5303f', Learned: '#f5f2f2', Naive: '#8d878a' };

function Comparison({ title, ours, naive, learned }) {
  const rows = [
    { name: 'ProofGraph', rate: ours },
    ...(learned === undefined ? [] : [{ name: 'Learned', rate: learned }]),
    { name: 'Naive', rate: naive },
  ];
  if (ours === null && naive === null) return null;
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div role="img" aria-label={`${title}: ${rows.map((r) => `${r.name} ${pct(r.rate)}`).join(', ')}`}>
        <ResponsiveContainer width="100%" height={rows.length * 56}>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 56, bottom: 0, left: 0 }}>
            <XAxis type="number" domain={[0, 1]} hide />
            <YAxis
              type="category"
              dataKey="name"
              width={86}
              tickLine={false}
              axisLine={{ stroke: '#4a4246' }}
              tick={{ fill: '#f5f2f2', fontSize: 13 }}
            />
            <Tooltip
              contentStyle={{ background: '#000', border: '1px solid #4a4246', borderRadius: 8 }}
              itemStyle={{ color: '#f5f2f2' }}
              labelStyle={{ color: '#f5f2f2' }}
              formatter={(v) => [pct(v), title]}
              cursor={{ fill: '#262326' }}
            />
            <Bar dataKey="rate" barSize={26} radius={[0, 4, 4, 0]} isAnimationActive={motionOK()} animationDuration={900}>
              {rows.map((r) => (
                <Cell key={r.name} fill={COLOURS[r.name]} />
              ))}
              <LabelList dataKey="rate" position="right" formatter={(v) => pct(v)} fill="#f5f2f2" fontSize={13} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

// One honest sentence built from whatever the numbers are, including when naive wins.
export function summarise({ proofgraph: p, naive: n }) {
  if ([p.match_rate, p.false_merge_rate, n.match_rate, n.false_merge_rate].some((v) => v === null)) return '';
  const points = (x) => (Math.abs(x) * 100).toFixed(1);
  const diff = p.match_rate - n.match_rate;
  let match = 'ProofGraph finds as many true matches as naive matching';
  if (diff >= 0.0005) match = `ProofGraph finds ${points(diff)} points more of the true matches than naive matching`;
  if (diff <= -0.0005) match = `Naive matching finds ${points(diff)} points more of the true matches`;
  return `${match}. Of the pairs each one merges, naive gets ${pct(n.false_merge_rate)} wrong and ProofGraph ${pct(p.false_merge_rate)}.`;
}

function Mistake({ e }) {
  const wrong = e.kind === 'wrong_merge';
  const { probabilityOk, pointsOk } = mergeGates(e.probability, e.points);
  const short = [
    !probabilityOk && `probability ${pct(e.probability, 0)} is under ${pct(RULES.mergeProbability, 0)}`,
    !pointsOk && `evidence is ${e.points ?? '—'} points, under ${RULES.mergePoints}`,
  ].filter(Boolean);
  return (
    <li className="card">
      <p className={`kind ${wrong ? 'miss' : ''}`}>{wrong ? 'Wrong merge' : 'Missed match'}</p>
      <p>
        <code>{e.a}</code> and <code>{e.b}</code>
      </p>
      <p className="muted small">
        Evidence: {e.evidence.join(', ') || 'none listed'}. {e.points ?? '—'} points, {pct(e.probability, 0)} probability.
      </p>
      {!wrong && short.length > 0 && <p className="small">Held back because {short.join(' and ')}.</p>}
      {e.in_review_queue && (
        <Link className="btn btn-small" to="/review">
          Decide in the review queue
        </Link>
      )}
    </li>
  );
}

function Regenerate({ onDone }) {
  const [form, setForm] = useState({ seed: 7, companies: 60, noise: 0.3 });
  const [state, setState] = useState({ busy: false, message: '', failed: false });
  const demo = usingMocks();
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });

  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, message: '', failed: false });
    try {
      await api.regenerate({ seed: Number(form.seed), companies: Number(form.companies), noise: Number(form.noise) });
      setState({ busy: false, message: 'New dataset loaded. Numbers updated.', failed: false });
      onDone();
    } catch (error) {
      setState({ busy: false, message: `${error.message} The dataset may not have changed.`, failed: true });
    }
  }

  return (
    <details className="regen">
      <summary>Test on a new dataset</summary>
      {demo ? (
        <p className="muted">This needs the backend. Demo data cannot be regenerated.</p>
      ) : (
        <form className="filters" onSubmit={submit}>
          <label>
            Seed
            <input type="number" required min="0" step="1" value={form.seed} onChange={set('seed')} />
          </label>
          <label>
            Companies
            <input type="number" required min="10" max="200" step="1" value={form.companies} onChange={set('companies')} />
          </label>
          <label>
            Noise (0 to 1)
            <input type="number" required min="0" max="1" step="0.05" value={form.noise} onChange={set('noise')} />
          </label>
          <button type="submit" className="btn" disabled={state.busy}>
            {state.busy ? 'Generating…' : 'Generate dataset'}
          </button>
        </form>
      )}
      {state.message && (
        <p role="status" className={state.failed ? 'field-error' : ''}>
          {state.message}
        </p>
      )}
    </details>
  );
}

export default function Accuracy() {
  const { data, source, reason, error, loading, reload } = useRequest((o) => api.metrics(o), 'metrics', { keepPrevious: true });

  const learned = useRequest((o) => api.model(o), 'model').data;
  return (
    <div>
      <h1>Accuracy</h1>
      <SourceNotice source={source} reason={reason} onRetry={reload} />
      {error && <ErrorState error={error} onRetry={reload} what="the accuracy numbers" />}
      {loading && !data && <Loading label="Measuring" rows={4} />}
      {data && (
        <>
          {source !== 'live' && (
            <p className="notice example">
              <strong>Example numbers, not measured results.</strong> Connect the backend to measure the real dataset.
            </p>
          )}
          {data.measured_on && (
            <p className="notice example">
              <strong>Measured on the synthetic test set, not on the real companies.</strong> Accuracy needs an answer key, and no public
              source says which real records belong together.
            </p>
          )}
          <p className="lead">{summarise(data)}</p>
          <div className="tiles">
            <MetricTile
              title="Match rate"
              value={data.proofgraph.match_rate}
              baseline={data.naive.match_rate}
              target={RULES.targetMatchRate}
              better="higher"
              help="True pairs we merged, out of all true pairs."
            />
            <MetricTile
              title="False-merge rate"
              value={data.proofgraph.false_merge_rate}
              baseline={data.naive.false_merge_rate}
              target={RULES.targetFalseMergeRate}
              better="lower"
              help="Wrong pairs, out of all pairs we merged."
            />
          </div>
          <div className="charts">
            <Comparison
              title="Match rate (higher is better)"
              ours={data.proofgraph.match_rate}
              naive={data.naive.match_rate}
              learned={learned?.match_rate}
            />
            <Comparison
              title="False-merge rate (lower is better)"
              ours={data.proofgraph.false_merge_rate}
              naive={data.naive.false_merge_rate}
              learned={learned?.false_merge_rate ?? undefined}
            />
          </div>
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Matcher</th>
                  <th>Match rate</th>
                  <th>False merges</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Rules (ProofGraph today)</td>
                  <td>{pct(data.proofgraph.match_rate)}</td>
                  <td>{pct(data.proofgraph.false_merge_rate)}</td>
                </tr>
                <tr>
                  <td>Learned model</td>
                  {learned ? (
                    <>
                      <td>{pct(learned.match_rate)}</td>
                      <td>{pct(learned.false_merge_rate)}</td>
                    </>
                  ) : (
                    <td colSpan={2} className="muted">
                      Not in use: see Learned in the Scoring Lab
                    </td>
                  )}
                </tr>
                <tr>
                  <td>Naive key matching</td>
                  <td>{pct(data.naive.match_rate)}</td>
                  <td>{pct(data.naive.false_merge_rate)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Measured on {data.identity_records ?? '—'} identity records with {data.true_pairs ?? '—'} true pairs. Correct merges{' '}
            {data.proofgraph.tp ?? '—'}, wrong {data.proofgraph.fp ?? '—'}, missed {data.proofgraph.fn ?? '—'}. Naive matching merges on any
            shared GSTIN, phone, email or IP, or a similar name.
          </p>
          <h2 className="section-title">Where it goes wrong</h2>
          {data.errors.length === 0 ? (
            <Empty title="No mistakes listed">
              <p>
                {data.measured_on
                  ? 'Switch to the synthetic test data to see each mistake.'
                  : 'The backend returned an empty error list for this dataset.'}
              </p>
            </Empty>
          ) : (
            <ul className="cards">
              {data.errors.map((e) => (
                <Mistake key={`${e.a}|${e.b}`} e={e} />
              ))}
            </ul>
          )}
          {!data.measured_on && <Regenerate onDone={reload} />}
        </>
      )}
    </div>
  );
}
