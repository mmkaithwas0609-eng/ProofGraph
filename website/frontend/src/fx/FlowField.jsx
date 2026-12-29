import { useMemo } from 'react';
import { colorOf } from '../components/SourceTag.jsx';
import { clamp, dice, dot, glow, mix, ring, rgba, TAU, useCanvas } from '../lib/canvas.js';

const smooth = (a, b, v) => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};

// The five steps as one moving stream: loose coloured records on the left, a few white customers on the right.
// Colours follow the real mix of record types. Some pairs are turned away at Match, as in the real counts.
export default function FlowField({ byType, step }) {
  const grains = useMemo(() => {
    const rand = dice(23);
    const types = Object.entries(byType);
    const all = types.reduce((n, [, c]) => n + c, 0);
    return Array.from({ length: 150 }, (_, i) => {
      let pick = ((i * 0.618034) % 1) * all;
      const type = (types.find(([, c]) => (pick -= c) < 0) || types[0])[0];
      return {
        c: colorOf(type),
        at: (i * 0.7548777) % 1,
        wild: rand(),
        lane: i % 10,
        size: 0.7 + rand() * 0.9,
        wob: rand() * TAU,
        lost: i % 11 === 5,
      };
    });
  }, [byType]);

  const [canvas] = useCanvas((ctx, { t, w, h }) => {
    const mid = h / 2;
    const gate = (i) => ((i + 0.0) / 5) * w + Math.min(26, w * 0.03);
    const p2 = gate(1) / w;
    const p3 = gate(2) / w;
    const p4 = gate(3) / w;
    const p5 = gate(4) / w;
    const spread = h * 0.4;
    const place = (g, k) => {
      const x = k * w;
      const loose = (g.wild - 0.5) * 2 * spread + Math.sin(t * 1.9 + g.wob + k * 22) * 13 * (1 - smooth(p2 - 0.03, p2 + 0.05, k));
      const lane = ((g.lane - 4.5) / 4.5) * spread * 0.86;
      const pair = (Math.floor(g.lane / 2) - 2) * spread * 0.4;
      const one = (Math.floor(g.lane / 4) - 1) * spread * 0.34;
      let y = mix(loose, lane, smooth(p2 - 0.05, p2 + 0.08, k));
      y = mix(y, pair, smooth(p3 - 0.02, p3 + 0.1, k));
      y = mix(y, one, smooth(p5 - 0.09, p5 + 0.03, k));
      return [x, mid + y];
    };
    // Portals
    for (let i = 0; i < 5; i += 1) {
      const x = gate(i);
      const on = i === step;
      const c = i < 4 ? ['#ff4655', '#ff9142', '#ffd166', '#ff86be'][i] : '#ffffff';
      const tall = h * (on ? 0.47 : 0.4);
      glow(ctx, x, mid, tall * 1.1, c, on ? 0.34 : 0.13);
      ctx.save();
      ctx.translate(x, mid);
      ctx.scale(0.2, 1);
      ring(ctx, 0, 0, tall, rgba(c, on ? 0.95 : 0.35), on ? 3 : 1.6);
      for (let k = 0; k < 3; k += 1) {
        const a = t * (on ? 1.9 : 0.8) + (k * TAU) / 3;
        ring(ctx, 0, 0, tall * 1.09, rgba(c, on ? 0.9 : 0.4), 3, a, a + 0.9);
      }
      ctx.restore();
    }
    const spots = grains.map((g) => {
      const k = (g.at + t * 0.045) % 1;
      const [x, y] = place(g, k);
      return { g, k, x, y };
    });
    // Links appear once records are matched.
    const joined = spots.filter((s) => s.k > p3 && !s.g.lost);
    for (let i = 0; i < joined.length; i += 1) {
      const a = joined[i];
      const b = joined.find(
        (o, j) => j > i && Math.floor(o.g.lane / 2) === Math.floor(a.g.lane / 2) && Math.hypot(o.x - a.x, o.y - a.y) < 46,
      );
      if (!b) continue;
      ctx.strokeStyle = rgba('#ff2d46', 0.5 * smooth(p3, p3 + 0.06, a.k));
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const { g, k, x, y } of spots) {
      if (g.lost && k > p3) {
        // Turned away: a different PAN, so it drops out of the stream.
        const fall = (k - p3) / 0.1;
        if (fall > 1) continue;
        ctx.globalAlpha = 1 - fall;
        const yy = y + fall * fall * h * 0.4;
        ctx.strokeStyle = '#ff4655';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x - 4, yy - 4);
        ctx.lineTo(x + 4, yy + 4);
        ctx.moveTo(x + 4, yy - 4);
        ctx.lineTo(x - 4, yy + 4);
        ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }
      const edge = clamp(k / 0.03) * clamp((1 - k) / 0.03);
      const white = smooth(p5 - 0.03, p5 + 0.02, k);
      const r = (1.7 + g.size) * (1 + white * 0.7);
      ctx.globalAlpha = edge;
      const back = place(g, Math.max(0, k - 0.014));
      ctx.strokeStyle = rgba(white > 0.5 ? '#ffffff' : g.c, 0.4);
      ctx.lineWidth = r;
      ctx.beginPath();
      ctx.moveTo(back[0], back[1]);
      ctx.lineTo(x, y);
      ctx.stroke();
      glow(ctx, x, y, r * 5, white > 0.5 ? '#ffffff' : g.c, 0.6);
      dot(ctx, x, y, r, white > 0.5 ? '#ffffff' : g.c);
      if (k > p4 && k < p5) ring(ctx, x, y, r + 4, rgba(g.c, 0.75), 1, t * 3 + g.wob, t * 3 + g.wob + 4);
      ctx.globalAlpha = 1;
    }
  });
  return <canvas ref={canvas} className="flow-field" aria-hidden="true" />;
}
