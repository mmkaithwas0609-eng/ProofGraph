import { useEffect, useRef, useState } from 'react';
import { motionOK } from '../motion.js';
import { typeName } from '../format.js';
import { clamp, dot, ease, glow, rgba, ring, TAU, useCanvas } from '../lib/canvas.js';
import { colorOf } from './SourceTag.jsx';

const SPOTS = [
  [2, 6],
  [33, 1],
  [0, 28],
  [31, 21],
  [3, 50],
  [34, 42],
  [0, 72],
  [32, 64],
];
const STAY = 7200; // how long one customer is shown
const FUSE = 950; // how long its records take to fall into the profile

// The product in one picture: coloured fragments of one buyer run together into a single white profile.
// With several examples it plays them one after another: scatter, connect, fuse, next.
export default function Threads({ examples }) {
  const box = useRef(null);
  const card = useRef(null);
  const [now, setNow] = useState(0);
  const [fusing, setFusing] = useState(false);
  const flash = useRef(0);
  const began = useRef(null);
  const example = examples[now % examples.length];

  useEffect(() => {
    if (examples.length < 2 || !motionOK()) return undefined;
    let second;
    const first = setTimeout(() => {
      // Send every chip to the middle of the profile.
      const to = card.current.getBoundingClientRect();
      box.current.querySelectorAll('[data-thread]').forEach((chip) => {
        const r = chip.getBoundingClientRect();
        chip.style.setProperty('--dx', `${to.left + to.width / 2 - r.left - r.width / 2}px`);
        chip.style.setProperty('--dy', `${to.top + to.height / 2 - r.top - r.height / 2}px`);
      });
      setFusing(true);
      second = setTimeout(() => {
        flash.current = 1;
        began.current = null;
        setFusing(false);
        setNow((n) => n + 1);
      }, FUSE);
    }, STAY);
    return () => {
      clearTimeout(first);
      clearTimeout(second);
    };
  }, [now, examples.length]);

  const [canvas] = useCanvas((ctx, { t, dt, w, h, pointer, still }) => {
    const figure = box.current;
    if (!figure || !card.current) return;
    began.current ??= t;
    const age = still ? 9 : t - began.current;
    const area = canvas.current.getBoundingClientRect();
    const lean = pointer.inside && !still ? [(pointer.x / w - 0.5) * 2, (pointer.y / h - 0.5) * 2] : [0, 0];
    figure.style.setProperty('--px', lean[0].toFixed(3));
    figure.style.setProperty('--py', lean[1].toFixed(3));
    const target = card.current.getBoundingClientRect();
    const mid = [target.left - area.left + target.width / 2, target.top - area.top + target.height / 2];
    const stacked = target.top - area.top > area.height * 0.45;
    flash.current = Math.max(0, flash.current - dt * 1.1);
    const hit = flash.current;

    // Instrument rings behind the profile.
    const base = Math.max(target.width, target.height) * 0.62;
    glow(ctx, mid[0], mid[1], base * (2.3 + hit), '#ff2d46', 0.34 + hit * 0.4);
    glow(ctx, mid[0], mid[1], base * 1.6, '#ae7bff', 0.2);
    ['#ff4655', '#ff9142', '#ae7bff'].forEach((c, i) => {
      const r = base * (1.06 + i * 0.17);
      const a = t * (i % 2 ? -0.35 : 0.3) + i;
      ring(ctx, mid[0], mid[1], r, rgba(c, 0.15), 1);
      ring(ctx, mid[0], mid[1], r, rgba(c, 0.85), 2.4, a, a + 0.9 - i * 0.15);
      ring(ctx, mid[0], mid[1], r, rgba(c, 0.85), 2.4, a + Math.PI, a + Math.PI + 0.5);
    });
    for (let k = 0; k < 90; k += 1) {
      const a = (k / 90) * TAU + t * 0.05;
      const r = base * 1.52;
      const long = k % 5 ? 5 : 11;
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mid[0] + Math.cos(a) * r, mid[1] + Math.sin(a) * r);
      ctx.lineTo(mid[0] + Math.cos(a) * (r + long), mid[1] + Math.sin(a) * (r + long));
      ctx.stroke();
    }
    const wave = (t * 0.28) % 1;
    ring(ctx, mid[0], mid[1], base * (0.9 + wave), `rgba(255,255,255,${0.26 * (1 - wave)})`, 1.4);
    if (hit) ring(ctx, mid[0], mid[1], base * (0.8 + (1 - hit) * 2.4), `rgba(255,255,255,${hit})`, 5);

    [...figure.querySelectorAll('[data-thread]')].forEach((chip, i, all) => {
      const r = chip.getBoundingClientRect();
      if (!r.width) return;
      const from = stacked
        ? [r.left + r.width / 2 - area.left, r.bottom - area.top]
        : [r.right - area.left, r.top + r.height / 2 - area.top];
      const share = (i + 0.5) / all.length;
      const to = stacked
        ? [target.left - area.left + target.width * (0.15 + 0.7 * share), target.top - area.top + 4]
        : [target.left - area.left + 4, target.top - area.top + target.height * (0.12 + 0.76 * share)];
      const bend = stacked ? [0, (to[1] - from[1]) * 0.55] : [Math.max(60, (to[0] - from[0]) * 0.55), 0];
      const at = (k) => {
        const u = 1 - k;
        return [0, 1].map(
          (n) => u ** 3 * from[n] + 3 * u * u * k * (from[n] + bend[n]) + 3 * u * k * k * (to[n] - bend[n]) + k ** 3 * to[n],
        );
      };
      const color = chip.dataset.thread;
      const reach = ease((age - 0.45 - i * 0.09) / 0.8);
      if (reach <= 0) return;
      for (const [width, alpha] of [
        [6, 0.12],
        [1.6, 0.65],
      ]) {
        ctx.strokeStyle = rgba(color, alpha);
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let k = 0; k <= 26; k += 1) ctx[k ? 'lineTo' : 'moveTo'](...at((k / 26) * reach));
        ctx.stroke();
      }
      if (reach < 1) {
        const tip = at(reach);
        glow(ctx, tip[0], tip[1], 22, color, 1);
        return;
      }
      for (let n = 0; n < 4; n += 1) {
        const k = (t * 0.36 + n / 4 + i * 0.137) % 1;
        const [x, y] = at(k);
        const c = k > 0.84 ? '#ffffff' : color;
        ctx.globalAlpha = clamp(k * 6);
        glow(ctx, x, y, 11, c, 0.95);
        dot(ctx, x, y, 2.2, '#ffffff');
        ctx.globalAlpha = 1;
      }
    });
  });

  return (
    <figure className={`threads ${fusing ? 'is-fusing' : ''}`} ref={box}>
      <canvas ref={canvas} aria-hidden="true" />
      <ul key={now}>
        {example.raw.slice(0, SPOTS.length).map((r, i) => (
          <li
            key={r.record_id}
            data-thread={colorOf(r.type)}
            style={{ '--c': colorOf(r.type), '--x': `${SPOTS[i][0]}%`, '--y': `${SPOTS[i][1]}%`, '--i': i, '--deep': 6 + (i % 4) * 7 }}
          >
            <small>{typeName(r.type)}</small>
            {r.fields.company_name || r.fields.email || r.fields.gstin || r.record_id}
          </li>
        ))}
      </ul>
      <div className="one-profile" ref={card}>
        <span className="one-tick" aria-hidden="true">
          ✓
        </span>
        <p>One customer</p>
        <div key={now} className="one-swap">
          <strong>{example.name}</strong>
          <ul>
            {example.claims.slice(0, 3).map((c) => (
              <li key={`${c.fact}${c.value}`}>
                {c.fact}
                <b>{c.confidence > 0.995 ? '>0.99' : c.confidence.toFixed(2)}</b>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <figcaption>A real account from the synthetic demo data</figcaption>
    </figure>
  );
}
