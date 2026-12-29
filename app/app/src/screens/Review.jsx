import '../review.css';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useT } from '../i18n.js';

export default function Review() {
  const t = useT();
  const [queue, setQueue] = useState([]);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [answered, setAnswered] = useState(0);
  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const data = await api.review();
      setQueue(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  async function label(value) {
    const pair = queue[0];
    if (!pair || saving) return;
    setSaving(true);
    setError('');
    try {
      await api.labelReview(pair.a.record_id, pair.b.record_id, value);
      setAnswered((n) => n + 1);
      setQueue((items) => items.slice(1));
    } catch (e) {
      setError(`Could not save your answer: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }
  const pair = queue[0];
  return (
    <section>
      <h1>Review a match</h1>
      <p className="muted">One doubtful pair at a time. Your answer helps ProofGraph improve future matching.</p>
      <div className="review-progress">
        <strong>{answered} answered today</strong>
        <span>{queue.length} waiting in this queue</span>
      </div>
      {busy && <p className="empty">Loading review queue…</p>}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {!busy && !pair && !error && (
        <div className="empty">
          <strong>You're all caught up.</strong>
          <p>There are no more pairs waiting for review.</p>
          <button className="secondary-button" onClick={load}>
            Refresh queue
          </button>
        </div>
      )}
      {pair && (
        <>
          <div className="review-confidence">
            <span>Match probability</span>
            <strong>{Math.round(pair.probability * 100)}%</strong>
          </div>
          <div className="review-pair">
            <RecordCard title="Record A" record={pair.a} />
            <div className="versus">or</div>
            <RecordCard title="Record B" record={pair.b} />
          </div>
          <div className="evidence-card">
            <strong>What ProofGraph found</strong>
            <Evidence title="Supporting clues" values={pair.evidence?.strong} />
            <Evidence title="Weak clues" values={pair.evidence?.weak} />
            <Evidence title="Conflicting clues" values={pair.evidence?.against} />
          </div>
          <p className="review-promise">{t('review.teach')}. Choose based on the evidence you have.</p>
          <div className="review-actions">
            <button className="different-button" disabled={saving} onClick={() => label('different')}>
              {t('review.different')}
            </button>
            <button className="same-button" disabled={saving} onClick={() => label('same')}>
              {t('review.same')}
            </button>
          </div>
          {saving && (
            <p className="muted" aria-live="polite">
              Saving your answer…
            </p>
          )}
        </>
      )}
    </section>
  );
}
function RecordCard({ title, record }) {
  return (
    <article className="review-record">
      <span className="record-tag">{title}</span>
      <h2>{record.summary || record.record_id}</h2>
      <p>{record.type} record</p>
      <small className="id">{record.record_id}</small>
    </article>
  );
}
function Evidence({ title, values = [] }) {
  return (
    <div className="evidence-group">
      <span>{title}</span>
      {values?.length ? (
        <ul>
          {values.map((v, i) => (
            <li key={`${v}-${i}`}>{v}</li>
          ))}
        </ul>
      ) : (
        <p>None identified</p>
      )}
    </div>
  );
}
