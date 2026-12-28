import { RULES } from '../config.js';
import { pct } from '../format.js';

// The two notches are the Probable (50%) and Confirmed (85%) lines.
export default function ConfidenceBar({ value, state = 'Unknown', label = 'Confidence' }) {
  const known = typeof value === 'number' && Number.isFinite(value);
  const width = known ? Math.min(1, Math.max(0, value)) * 100 : 0;
  return (
    <span className="confidence">
      <span
        className="meter"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
        aria-valuetext={known ? pct(value, 0) : 'not known'}
      >
        <span className={`meter-fill fill-${String(state).toLowerCase()}`} style={{ width: `${width}%` }} />
        <span className="notch" style={{ left: `${RULES.probable * 100}%` }} />
        <span className="notch" style={{ left: `${RULES.confirmed * 100}%` }} />
      </span>
      <span className="confidence-num">{known ? pct(value, 0) : '—'}</span>
    </span>
  );
}
