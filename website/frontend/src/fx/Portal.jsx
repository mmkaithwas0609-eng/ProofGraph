import { useRef } from 'react';
import { SOURCE_COLOR } from '../components/SourceTag.jsx';
import { clamp, dice, dot, glow, mix, rgba, ring, TAU, useCanvas } from '../lib/canvas.js';

const COLORS = Object.values(SOURCE_COLOR);
const rand = dice(11);
const ROWS = Array.from({ length: 90 }, (_, i) => ({ a: rand() * TAU, at: rand(), v: 0.6 + rand() * 0.8, c: COLORS[i % COLORS.length] }));

// The mouth of the upload box: rows spiral in. It spins up while a file is over it and while the engine works.
export default function Portal({ power }) {
  const speed = useRef(0.15);
  const turn = useRef(0);
  const [canvas] = useCanvas((ctx, { t, dt, w, h }) => {
    speed.current = mix(speed.current, power, 1 - Math.exp(-dt * 2.5));
    const s = speed.current;
    turn.current += dt * (0.25 + s * 2.4);
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) * 0.46;
    glow(ctx, cx, cy, r * (1.5 + s * 0.6), '#ff2d46', 0.2 + 0.35 * s);
    glow(ctx, cx, cy, r * 0.95, '#ae7bff', 0.14 + 0.3 * s);
    ['#ff4655', '#ff9142', '#ff86be', '#ae7bff', '#ffd166'].forEach((c, i) => {
      const wide = r * (0.62 + i * 0.115);
      const way = i % 2 ? -1 : 1;
      for (let k = 0; k < 3; k += 1) {
        const a = way * turn.current * (1.15 - i * 0.12) + (k * TAU) / 3 + i;
        ring(ctx, cx, cy, wide, rgba(c, 0.28 + 0.5 * s), 1.5 + s * 1.6, a, a + 0.55 + s * 0.75);
      }
    });
    for (const g of ROWS) {
      const k = (g.at + turn.current * 0.075 * g.v) % 1;
      const far = mix(Math.max(w, h) * 0.6, r * 0.3, k ** 0.8);
      const a = g.a + k * (2.2 + s * 2.6);
      const x = cx + Math.cos(a) * far;
      const y = cy + Math.sin(a) * far * 0.82;
      ctx.globalAlpha = clamp(k * 4) * clamp((1 - k) * 5) * (0.4 + 0.6 * s);
      glow(ctx, x, y, 9, g.c, 0.9);
      dot(ctx, x, y, 1.7, '#ffffff');
      ctx.globalAlpha = 1;
    }
    const wave = (t * (0.25 + s * 0.6)) % 1;
    ring(ctx, cx, cy, r * (0.5 + wave * 0.75), `rgba(255,255,255,${0.22 * (1 - wave)})`, 1.3);
  });
  return <canvas ref={canvas} className="portal" aria-hidden="true" />;
}
