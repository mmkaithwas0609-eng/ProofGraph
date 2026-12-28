import { useCountUp } from '../motion.js';

const TICKS = 61;
const START = -135;
const SWEEP = 270;
const hue = (k) => (k < 0.33 ? '#ff2d46' : k < 0.6 ? '#ff9142' : k < 0.85 ? '#ffd166' : '#14f1c7');
const at = (k, r) => {
  const a = ((START + SWEEP * k - 90) * Math.PI) / 180;
  return [100 + Math.cos(a) * r, 100 + Math.sin(a) * r];
};

// A lit instrument dial from 0 to 1, with marks at the given limits.
export default function Dial({ value, marks = [], children }) {
  const shown = useCountUp(value, 700);
  const [x, y] = at(shown, 82);
  return (
    <div className="dial">
      <svg viewBox="0 0 200 184" aria-hidden="true">
        <circle className="dial-orbit" cx="100" cy="100" r="66" />
        <circle className="dial-orbit back" cx="100" cy="100" r="60" />
        {Array.from({ length: TICKS }, (_, i) => {
          const k = i / (TICKS - 1);
          const [x1, y1] = at(k, 76);
          const [x2, y2] = at(k, i % 5 ? 87 : 91);
          const on = k <= shown + 0.001;
          return (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={on ? hue(k) : 'rgb(255 255 255 / 0.13)'} className={on ? 'on' : ''} />
          );
        })}
        {marks.map((m) => {
          const [tx, ty] = at(m, 97);
          const [a, b] = at(m, 93);
          const [c, d] = at(m, 72);
          return (
            <g key={m} className="dial-mark">
              <line x1={a} y1={b} x2={c} y2={d} />
              <text x={tx} y={ty + 3} textAnchor={m > 0.5 ? 'start' : 'middle'}>
                {m.toFixed(2)}
              </text>
            </g>
          );
        })}
        <circle className="dial-tip" cx={x} cy={y} r="5" fill={hue(shown)} />
      </svg>
      <div className="dial-mid">{children}</div>
    </div>
  );
}
