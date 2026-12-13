import { pct } from '../format.js';
import { useCountUp } from '../motion.js';

// `better` says which direction is good, so the target verdict reads correctly.
export default function MetricTile({ title, value, baseline, target, better, help }) {
  const known = typeof value === 'number';
  const met = known && (better === 'higher' ? value >= target : value <= target);
  const symbol = better === 'higher' ? '≥' : '≤';
  const shown = useCountUp(value);
  return (
    <section className={`tile tile-${better}`}>
      <h2>{title}</h2>
      <p className="tile-value">{pct(shown)}</p>
      {known && (
        <p className={`verdict ${met ? 'ok' : 'miss'}`}>
          {met ? '✓ Meets' : '✕ Misses'} target {symbol} {pct(target, 0)}
        </p>
      )}
      <p className="muted small">Naive matching: {pct(baseline)}</p>
      <p className="muted small">{help}</p>
    </section>
  );
}
