import '../assurance.css';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import FreshnessBar from './FreshnessBar.jsx';
import { useT } from '../i18n.js';

function stateOf(claim, confidence) {
  if (claim.state === 'Stale') return 'Stale';
  return confidence >= 0.85 ? 'Confirmed' : confidence >= 0.5 ? 'Probable' : 'Unknown';
}

// For the identity stamp: the clues that joined this customer's records, in words.
function MergeClues({ pair }) {
  const t = useT();
  const [info, setInfo] = useState(null);
  const [a, b] = pair;
  useEffect(() => {
    let live = true;
    api
      .explainPair(a, b)
      .then((d) => live && setInfo(d))
      .catch(() => live && setInfo(false));
    return () => {
      live = false;
    };
  }, [a, b]);
  if (info === false) return null;
  const clues = (info?.clues || []).filter((c) => c.present);
  return (
    <div className="why-section">
      <strong>{t('why.clues')}</strong>
      {!info ? (
        <p>…</p>
      ) : (
        <>
          <ul className="clue-list">
            {clues.map((c) => (
              <li key={c.clue}>
                <span>{c.label}</span>
                {c.detail && <small>{c.detail}</small>}
              </li>
            ))}
          </ul>
          <p>{info.blocked ? t('why.blockedNow') : t('why.blocked')}</p>
        </>
      )}
    </div>
  );
}

export default function WhySheet({ claim, identity = false, onClose }) {
  const t = useT();
  if (!claim) return null;
  const sources = claim.sources || [];
  const confidence = Number(claim.confidence ?? 0);
  const independent = new Set(sources.map((s) => s.type)).size;
  const reason = sources.length
    ? `${sources.length} source record${sources.length === 1 ? ' supports' : 's support'} this fact across ${independent} source type${independent === 1 ? '' : 's'}.`
    : 'The brief does not contain source-level evidence for this fact yet.';
  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="why-sheet" role="dialog" aria-modal="true" aria-labelledby="why-title">
        <div className="sheet-handle" />
        <div className="sheet-title-row">
          <div>
            <h2 id="why-title">{t('why.title')}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close explanation">
            <Icon name="close" />
          </button>
        </div>
        <p className="why-value">
          {claim.fact || 'Identity confidence'}: <strong>{claim.value || `${Math.round(confidence * 100)}% confidence`}</strong>
        </p>
        <div className="why-section">
          <strong>1. {t('why.sources')}</strong>
          <p>{reason}</p>
          {sources.map((source) => (
            <div className="source-chip" key={`${source.record_id}-${source.type}`}>
              <span>{source.type}</span>
              <span>{source.record_id}</span>
            </div>
          ))}
        </div>
        <div className="why-section">
          <strong>2. {t('why.fresh')}</strong>
          {sources.length ? (
            sources.map((source) => <FreshnessBar key={source.record_id} source={source} />)
          ) : (
            <p>No source freshness data is available.</p>
          )}
        </div>
        <div className="why-section why-meaning">
          <strong>3. {t('why.means')}</strong>
          <p>{t(`state.${stateOf(claim, confidence)}.say`)}</p>
        </div>
        {identity && claim.pair?.length === 2 && <MergeClues pair={claim.pair} />}
        <button className="primary-button full-button" onClick={onClose}>
          Got it
        </button>
      </section>
    </div>
  );
}
