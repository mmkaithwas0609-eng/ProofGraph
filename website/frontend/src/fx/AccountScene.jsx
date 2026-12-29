import { useEffect, useMemo, useRef, useState } from 'react';
import { colorOf } from '../components/SourceTag.jsx';
import { typeName } from '../format.js';
import { clamp, dot, ease, glow, mix, rgba, ring, TAU, useCanvas } from '../lib/canvas.js';
import { layout, Orbit } from '../lib/orbit.js';
import { dust, hoop, Labels, short } from './stage.js';
import { useOrbit } from './useOrbit.js';

const SIZE = { company: 34, record: 15, contact: 8, product: 10, pin: 9 };
const TINT = { contact: '#ff86be', product: '#ff9142', pin: '#ae7bff' };
const tint = (n) => (n.kind === 'record' ? colorOf(n.type) : TINT[n.kind] || '#ffffff');
const FLY = 0.9; // seconds one record takes to arrive
const GAP = 0.07;
const LINK = 0.55; // seconds one link takes to draw

// Points along an arc that bows away from the middle, so links wrap around the customer instead of crossing it.
function arc(a, b, bow) {
  const mid = [0, 1, 2].map((k) => (a[k] + b[k]) / 2);
  const out = Math.hypot(...mid) || 1;
  const far = (Math.hypot(...a) + Math.hypot(...b)) / 2;
  const top = mid.map((v) => (v / out) * mix(out, far * 1.16, bow));
  return Array.from({ length: 19 }, (_, i) => {
    const t = i / 18;
    const u = 1 - t;
    return [0, 1, 2].map((k) => u * u * a[k] + 2 * u * t * top[k] + t * t * b[k]);
  });
}

function trace(ctx, points, upTo = 1) {
  const last = Math.max(0, Math.min(1, upTo)) * (points.length - 1);
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i <= Math.floor(last); i += 1) ctx.lineTo(points[i][0], points[i][1]);
  const rest = last % 1;
  if (rest) {
    const p = points[Math.floor(last)];
    const q = points[Math.ceil(last)];
    ctx.lineTo(mix(p[0], q[0], rest), mix(p[1], q[1], rest));
  }
  ctx.stroke();
}
const along = (points, t) => {
  const k = clamp(t) * (points.length - 1);
  const p = points[Math.floor(k)];
  const q = points[Math.ceil(k)];
  return [0, 1, 2].map((n) => mix(p[n], q[n], k % 1));
};

function body(ctx, node, x, y, s, t, strong) {
  const color = tint(node);
  const r = SIZE[node.kind] * s;
  if (node.kind === 'record') {
    glow(ctx, x, y, r * (strong ? 4.2 : 3), color, strong ? 1 : 0.6);
    if (node.signal) {
      // A signal is hollow: it supports the account but never joins records.
      dot(ctx, x, y, r, '#0b0d14');
      ring(ctx, x, y, r, color, 2.2 * s, t * 0.8, t * 0.8 + TAU * 0.8);
      dot(ctx, x, y, r * 0.3, color);
      return;
    }
    const ball = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    ball.addColorStop(0, '#ffffff');
    ball.addColorStop(0.32, color);
    ball.addColorStop(1, rgba(color, 0.55));
    dot(ctx, x, y, r, ball);
    ring(ctx, x, y, r * 1.42, rgba(color, 0.55), 1.2, t * 1.4 + r, t * 1.4 + r + 1.9);
    ring(ctx, x, y, r * 1.42, rgba(color, 0.55), 1.2, t * 1.4 + r + Math.PI, t * 1.4 + r + Math.PI + 1.9);
    return;
  }
  glow(ctx, x, y, r * 2.6, color, strong ? 0.8 : 0.35);
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = rgba(color, 0.2);
  ctx.lineWidth = 1.5;
  if (node.kind === 'product') {
    // A turning cube.
    const turn = t * 0.9;
    const corner = (k, up) => [Math.cos(turn + (k * Math.PI) / 2) * r, Math.sin(turn + (k * Math.PI) / 2) * r * 0.38 + up * r * 0.72];
    ctx.beginPath();
    for (const up of [-1, 1]) {
      for (let k = 0; k <= 4; k += 1) ctx[k ? 'lineTo' : 'moveTo'](...corner(k, up));
    }
    for (let k = 0; k < 4; k += 1) {
      ctx.moveTo(...corner(k, -1));
      ctx.lineTo(...corner(k, 1));
    }
    ctx.stroke();
  } else if (node.kind === 'pin') {
    // A turning crystal.
    const w = Math.cos(t * 1.1) * r;
    ctx.beginPath();
    for (const side of [-r, w, r]) {
      ctx.moveTo(0, -r * 1.35);
      ctx.lineTo(side, 0);
      ctx.lineTo(0, r * 1.35);
    }
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, -r * 0.35, r * 0.45, 0, TAU);
    ctx.moveTo(r * 0.85, r * 0.9);
    ctx.arc(0, r * 0.9, r * 0.85, 0, Math.PI, true);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function core(ctx, x, y, s, t, beat) {
  const r = SIZE.company * s;
  glow(ctx, x, y, r * (4.6 + Math.sin(t * 1.7) * 0.35 + beat), '#ffffff', 0.55 + beat * 0.3);
  glow(ctx, x, y, r * 2.7, '#ff4655', 0.5);
  for (let k = 0; k < 3; k += 1) {
    const wave = (t * 0.32 + k / 3) % 1;
    ring(ctx, x, y, r * (1 + wave * 2.6), `rgba(255,255,255,${0.32 * (1 - wave)})`, 1.4);
  }
  const face = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
  face.addColorStop(0, '#ffffff');
  face.addColorStop(0.7, '#f4f4f5');
  face.addColorStop(1, '#ffc9cf');
  dot(ctx, x, y, r * (1 + beat * 0.08), face);
  const arcs = ['#ff4655', '#ff9142', '#ffd166', '#ff86be', '#ae7bff'];
  arcs.forEach((c, i) => {
    const a = t * 0.7 + (i / arcs.length) * TAU;
    ring(ctx, x, y, r * 1.24, c, 3 * s, a, a + 0.85);
  });
  ctx.strokeStyle = '#e5182d';
  ctx.lineWidth = r * 0.17;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.38, y + r * 0.02);
  ctx.lineTo(x - r * 0.1, y + r * 0.31);
  ctx.lineTo(x + r * 0.42, y - r * 0.3);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

// One customer in 3D. Records fly in, the evidence draws itself link by link, then everything stays alive.
export default function AccountScene({ graph, picked, hovered, onPick, onStep, tools, label }) {
  const [camera] = useState(() => new Orbit({ yaw: 0.4, pitch: 0.3, zoom: 1.02 }));
  const places = useMemo(() => layout(graph.nodes, graph.edges), [graph]);
  const scene = useMemo(() => {
    const joins = graph.edges.filter((e) => e.kind === 'match');
    const edges = graph.edges.map((e, order) => {
      const [a, b] = [places.get(e.from), places.get(e.to)];
      return { e, id: `${e.from}|${e.to}|${e.kind}`, path: arc(a, b, e.kind === 'match' ? 1 : 0.35), turn: joins.indexOf(e), order };
    });
    return { edges, joins };
  }, [graph, places]);
  const clock = useRef({ start: null, step: -1, hits: [], lines: [] });
  const spot = useRef(null);

  useEffect(() => {
    clock.current.start = null; // a new graph plays from the beginning
    clock.current.step = -1;
  }, [graph.account_id]);

  const [canvas, redraw] = useCanvas((ctx, { t, dt, w, h, pointer, still }) => {
    const now = clock.current;
    now.start ??= still ? -100 : t;
    const age = t - now.start;
    const small = w < 620;
    camera.frame(w / 2, h / 2 + (small ? 0 : 6), Math.min(w / 800, h / 640) * (small ? 1.12 : 1));
    camera.resting = pointer.inside || Boolean(picked);
    if (still && camera.aim) {
      Object.assign(camera, camera.aim, { aim: null });
    }
    if (still) camera.zoom = camera.wantZoom;
    camera.step(dt);

    const arrive = graph.nodes.length * GAP + FLY;
    const joined = Math.floor((age - arrive) / LINK);
    const step = clamp(joined, -1, scene.joins.length);
    if (step !== now.step) {
      now.step = step;
      onStep?.(step);
    }

    const near = new Set();
    const focus = picked?.node || null;
    if (focus) {
      near.add(focus);
      graph.edges.forEach((e) => (e.from === focus || e.to === focus) && near.add(e.from).add(e.to));
    } else if (picked?.edge) near.add(picked.edge.from).add(picked.edge.to);
    const over = hovered || spot.current?.id;

    dust(ctx, camera, t);
    hoop(ctx, camera, 200, 0.1, 0.12, '#ff4655', t, { ticks: 60, alpha: 0.32 });
    hoop(ctx, camera, 262, 1.1, -0.5, '#ae7bff', t, { alpha: 0.2, speed: -0.3 });
    hoop(ctx, camera, 330, -0.7, 0.35, '#ff9142', t, { alpha: 0.15, speed: 0.22 });

    const seen = new Map();
    graph.nodes.forEach((n, i) => {
      const p = places.get(n.id);
      const come = n.kind === 'company' ? ease(age / 0.7) : ease((age - i * GAP) / FLY);
      const far = 1 + (1 - come) * 2.4;
      const spin = (1 - come) * 1.6;
      const x = (p[0] * Math.cos(spin) - p[2] * Math.sin(spin)) * far;
      const z = (p[0] * Math.sin(spin) + p[2] * Math.cos(spin)) * far;
      const sway = still ? 0 : Math.sin(t * 0.9 + i * 1.7) * 3.5;
      seen.set(n.id, { n, come, v: camera.see(x, p[1] * far + sway, z) });
    });

    // Everything is painted from back to front.
    const queue = [];
    now.lines = [];
    for (const { e, id, path, turn, order } of scene.edges) {
      const [a, b] = [seen.get(e.from), seen.get(e.to)];
      const match = e.kind === 'match';
      const grown = match ? ease((age - arrive - turn * LINK) / LINK) : Math.min(a.come, b.come) ** 6;
      if (grown <= 0) continue;
      const pts = path.map((p) => camera.see(...p));
      pts[0] = a.v;
      pts[pts.length - 1] = b.v;
      if (match) now.lines.push({ id, edge: e, pts });
      queue.push([
        (a.v[3] + b.v[3]) / 2 - 40,
        () => {
          const lit = over === id || picked?.id === id || (focus && (e.from === focus || e.to === focus));
          const dim = near.size && !lit ? 0.22 : 1;
          const front = 0.45 + 0.55 * clamp((a.v[3] + b.v[3]) / 800 + 0.5);
          if (!match) {
            const c = tint(e.kind === 'member' || e.kind === 'signal' ? a.n : b.n);
            ctx.strokeStyle = rgba(c, (lit ? 0.75 : 0.2) * dim * grown * front);
            ctx.lineWidth = lit ? 1.6 : 1;
            if (e.kind === 'signal') ctx.setLineDash([3, 6]);
            trace(ctx, pts);
            ctx.setLineDash([]);
            if (e.kind === 'member' && age > arrive) {
              const flow = (t * 0.28 + order * 0.37) % 1;
              const p = along(pts, flow);
              ctx.globalAlpha = dim * front;
              glow(ctx, p[0], p[1], 7, c, 0.8);
              dot(ctx, p[0], p[1], 1.5, '#ffffff');
              ctx.globalAlpha = 1;
            }
            return;
          }
          ctx.globalAlpha = dim * front;
          ctx.lineCap = 'round';
          ctx.strokeStyle = rgba('#ff2d46', lit ? 0.42 : 0.2);
          ctx.lineWidth = lit ? 13 : 9;
          trace(ctx, pts, grown);
          ctx.strokeStyle = lit ? '#ff9aa5' : '#ff2d46';
          ctx.lineWidth = lit ? 3.4 : 2.4;
          trace(ctx, pts, grown);
          ctx.lineCap = 'butt';
          if (grown < 1) {
            const tip = along(pts, grown);
            glow(ctx, tip[0], tip[1], 30, '#ffd166', 1);
            dot(ctx, tip[0], tip[1], 3, '#ffffff');
          } else {
            for (const k of [0, 0.5]) {
              const p = along(pts, (t * 0.42 + k + turn * 0.23) % 1);
              glow(ctx, p[0], p[1], 15, '#ff4655', 1);
              dot(ctx, p[0], p[1], 2.4, '#ffffff');
            }
          }
          ctx.globalAlpha = 1;
        },
      ]);
    }
    const beat = Math.max(0, 1 - ((age - arrive) % LINK) / 0.3) * (step >= 0 && step < scene.joins.length ? 1 : 0);
    for (const { n, come, v } of seen.values()) {
      queue.push([
        v[3],
        () => {
          const strong = over === n.id || focus === n.id;
          ctx.globalAlpha = clamp(come * 1.4) * (near.size && !near.has(n.id) && n.kind !== 'company' ? 0.25 : 1);
          if (n.kind === 'company') core(ctx, v[0], v[1], v[2] * (0.4 + 0.6 * come), t, beat);
          else body(ctx, n, v[0], v[1], v[2] * (strong ? 1.28 : 1), t, strong);
          if (strong && n.kind !== 'company') {
            const r = SIZE[n.kind] * v[2] * 2.3;
            for (let k = 0; k < 4; k += 1) ring(ctx, v[0], v[1], r, '#ffffff', 1.6, t * 0.9 + (k * TAU) / 4, t * 0.9 + (k * TAU) / 4 + 0.6);
          }
          ctx.globalAlpha = 1;
        },
      ]);
    }
    queue.sort((a, b) => a[0] - b[0]).forEach(([, paint]) => paint());

    // Where a joining link lands, a ring runs outwards.
    scene.edges.forEach(({ e, turn }) => {
      if (turn < 0) return;
      const since = age - arrive - (turn + 1) * LINK;
      if (since < 0 || since > 0.8) return;
      const v = seen.get(e.to).v;
      ring(ctx, v[0], v[1], 14 + since * 90, `rgba(255,209,102,${1 - since / 0.8})`, 2.5);
    });

    // Labels: the customer first, then whatever is in focus, then the nearest.
    const names = new Labels(ctx, w, h);
    const middle = seen.get(graph.nodes[0].id).v;
    names.block(middle[0], middle[1], SIZE.company * 2.2 * middle[2], SIZE.company * 2.2 * middle[2]);
    names.put(short(graph.name, small ? 26 : 44), middle[0], middle[1] + SIZE.company * middle[2] + 24, {
      size: small ? 15 : 19,
      weight: 720,
      color: '#ffffff',
      force: true,
    });
    if (age > arrive * 0.8) {
      now.lines.forEach(({ id, edge, pts }) => {
        const lit = over === id || picked?.id === id;
        if (!lit && (near.size || small)) return;
        const p = along(pts, 0.5);
        names.put(`${edge.label.replace('Same ', '').replace('exact cleaned ', '')}, ${edge.points} pts`, p[0], p[1], {
          size: 12.5,
          chip: lit ? '#ffffff' : 'rgba(255,45,70,0.7)',
          color: lit ? '#ffffff' : '#ffc4ca',
          force: lit,
        });
      });
      [...seen.values()]
        .filter(({ n }) => n.kind !== 'company')
        .sort((a, b) => (near.has(b.n.id) || over === b.n.id) - (near.has(a.n.id) || over === a.n.id) || b.v[3] - a.v[3])
        .forEach(({ n, v }) => {
          const strong = over === n.id || near.has(n.id);
          if (!strong && (near.size || small || v[3] < -90)) return;
          names.put(short(n.label || typeName(n.type), 24), v[0], v[1] + SIZE[n.kind] * v[2] + 15, {
            size: strong ? 14 : 12.5,
            weight: strong ? 660 : 500,
            color: strong ? '#ffffff' : n.kind === 'record' ? '#e4e4e7' : '#b4b4bd',
            alpha: strong ? 1 : clamp(0.45 + v[3] / 420),
            force: over === n.id,
          });
        });
    }
    now.hits = [...seen.values()].map(({ n, v }) => ({ id: n.id, x: v[0], y: v[1], r: SIZE[n.kind] * v[2] + 9, depth: v[3] }));
    spot.current = pointer.inside && !camera.held ? find(pointer.x, pointer.y) : null;
  });

  function find(x, y) {
    const { hits, lines } = clock.current;
    const node = hits.filter((n) => Math.hypot(n.x - x, n.y - y) < n.r).sort((a, b) => b.depth - a.depth)[0];
    if (node) return { id: node.id, node: node.id };
    for (const { id, edge, pts } of lines) {
      if (pts.some((p, i) => i && Math.hypot((p[0] + pts[i - 1][0]) / 2 - x, (p[1] + pts[i - 1][1]) / 2 - y) < 10)) return { id, edge };
    }
    return null;
  }

  useOrbit(canvas, camera, { find, onPick, redraw });
  useEffect(() => {
    // Bring whatever was picked, here or in the list, round to the front.
    const id = picked?.node || picked?.edge?.from;
    const p = id && places.get(id);
    if (p && Math.hypot(...p) > 1) camera.face(p, picked.edge ? 0.25 : 0.5);
    else camera.aim = null;
    redraw();
  }, [picked, hovered, places, camera, redraw]);
  if (tools) {
    tools.current = {
      zoom: (f) => {
        camera.zoomBy(f);
        redraw();
      },
      replay: () => {
        clock.current.start = null;
        clock.current.step = -1;
        camera.aim = null;
      },
    };
  }
  return <canvas ref={canvas} className="space" tabIndex={0} role="img" aria-label={label} />;
}
