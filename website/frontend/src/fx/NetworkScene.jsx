import { useMemo, useRef, useState } from 'react';
import { colorOf } from '../components/SourceTag.jsx';
import { clamp, dot, ease, glow, mix, rgba, ring, TAU, useCanvas } from '../lib/canvas.js';
import { motionOK } from '../motion.js';
import { layoutNetwork, Orbit } from '../lib/orbit.js';
import { dust, hoop, Labels, short } from './stage.js';
import { useOrbit } from './useOrbit.js';

// Every customer at once. Each white point is an account; the coloured dots circling it are its records.
export default function NetworkScene({ data, onOpen, calm = false, tools, label }) {
  const [camera] = useState(() => new Orbit({ yaw: 0.2, pitch: 0.24, zoom: 1, spin: calm ? 0.09 : 0.075 }));
  const scene = useMemo(() => {
    const { places, middles } = layoutNetwork(data.accounts);
    const index = new Map(data.accounts.map((a, i) => [a.account_id, i]));
    const top = Math.max(1, ...data.accounts.map((a) => a.value_inr));
    return {
      places,
      cities: [...middles],
      sizes: data.accounts.map((a) => 2.3 + 3.4 * Math.sqrt(a.value_inr / top)),
      links: data.links.map((l) => [index.get(l.from), index.get(l.to)]).filter(([a, b]) => a !== undefined && b !== undefined),
    };
  }, [data]);
  const live = useRef({ start: null, seen: [], over: null, dive: null });

  const [canvas, redraw] = useCanvas(
    (ctx, { t, dt, w, h, pointer, still }) => {
      const now = live.current;
      now.start ??= still ? -100 : t;
      const age = t - now.start;
      const small = w < 620;
      camera.frame(w / 2, h / 2, Math.max(w / 1120, h / 700) * (calm ? 0.86 : small ? 0.62 : 0.78));
      camera.resting = pointer.inside;
      if (still) camera.zoom = camera.wantZoom;
      camera.step(dt);
      dust(ctx, camera, t);
      hoop(ctx, camera, 470, 0.05, 0.1, '#ff4655', t, { alpha: 0.24, ticks: calm ? 0 : 90, speed: 0.2, squash: 0.6 });
      hoop(ctx, camera, 540, 0.9, -0.3, '#ae7bff', t, { alpha: 0.15, speed: -0.14, squash: 0.6 });

      const open = ease(age / 1.9);
      now.seen = scene.places.map((p, i) => {
        const come = ease((age - (i % 40) * 0.025) / 1.6);
        const twist = (1 - come) * 2.2;
        const x = (p[0] * Math.cos(twist) - p[2] * Math.sin(twist)) * come;
        const z = (p[0] * Math.sin(twist) + p[2] * Math.cos(twist)) * come;
        return camera.see(x, p[1] * come, z);
      });
      const shade = (depth) => clamp(0.28 + (depth + 420) / 900);

      // Faint threads tie each account to its city.
      const middles = scene.cities.map(([city, m]) => [city, camera.see(m[0] * open, m[1] * open, m[2] * open)]);
      const where = new Map(middles);
      data.accounts.forEach((a, i) => {
        const [x, y, , depth] = now.seen[i];
        const m = where.get(a.district);
        ctx.strokeStyle = `rgba(255,255,255,${0.11 * shade(depth) * open})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(m[0], m[1]);
        ctx.lineTo(x, y);
        ctx.stroke();
      });

      // Pairs waiting for a person.
      scene.links.forEach(([a, b], i) => {
        const [p, q] = [now.seen[a], now.seen[b]];
        const alpha = shade((p[3] + q[3]) / 2) * open;
        const lift = Math.hypot(p[0] - q[0], p[1] - q[1]) * 0.22 + 14;
        const mx = (p[0] + q[0]) / 2;
        const my = (p[1] + q[1]) / 2 - lift;
        ctx.strokeStyle = rgba('#ffd166', 0.75 * alpha);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -t * 16;
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        ctx.quadraticCurveTo(mx, my, q[0], q[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        const k = (t * 0.35 + i * 0.31) % 1;
        const gx = mix(mix(p[0], mx, k), mix(mx, q[0], k), k);
        const gy = mix(mix(p[1], my, k), mix(my, q[1], k), k);
        glow(ctx, gx, gy, 12, '#ffd166', alpha);
      });

      const order = data.accounts.map((_, i) => i).sort((a, b) => now.seen[a][3] - now.seen[b][3]);
      const tilt = Math.sin(t * 0.25) * 0.25;
      for (const i of order) {
        const a = data.accounts[i];
        const [x, y, s, depth] = now.seen[i];
        const near = shade(depth);
        const over = now.over === i;
        const r = scene.sizes[i] * s * (over ? 1.5 : 1);
        ctx.globalAlpha = near * open;
        const main = colorOf(a.types[0]);
        glow(ctx, x, y, r * (over ? 7.5 : 5.4), a.alert ? '#ff2d46' : main, a.alert ? 1 : 0.72);
        dot(ctx, x, y, r, '#ffffff');
        const n = a.types.length;
        const wide = r + (6 + Math.min(n, 12) * 0.75) * s;
        ctx.strokeStyle = `rgba(255,255,255,${over ? 0.5 : 0.12})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(x, y, wide, wide * 0.46, tilt + i, 0, TAU);
        ctx.stroke();
        const [c, sn] = [Math.cos(tilt + i), Math.sin(tilt + i)];
        for (let k = 0; k < n; k += 1) {
          const turn = t * (0.5 + (i % 5) * 0.09) * (i % 2 ? 1 : -1) + (k / n) * TAU;
          const ex = Math.cos(turn) * wide;
          const ey = Math.sin(turn) * wide * 0.46;
          dot(ctx, x + ex * c - ey * sn, y + ex * sn + ey * c, (over ? 2.7 : 1.75) * s, colorOf(a.types[k]));
        }
        if (a.alert) {
          for (const k of [0, 0.5]) {
            const wave = (t * 0.7 + k) % 1;
            ring(ctx, x, y, r + wave * 34 * s, `rgba(255,45,70,${0.9 * (1 - wave)})`, 2);
          }
        }
        ctx.globalAlpha = 1;
      }

      // A sweep of light passes over the whole network.
      const sweep = ((t * 0.09) % 1.3) * w * 1.1 - w * 0.05;
      const beam = ctx.createLinearGradient(sweep - 150, 0, sweep + 60, 0);
      beam.addColorStop(0, 'rgba(255,45,70,0)');
      beam.addColorStop(0.7, 'rgba(255,45,70,0.08)');
      beam.addColorStop(1, 'rgba(255,45,70,0)');
      ctx.fillStyle = beam;
      ctx.fillRect(sweep - 150, 0, 210, h);

      const names = new Labels(ctx, w, h);
      if (now.over !== null && now.seen[now.over]) {
        const a = data.accounts[now.over];
        const [x, y, s] = now.seen[now.over];
        names.put(`${short(a.name, 38)}, ${a.types.length} records`, x, y - scene.sizes[now.over] * s - 30, {
          size: 14,
          weight: 660,
          chip: '#ffffff',
          color: '#ffffff',
          force: true,
        });
      }
      data.accounts.forEach((a, i) => {
        if (!a.alert || calm) return;
        const [x, y, s, depth] = now.seen[i];
        if (depth > -160) names.put(short(a.name, 26), x, y + 26 * s, { size: 13, weight: 660, color: '#ff9aa5', alpha: open });
      });
      middles
        .sort((a, b) => b[1][3] - a[1][3])
        .slice(0, small ? 5 : calm ? 8 : 12)
        .forEach(([city, m]) => {
          if (m[3] > -40) names.put(city, m[0], m[1] - 48 * m[2], { size: 12.5, color: '#b4b4bd', alpha: clamp((m[3] + 60) / 200) * open });
        });
      now.over = pointer.inside && !camera.held ? find(pointer.x, pointer.y) : null;

      if (now.dive) {
        // Falling into the account that was clicked.
        now.dive.at ??= t;
        const k = clamp((t - now.dive.at) / 0.62);
        const [x, y] = now.seen[now.dive.i];
        glow(ctx, mix(x, w / 2, k), mix(y, h / 2, k), 30 + ease(k) * Math.max(w, h) * 1.1, '#ffffff', 0.35 + 0.65 * k);
        if (k >= 1) {
          const target = data.accounts[now.dive.i];
          now.dive = null;
          onOpen(target.account_id);
        }
      }
    },
    { fps: calm ? 40 : 60 },
  );

  function find(x, y) {
    let best = null;
    let gap = 24;
    live.current.seen.forEach((p, i) => {
      const d = Math.hypot(p[0] - x, p[1] - y) - (p[3] + 400) * 0.008;
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    return best;
  }
  useOrbit(canvas, camera, {
    find: (x, y) => (find(x, y) === null ? null : { i: find(x, y) }),
    redraw,
    onPick: (hit) => {
      if (!hit) return;
      camera.wantZoom = 1.6;
      dive(hit.i);
    },
  });
  function dive(i) {
    if (!motionOK()) {
      onOpen(data.accounts[i].account_id);
      return;
    }
    live.current.dive = { i, at: null };
  }
  if (tools) {
    tools.current = {
      zoom: (f) => {
        camera.zoomBy(f);
        redraw();
      },
      replay: () => {
        live.current.start = null;
      },
    };
  }
  return <canvas ref={canvas} className="space" tabIndex={0} role="img" aria-label={label} />;
}
