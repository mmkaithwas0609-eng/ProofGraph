import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { useCountUp } from '../motion.js';
import { decide, logistic, signed } from '../lib/scoring.js';
import { ago } from '../format.js';
import PageIntro from '../components/PageIntro.jsx';
import Formula from '../components/Formula.jsx';
import LogisticCurve from '../components/LogisticCurve.jsx';
import SourceTag, { colorOf } from '../components/SourceTag.jsx';
import Reactor from '../fx/Reactor.jsx';
import { ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const VERDICT = {
  merge: ['Merge', 'These become one account.'],
  review: ['Ask a person', 'It goes to the review queue.'],
  blocked: ['Blocked', 'Never merged, whatever else matches.'],
  separate: ['Keep apart', 'Not enough evidence.'],
  signal: ['Attach as a signal', 'It supports the account but never merges it.'],
};
const FIELDS = [
  ['clean_name', 'Cleaned name', ['exact_name', 'name_96', 'name_90', 'name_low']],
  ['gstin', 'GSTIN', ['gstin']],
  ['pan', 'PAN', ['pan', 'pan_conflict']],
  ['phone', 'Phone', ['phone']],
  ['email', 'Email', ['domain', 'login']],
  ['pin', 'PIN', ['pin', 'district']],
  ['ip', 'IP address', ['ip']],
];

function RecordPicker({ label, value, onPick }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const { data } = useRequest((o) => api.records(text.trim(), o), open ? text.trim() || '*' : null, { keepPrevious: true });
  return (
    <div className="picker" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <label>
        <span>{label}</span>
        <input
          type="search"
          autoComplete="off"
          value={text}
          placeholder={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        />
      </label>
      {open && data && (
        <ul className="picker-list">
          {data.map((r) => (
            <li key={r.record_id}>
              <button
                type="button"
                onClick={() => {
                  onPick(r.record_id);
                  setText('');
                  setOpen(false);
                }}
              >
                <strong>{r.name || 'No name on record'}</strong>
                <span>
                  {r.record_id} <SourceTag type={r.type} />
                </span>
              </button>
            </li>
          ))}
          {data.length === 0 && <li className="picker-none">No record matches.</li>}
        </ul>
      )}
    </div>
  );
}

// The running total as a tower laid on its side: it starts far below zero and each clue pushes it.
function SumBar({ bias, clues, learned, z }) {
  const parts = clues.map((c) => [c.clue, learned ? (c.learned_weight ?? 0) : c.hand_weight]).filter(([, w]) => w);
  const low = Math.min(bias, bias + parts.reduce((n, [, w]) => n + Math.min(0, w), 0));
  const high = Math.max(2, bias + parts.reduce((n, [, w]) => n + Math.max(0, w), 0));
  const at = (v) => ((v - low) / (high - low)) * 100;
  let total = bias;
  return (
    <div className="sumbar" aria-hidden="true">
      <span className="sum-zero" style={{ left: `${at(0)}%` }} />
      <i className="sum-start" style={{ left: `${at(bias)}%` }} />
      {parts.map(([key, w], i) => {
        const from = total;
        total += w;
        return (
          <i
            key={key}
            className={w < 0 ? 'neg' : ''}
            style={{ left: `${at(Math.min(from, total))}%`, width: `${(Math.abs(w) / (high - low)) * 100}%`, '--i': i }}
          />
        );
      })}
      <b style={{ left: `${at(z)}%` }} />
    </div>
  );
}

function RecordCard({ record, fired }) {
  return (
    <article className="rec" style={{ '--c': colorOf(record.type) }}>
      <header>
        <SourceTag type={record.type} />
        <code>{record.record_id}</code>
      </header>
      <h3>{record.name || 'No name on record'}</h3>
      <dl>
        {FIELDS.map(([key, label, clues]) => {
          const hit = clues.find((c) => fired.has(c));
          const bad = hit === 'pan_conflict' || hit === 'name_low';
          return (
            <div key={key} className={hit ? (bad ? 'clash' : 'match') : ''}>
              <dt>{label}</dt>
              <dd>{record[key] || <span className="muted">none</span>}</dd>
            </div>
          );
        })}
      </dl>
      <p className="muted small">Seen {ago(record.days_ago)}</p>
    </article>
  );
}

export default function ScoringLab() {
  const [params, setParams] = useSearchParams();
  const presets = useRequest((o) => api.presets(o), 'presets');
  const first = presets.data?.[0];
  const a = params.get('a') || first?.a || '';
  const b = params.get('b') || first?.b || '';
  const pair = useRequest((o) => api.pair(a, b, o), a && b && a !== b ? `${a}|${b}` : null, { keepPrevious: true });
  const [learned, setLearned] = useState(false);
  const [edits, setEdits] = useState({});

  useEffect(() => setEdits({}), [a, b]);
  const choose = (na, nb) => setParams({ a: na, b: nb }, { replace: true });
  const d = pair.data;
  const model = learned && d?.learned ? d.learned : null;

  const view = useMemo(() => {
    if (!d) return null;
    const on = new Set(d.clues.filter((c) => edits[c.clue] ?? c.present).map((c) => c.clue));
    const bias = model ? model.bias : d.bias;
    const total = (pick) => d.clues.reduce((sum, c) => sum + (on.has(c.clue) ? pick(c) : 0), 0);
    const z = bias + total((c) => (model ? (c.learned_weight ?? 0) : c.hand_weight));
    const points = total((c) => c.points);
    const p = logistic(z);
    const edited = Object.keys(edits).length > 0;
    const blocked = on.has('pan_conflict');
    // The backend's verdict stands (it also knows rep labels) unless someone is trying a what-if.
    const verdict = edited || model ? decide(p, points, blocked) : d.decision;
    return { on, bias, z, points, p, edited, blocked, verdict };
  }, [d, edits, model]);

  const shownP = useCountUp(view?.p ?? 0, 600);

  return (
    <div className="lab">
      <PageIntro title="Scoring Lab">
        Pick two records and see why they are, or are not, the same company. Each clue adds to a total, and a curve turns the total into a
        probability.
      </PageIntro>
      <SourceNotice source={pair.source} reason={pair.reason} onRetry={pair.reload} />

      <div className="preset-row" role="group" aria-label="Example pairs">
        {(presets.data || []).map((p) => (
          <button
            key={p.key}
            type="button"
            className="preset"
            aria-pressed={p.a === a && p.b === b}
            title={p.note}
            onClick={() => choose(p.a, p.b)}
          >
            {p.title}
          </button>
        ))}
      </div>
      <p className="muted preset-note">{(presets.data || []).find((p) => p.a === a && p.b === b)?.note || 'Your own pair of records.'}</p>

      {presets.error && !a && <ErrorState error={presets.error} onRetry={presets.reload} what="the examples" />}
      {pair.error && <ErrorState error={pair.error} onRetry={pair.reload} what="this pair" />}
      {!d && !pair.error && !presets.error && <Loading label="Scoring the pair" rows={4} />}

      {d && view && (
        <>
          <div className="pair-grid">
            <div>
              <RecordPicker label="Record A" value={a} onPick={(id) => choose(id, id === b ? a : b)} />
              <RecordCard record={d.a} fired={view.on} />
            </div>
            <Reactor verdict={view.verdict} p={view.p} left={colorOf(d.a.type)} right={colorOf(d.b.type)} id={`${a}|${b}`} />
            <div>
              <RecordPicker label="Record B" value={b} onPick={(id) => choose(id === a ? b : a, id)} />
              <RecordCard record={d.b} fired={view.on} />
            </div>
          </div>

          <div className="score-grid">
            <section className="panel">
              <div className="panel-head">
                <h2>Clues</h2>
                <div className="segmented" role="group" aria-label="Which weights">
                  <button type="button" aria-pressed={!model} onClick={() => setLearned(false)}>
                    Hand-set
                  </button>
                  <button type="button" aria-pressed={Boolean(model)} disabled={!d.learned} onClick={() => setLearned(true)}>
                    Learned
                  </button>
                </div>
              </div>
              <p className="muted small">Switch a clue on or off to ask “what if?”.</p>
              <ul className="clues">
                <li className="clue base">
                  <span className="clue-name">Starting point: two random records</span>
                  <span className="clue-weight">{signed(view.bias)}</span>
                </li>
                {d.clues.map((c) => {
                  const on = view.on.has(c.clue);
                  const w = model ? c.learned_weight : c.hand_weight;
                  const other = model ? c.hand_weight : c.learned_weight;
                  return (
                    <li key={c.clue} className={`clue ${on ? 'on' : ''} ${c.hand_weight < 0 ? 'neg' : ''}`}>
                      <label>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() =>
                            setEdits((e) => {
                              const next = { ...e, [c.clue]: !on };
                              if (next[c.clue] === c.present) delete next[c.clue];
                              return next;
                            })
                          }
                        />
                        <span className="clue-name">
                          {c.label}
                          {c.detail && on && <small>{c.detail}</small>}
                        </span>
                      </label>
                      <span className="clue-other">
                        {other === null || other === undefined ? '' : `${model ? 'hand' : 'learned'} ${signed(other, 1)}`}
                      </span>
                      <span className="clue-weight">{w === null || w === undefined ? 'not used' : signed(w)}</span>
                    </li>
                  );
                })}
              </ul>
              {view.edited && (
                <button type="button" className="btn btn-plain btn-small" onClick={() => setEdits({})}>
                  Back to the real clues
                </button>
              )}
            </section>

            <section className="panel curve-panel" aria-live="polite">
              <div className={`verdict-big is-${view.verdict}`}>
                <div>
                  <p className="verdict-word">{VERDICT[view.verdict][0]}</p>
                  <p>{view.edited || model ? VERDICT[view.verdict][1] : d.why}</p>
                </div>
                <p className="verdict-p">
                  <small>p =</small> {shownP.toFixed(3)}
                </p>
              </div>
              {view.edited && <p className="whatif">What-if: this is no longer the real pair.</p>}
              <SumBar bias={view.bias} clues={d.clues.filter((c) => view.on.has(c.clue))} learned={Boolean(model)} z={view.z} />
              <LogisticCurve
                z={view.z}
                label={`z = ${view.z.toFixed(2)}`}
                other={d.learned && !view.edited ? (model ? d.z : d.learned.z) : undefined}
                otherLabel={model ? 'hand-set' : 'learned'}
              />
              <div className="gates">
                <p className={view.p >= d.gate.probability ? 'pass' : 'fail'}>
                  <b>{view.p >= d.gate.probability ? '✓' : '✕'}</b> Probability {view.p.toFixed(3)}, needs {d.gate.probability.toFixed(2)}
                </p>
                <p className={view.points >= d.gate.points ? 'pass' : 'fail'}>
                  <b>{view.points >= d.gate.points ? '✓' : '✕'}</b> {view.points} independent points, needs {d.gate.points}
                </p>
                <p className={view.blocked ? 'fail' : 'pass'}>
                  <b>{view.blocked ? '✕' : '✓'}</b> {view.blocked ? 'Different PANs' : 'No PAN conflict'}
                </p>
              </div>
              {model && (
                <p className="muted small">
                  Learned from {model.train_pairs.toLocaleString('en-IN')} labelled pairs
                  {model.rep_labels ? ` and ${model.rep_labels} rep labels` : ''}. Tested on companies it never saw: precision{' '}
                  {(model.test.precision * 100).toFixed(1)}%, recall {(model.test.recall * 100).toFixed(1)}%. The hand-set rules still make
                  every real decision.
                </p>
              )}
            </section>
          </div>

          <Formula
            general={
              <>
                z = b + Σ w<sub>k</sub> x<sub>k</sub>, &nbsp; p = 1 / (1 + e<sup>−z</sup>)
              </>
            }
            filled={
              <>
                z = {view.bias.toFixed(2).replace('-', '−')}
                {d.clues
                  .filter((c) => view.on.has(c.clue))
                  .map((c) => (model ? (c.learned_weight ?? 0) : c.hand_weight))
                  .map((w) => ` ${w < 0 ? '−' : '+'} ${Number(Math.abs(w).toFixed(2))}`)
                  .join('')}{' '}
                = {view.z.toFixed(2).replace('-', '−')}, &nbsp; p = 1 / (1 + e<sup>{(-view.z).toFixed(2).replace('-', '−')}</sup>) ={' '}
                {view.p.toFixed(3)}
              </>
            }
          >
            <p>
              x is 1 when a clue is present and 0 when it is not. Points count independent evidence, so one strong clue can never merge two
              records by itself. The learned weights minimise log loss with a small penalty (λ = {d.learned?.lambda ?? 0.1}).
            </p>
          </Formula>
        </>
      )}
    </div>
  );
}
