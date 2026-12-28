import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { RULES } from '../config.js';
import { mergeGates, pct, typeName } from '../format.js';
import { motionOK } from '../motion.js';
import { Empty, ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const keyOf = (p) => `${p.a.record_id}|${p.b.record_id}`;

function Pair({ pair, busy, locked, saving, leaving, onLabel }) {
  const { probabilityOk, pointsOk } = mergeGates(pair.probability, pair.points);
  const chips = [
    ['for', pair.evidence.strong],
    ['weak', pair.evidence.weak],
    ['against', pair.evidence.against],
  ];
  return (
    <li className={`card pair ${leaving ? `leaving leaving-${leaving}` : ''}`}>
      <h2>Same company?</h2>
      <div className="pair-records">
        {[pair.a, pair.b].map((r) => (
          <div key={r.record_id}>
            <p className="muted small">
              <code>{r.record_id}</code> {typeName(r.type)}
            </p>
            <p>{r.summary || 'No summary'}</p>
          </div>
        ))}
      </div>
      <p className="evidence">
        {chips.flatMap(([kind, list]) =>
          list.map((text) => (
            <span key={`${kind}|${text}`} className={`chip evidence-${kind}`}>
              {kind === 'against' ? 'Against: ' : kind === 'weak' ? 'Weak: ' : ''}
              {text}
            </span>
          )),
        )}
      </p>
      <p className="muted small">
        To merge on its own it needs {pct(RULES.mergeProbability, 0)} and {RULES.mergePoints} points. It has{' '}
        <span className={probabilityOk ? 'ok' : 'miss'}>{pct(pair.probability, 0)}</span> and{' '}
        <span className={pointsOk ? 'ok' : 'miss'}>{pair.points ?? '—'} points</span>.
      </p>
      <div className="actions">
        <button type="button" className="btn" disabled={busy || locked} onClick={() => onLabel(pair, 'same')}>
          {saving === 'same' ? 'Saving…' : 'Yes, same company'}
        </button>
        <button type="button" className="btn btn-plain" disabled={busy || locked} onClick={() => onLabel(pair, 'different')}>
          {saving === 'different' ? 'Saving…' : 'No, different'}
        </button>
      </div>
    </li>
  );
}

export default function Review() {
  const queue = useRequest((o) => api.review(o), 'review', { keepPrevious: true });
  const [done, setDone] = useState(() => new Set());
  const [saving, setSaving] = useState(null);
  const [leaving, setLeaving] = useState(null);
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState('');

  async function label(pair, answer) {
    setSaving({ key: keyOf(pair), answer });
    setFailure('');
    try {
      // The rate before this answer, to show what the answer changed.
      const before =
        result?.after ??
        (await api.metrics().then(
          (r) => (r.source === 'fallback' ? null : r.data.proofgraph.match_rate),
          () => null,
        ));
      const reply = await api.labelPair(pair.a.record_id, pair.b.record_id, answer);
      setResult({ before, after: reply.data.proofgraph.match_rate, answer });
      if (motionOK()) {
        setLeaving({ key: keyOf(pair), answer });
        await new Promise((resolve) => setTimeout(resolve, 360));
      }
      setDone((s) => new Set(s).add(keyOf(pair)));
      queue.reload();
    } catch (error) {
      setFailure(`${error.message} Your answer was not saved.`);
    } finally {
      setSaving(null);
      setLeaving(null);
    }
  }

  const pairs = (queue.data || []).filter((p) => !done.has(keyOf(p)));
  return (
    <div>
      <h1>Review queue</h1>
      <p className="muted">Pairs the system is not sure about. Your answer re-runs the matching.</p>
      <SourceNotice source={queue.source} reason={queue.reason} onRetry={queue.reload} />
      {result && (
        <div className="result" role="status">
          <p>
            <strong>Saved: {result.answer === 'same' ? 'same company' : 'different companies'}.</strong>
          </p>
          <p>
            Match rate {result.before !== null && result.before !== result.after ? `${pct(result.before)} → ` : ''}
            {pct(result.after)}
          </p>
          <Link to="/accuracy">See accuracy</Link>
        </div>
      )}
      {failure && (
        <p className="field-error" role="alert">
          {failure}
        </p>
      )}
      {queue.error && <ErrorState error={queue.error} onRetry={queue.reload} what="the queue" />}
      {queue.loading && !queue.data && <Loading label="Loading the queue" />}
      {queue.data && pairs.length === 0 && !queue.loading && (
        <Empty title="Nothing to review">
          <p>Every pair has been decided.</p>
        </Empty>
      )}
      <ul className="cards">
        {pairs.map((p) => (
          <Pair
            key={keyOf(p)}
            pair={p}
            busy={saving !== null}
            locked={queue.source === 'fallback'}
            saving={saving?.key === keyOf(p) ? saving.answer : null}
            leaving={leaving?.key === keyOf(p) ? leaving.answer : null}
            onLabel={label}
          />
        ))}
      </ul>
    </div>
  );
}
