import { useEffect, useRef } from 'react';
import { dot, glow, mix, rgba, ring, TAU, useCanvas } from '../lib/canvas.js';
import { Labels, short } from './stage.js';

// Segments as floating bodies: the area is the chosen number, a red pulse is an open alert.
export default function Bubbles({ rows, chosen, onPick, label }) {
  const bodies = useRef(new Map());
  const over = useRef(null);
  const hits = useRef([]);
  const [canvas, redraw] = useCanvas((ctx, { t, dt, w, h, pointer, still }) => {
    const total = rows.reduce((n, r) => n + Math.max(r.value, 0), 0) || 1;
    const room = w * h * 0.44;
    const now = new Map();
    rows.forEach((r, i) => {
      const old = bodies.current.get(r.key);
      const want = Math.min(Math.min(w, h) * 0.3, Math.max(13, Math.sqrt(((Math.max(r.value, 0) / total) * room) / Math.PI)));
      const turn = i * 2.4;
      const body = old || { x: w / 2 + Math.cos(turn) * w * 0.4, y: h / 2 + Math.sin(turn) * h * 0.4, vx: 0, vy: 0, r: 2 };
      body.r = still ? want : mix(body.r, want, 1 - Math.exp(-dt * 5));
      now.set(r.key, body);
    });
    bodies.current = now;
    const list = rows.map((r) => now.get(r.key));
    const rounds = still ? 400 : 7;
    for (let round = 0; round < rounds; round += 1) {
      list.forEach((a, i) => {
        a.vx += ((w / 2 - a.x) * 0.0002 + Math.sin(t * 0.7 + i * 1.9) * 0.004) * (h / w) * 1.4;
        a.vy += (h / 2 - a.y) * 0.0005 + Math.cos(t * 0.6 + i * 1.3) * 0.004;
        for (let j = i + 1; j < list.length; j += 1) {
          const b = list[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const need = a.r + b.r + 6;
          if (d >= need) continue;
          const push = ((need - d) / d) * 0.5;
          const share = b.r ** 2 / (a.r ** 2 + b.r ** 2);
          a.x -= dx * push * share;
          a.y -= dy * push * share;
          b.x += dx * push * (1 - share);
          b.y += dy * push * (1 - share);
        }
        if (pointer.inside && !still) {
          const dx = a.x - pointer.x;
          const dy = a.y - pointer.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d > a.r && d < a.r + 60) {
            a.vx += (dx / d) * 0.05;
            a.vy += (dy / d) * 0.05;
          }
        }
        a.vx *= 0.94;
        a.vy *= 0.94;
        a.x = Math.min(w - a.r - 4, Math.max(a.r + 4, a.x + a.vx));
        a.y = Math.min(h - a.r - 4, Math.max(a.r + 4, a.y + a.vy));
      });
    }
    over.current = pointer.inside ? find(pointer.x, pointer.y) : null;
    canvas.current.style.cursor = over.current ? 'pointer' : 'default';
    const names = new Labels(ctx, w, h);
    hits.current = rows.map((r) => ({ key: r.key, ...now.get(r.key) }));
    rows.forEach((r, i) => {
      const { x, y, r: size } = now.get(r.key);
      const on = chosen === r.key;
      const hot = on || over.current === r.key;
      glow(ctx, x, y, size * 1.65, r.color, hot ? 0.75 : 0.36);
      const skin = ctx.createRadialGradient(x - size * 0.35, y - size * 0.45, size * 0.1, x, y, size);
      skin.addColorStop(0, rgba(r.color, 0.75));
      skin.addColorStop(0.75, rgba(r.color, 0.26));
      skin.addColorStop(1, rgba(r.color, 0.5));
      dot(ctx, x, y, size, '#0b0d14');
      dot(ctx, x, y, size, skin);
      ring(ctx, x, y, size, on ? '#ffffff' : rgba(r.color, 0.9), on ? 2.6 : 1.3);
      const a = t * (0.35 + (i % 4) * 0.12);
      ring(ctx, x, y, size + 5, rgba(r.color, 0.8), 1.8, a, a + 1.1);
      ring(ctx, x, y, size + 5, rgba(r.color, 0.8), 1.8, a + Math.PI, a + Math.PI + 1.1);
      if (r.alerts) {
        const wave = (t * 0.6 + i * 0.2) % 1;
        ring(ctx, x, y, size + wave * 32, rgba('#ff2d46', 1 - wave), 2.4);
        const [bx, by] = [x + Math.cos(-0.8) * size, y + Math.sin(-0.8) * size];
        dot(ctx, bx, by, 10, '#e5182d');
        names.put(String(r.alerts), bx, by, { size: 13, weight: 700, color: '#ffffff', force: true });
      }
      if (size > 25 || hot) {
        const fits = Math.max(4, Math.floor(size / 4));
        const big = Math.min(19, Math.max(12, size * 0.24));
        names.put(short(r.name, hot && size <= 25 ? 30 : fits), x, y - big * 0.55, {
          size: big,
          weight: 660,
          color: '#ffffff',
          force: true,
        });
        names.put(r.shown, x, y + big * 0.75, { size: big * 0.88, weight: 540, color: '#e4e4e7', force: true });
      }
      if (i === 0 && !still) {
        const k = (t * 0.5) % 1;
        ring(ctx, x, y, size + 5 + k * 20, rgba('#ffffff', 0.25 * (1 - k)), 1, 0, TAU);
      }
    });
  });
  function find(x, y) {
    return hits.current.filter((b) => Math.hypot(b.x - x, b.y - y) <= b.r + 3).at(-1)?.key ?? null;
  }
  useEffect(() => {
    redraw();
  }, [rows, chosen, redraw]);
  return (
    <canvas
      ref={canvas}
      className="bubbles"
      role="img"
      aria-label={label}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const key = find(e.clientX - box.left, e.clientY - box.top);
        if (key) onPick(key);
      }}
    />
  );
}
