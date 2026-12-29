import { useId } from 'react';
import { logistic } from '../lib/scoring.js';
import { useCountUp } from '../motion.js';

const W = 560;
const H = 270;
const PAD = { left: 40, right: 14, top: 16, bottom: 34 };
const LOW = -12;
const HIGH = 12;
const x = (z) => PAD.left + ((Math.min(HIGH, Math.max(LOW, z)) - LOW) / (HIGH - LOW)) * (W - PAD.left - PAD.right);
const y = (p) => PAD.top + (1 - p) * (H - PAD.top - PAD.bottom);
const CURVE = Array.from({ length: 121 }, (_, i) => LOW + (i / 120) * (HIGH - LOW))
  .map((z, i) => `${i ? 'L' : 'M'}${x(z).toFixed(1)} ${y(logistic(z)).toFixed(1)}`)
  .join('');

function Dot({ z, tone, label }) {
  const at = useCountUp(z, 700);
  const p = logistic(at);
  const low = p <= 0.5;
  const right = low ? x(at) < W * 0.68 : x(at) < W - 100; // high dots are labelled in the empty space under the curve
  return (
    <g className={`curve-dot ${tone}`}>
      <line x1={x(at)} x2={x(at)} y1={y(0)} y2={y(p)} />
      <line x1={PAD.left} x2={x(at)} y1={y(p)} y2={y(p)} />
      <circle className="halo" cx={x(at)} cy={y(p)} r="13" />
      <circle cx={x(at)} cy={y(p)} r="6.5" />
      <text x={x(at) + (right ? 16 : -16)} y={y(p) + (low ? -12 : 30)} textAnchor={right ? 'start' : 'end'}>
        {label}
      </text>
    </g>
  );
}

// The S-curve that turns a running total z into a probability p, with this pair's dot on it.
export default function LogisticCurve({ z, other, label = 'This pair', otherLabel }) {
  const glow = useId();
  return (
    <svg
      className="curve"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Logistic curve. ${label}: z is ${z.toFixed(2)}, so p is ${logistic(z).toFixed(3)}. Merging needs 0.90.`}
    >
      <defs>
        <linearGradient id={glow} x1="0" x2="1">
          <stop offset="0" stopColor="#9333ea" />
          <stop offset="0.45" stopColor="#ff2d46" />
          <stop offset="0.7" stopColor="#ff9142" />
          <stop offset="1" stopColor="#ffd166" />
        </linearGradient>
      </defs>
      <rect className="merge-zone" x={PAD.left} y={y(1)} width={W - PAD.left - PAD.right} height={y(0.9) - y(1)} />
      {[0, 0.5, 0.9, 1].map((p) => (
        <g key={p} className={`grid ${p === 0.9 ? 'gate' : ''}`}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(p)} y2={y(p)} />
          <text x={PAD.left - 8} y={y(p) + 4} textAnchor="end">
            {p === 0 || p === 1 ? p : p.toFixed(1)}
          </text>
        </g>
      ))}
      {[-10, -6, 0, 5, 10].map((v) => (
        <text key={v} className="tick-x" x={x(v)} y={H - 12} textAnchor="middle">
          {v === 0 ? 'z = 0' : v < 0 ? `−${-v}` : v}
        </text>
      ))}
      <path className="curve-line glow" d={CURVE} stroke={`url(#${glow})`} />
      <path className="curve-line" d={CURVE} stroke={`url(#${glow})`} pathLength="1" />
      {typeof other === 'number' && <Dot z={other} tone="ghost" label={otherLabel} />}
      <Dot z={z} tone="main" label={label} />
    </svg>
  );
}
