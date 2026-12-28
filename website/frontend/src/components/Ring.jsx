import { pct } from '../format.js';
import { useCountUp } from '../motion.js';

// Identity confidence as a dial.
export default function Ring({ value, label }) {
  const known = typeof value === 'number' && Number.isFinite(value);
  const shown = useCountUp(known ? Math.min(1, Math.max(0, value)) : 0, 900);
  return (
    <div
      className="ring"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(value * 100) : 0}
      aria-valuetext={known ? pct(value, 0) : 'not known'}
      style={{ '--turn': `${shown * 360}deg` }}
    >
      <span>
        <strong>{known ? pct(shown, 0) : '—'}</strong>
        <small>sure</small>
      </span>
    </div>
  );
}
