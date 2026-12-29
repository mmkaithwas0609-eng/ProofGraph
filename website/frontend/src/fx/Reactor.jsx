import { useRef } from 'react';
import { clamp, dice, dot, ease, glow, mix, rgba, ring, TAU, useCanvas } from '../lib/canvas.js';

const TONE = { merge: '#14f1c7', review: '#ffd166', blocked: '#ff4655', separate: '#a1a1aa', signal: '#ae7bff' };
const SIGN = { merge: '=', review: '?', blocked: '≠', separate: '≠', signal: '+' };
const rand = dice(5);
const BITS = Array.from({ length: 44 }, (_, i) => ({ side: i % 2, at: rand(), y: (rand() - 0.5) * 2, v: 0.35 + rand() * 0.45 }));

// Where two records meet. Agreement pulls both streams into one light; a different PAN is a wall they hit.
export default function Reactor({ verdict, p, left, right, id }) {
  const last = useRef({ id: null, verdict: null, at: 0 });
  const [canvas] = useCanvas((ctx, { t, w, h }) => {
    if (last.current.id !== id || last.current.verdict !== verdict) last.current = { id, verdict, at: t };
    const since = t - last.current.at;
    const c = TONE[verdict];
    const cx = w / 2;
    const cy = h / 2;
    const flat = h < 130; // on a phone the records sit above and below
    const core = Math.min(w, h, 120) * 0.21;
    const shake = verdict === 'blocked' ? Math.sin(t * 40) * Math.max(0, 0.5 - (since % 2.4)) * 5 : 0;
    BITS.forEach((b) => {
      const k = (b.at + t * b.v * 0.55) % 1;
      const color = b.side ? right : left;
      const from = b.side ? w : 0;
      let x;
      let y = cy + b.y * h * 0.32 * (1 - k * 0.85);
      let alpha = Math.min(1, k * 5);
      if (verdict === 'merge') x = mix(from, cx, ease(k));
      else if (verdict === 'blocked') {
        const wall = cx + (b.side ? 13 : -13);
        x = k < 0.55 ? mix(from, wall, k / 0.55) : mix(wall, from, (k - 0.55) / 0.75);
        if (k > 0.55) {
          alpha *= 1 - (k - 0.55) / 0.45;
          y += (k - 0.55) * b.y * h * 0.8;
        }
      } else {
        const stop = verdict === 'review' ? 0.8 : 0.45;
        x = mix(from, cx, ease(k) * stop);
        alpha *= 1 - k;
      }
      ctx.globalAlpha = clamp(alpha);
      glow(ctx, x, y, 11, color, 0.9);
      dot(ctx, x, y, 1.9, '#ffffff');
      ctx.globalAlpha = 1;
    });
    if (verdict === 'blocked') {
      const wall = ctx.createLinearGradient(0, 0, 0, h);
      wall.addColorStop(0, 'rgba(255,70,85,0)');
      wall.addColorStop(0.5, 'rgba(255,70,85,0.95)');
      wall.addColorStop(1, 'rgba(255,70,85,0)');
      ctx.fillStyle = wall;
      ctx.fillRect(cx - 1.5 + shake, 0, 3, h);
    }
    const lively = verdict === 'merge' ? 1 : verdict === 'review' ? 0.6 + 0.4 * Math.sin(t * 9) * Math.sin(t * 3.1) : 0.6;
    glow(ctx, cx + shake, cy, core * (3.1 + 0.4 * Math.sin(t * 2.4)), c, 0.75 * lively);
    dot(ctx, cx + shake, cy, core, '#0c0e15');
    ring(ctx, cx + shake, cy, core, c, 2.2);
    // The outer arc is the probability itself.
    ring(ctx, cx + shake, cy, core * 1.36, rgba(c, 0.2), 4);
    ring(ctx, cx + shake, cy, core * 1.36, c, 4, -TAU / 4, -TAU / 4 + TAU * clamp(p) * ease(since / 0.9));
    if (!flat) {
      for (let k = 0; k < 3; k += 1) {
        const a = t * (verdict === 'merge' ? 1.6 : 0.6) + (k * TAU) / 3;
        ring(ctx, cx + shake, cy, core * 1.72, rgba(c, 0.6), 1.6, a, a + 0.8);
      }
    }
    if (since < 1) ring(ctx, cx, cy, core + since * w * 0.7, rgba(c, 1 - since), 3);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${core * 1.15}px 'Anek Latin Variable', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(SIGN[verdict], cx + shake, cy + core * 0.08);
  });
  return <canvas ref={canvas} className="reactor" aria-hidden="true" />;
}
