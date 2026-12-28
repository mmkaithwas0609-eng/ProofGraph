import { clamp, dice } from './canvas.js';

// A small 3D camera: it turns around the middle of the scene and keeps gliding when let go.
export class Orbit {
  constructor({ yaw = 0.5, pitch = 0.32, zoom = 1, spin = 0.12 } = {}) {
    Object.assign(this, { yaw, pitch, zoom, spin, pushX: 0, pushY: 0, aim: null, wantZoom: zoom, held: false, resting: false });
    this.cx = 0;
    this.cy = 0;
    this.unit = 1;
  }

  // unit: how many pixels one scene unit covers in the middle of the picture.
  frame(cx, cy, unit) {
    this.cx = cx;
    this.cy = cy;
    this.unit = unit;
  }

  step(dt) {
    if (this.aim && !this.held) {
      const near = 1 - Math.exp(-dt * 4);
      const turn = ((this.aim.yaw - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += turn * near;
      this.pitch += (this.aim.pitch - this.pitch) * near;
    } else if (!this.held) {
      this.yaw += (this.resting ? this.spin * 0.25 : this.spin) * dt + this.pushX;
      this.pitch = clamp(this.pitch + this.pushY, -1.25, 1.25);
      const drag = Math.exp(-dt * 3.2);
      this.pushX *= drag;
      this.pushY *= drag;
    }
    this.zoom += (this.wantZoom - this.zoom) * (1 - Math.exp(-dt * 6));
    this.ready();
  }

  ready() {
    this.sy = Math.sin(this.yaw);
    this.cyaw = Math.cos(this.yaw);
    this.sp = Math.sin(this.pitch);
    this.cp = Math.cos(this.pitch);
  }

  // Scene point -> [screen x, screen y, scale, depth]. Larger depth is nearer to the viewer.
  see(x, y, z) {
    const x1 = x * this.cyaw + z * this.sy;
    const z1 = -x * this.sy + z * this.cyaw;
    const y1 = y * this.cp - z1 * this.sp;
    const z2 = y * this.sp + z1 * this.cp;
    const s = (1100 / Math.max(260, 1100 - z2)) * this.zoom;
    return [this.cx + x1 * s * this.unit, this.cy + y1 * s * this.unit, s * this.unit, z2];
  }

  drag(dx, dy) {
    this.aim = null;
    this.pushX = dx * 0.0055;
    this.pushY = dy * 0.0042;
    this.yaw += this.pushX;
    this.pitch = clamp(this.pitch + this.pushY, -1.25, 1.25);
  }

  // Turn so this point comes to the front, a little to one side so it does not cover the middle.
  face([x, y, z], side = 0.55) {
    this.aim = { yaw: Math.atan2(-x, z) + side, pitch: clamp(Math.atan2(y, Math.hypot(x, z)) + 0.16, -0.95, 0.95) };
  }

  zoomBy(factor) {
    this.wantZoom = clamp(this.wantZoom * factor, 0.55, 2.8);
  }
}

// Evenly spread points on a ball.
export function onBall(i, n) {
  const y = 1 - ((i + 0.5) / n) * 2;
  const r = Math.sqrt(1 - y * y);
  const turn = i * 2.399963;
  return [Math.cos(turn) * r, y, Math.sin(turn) * r];
}

const SHELL = { company: 0, record: 200, signal: 262, contact: 322, product: 322, pin: 322 };

// Where each node of one account sits: records on an inner ball, details on an outer one,
// linked things near each other. Worked out once, then only the camera moves.
export function layout(nodes, edges) {
  const rand = dice(nodes.length * 97 + edges.length);
  const at = new Map();
  nodes.forEach((n, i) => {
    const r = SHELL[n.signal ? 'signal' : n.kind] ?? 300;
    const [x, y, z] = onBall(i, nodes.length);
    at.set(n.id, { p: [x * r + rand() * 8, y * r + rand() * 8, z * r + rand() * 8], r });
  });
  const list = [...at.values()].filter((a) => a.r);
  const near = edges.filter((e) => e.kind !== 'member' && e.kind !== 'signal').map((e) => [at.get(e.from), at.get(e.to)]);
  for (let round = 0; round < 220; round += 1) {
    const heat = 1 - round / 220;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i].p;
        const b = list[j].p;
        const d = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        const d2 = Math.max(400, d[0] ** 2 + d[1] ** 2 + d[2] ** 2);
        const push = (9000 / d2 / Math.sqrt(d2)) * 14 * heat;
        for (let k = 0; k < 3; k += 1) {
          a[k] += d[k] * push;
          b[k] -= d[k] * push;
        }
      }
    }
    for (const [a, b] of near) {
      if (!a || !b) continue;
      for (let k = 0; k < 3; k += 1) {
        const pull = (b.p[k] - a.p[k]) * 0.035 * heat;
        a.p[k] += pull;
        b.p[k] -= pull;
      }
    }
    for (const n of list) {
      const long = Math.hypot(...n.p) || 1;
      for (let k = 0; k < 3; k += 1) n.p[k] *= n.r / long;
    }
  }
  // Pictures are wider than they are tall.
  return new Map([...at].map(([id, n]) => [id, [n.p[0] * 1.12, n.p[1] * 0.8, n.p[2]]]));
}

// All accounts at once: each city is a patch on a large ball, with its accounts in a spiral around it.
export function layoutNetwork(accounts) {
  const cities = [...new Set(accounts.map((a) => a.district))];
  const size = new Map(cities.map((c) => [c, accounts.filter((a) => a.district === c).length]));
  const seen = new Map();
  const middles = new Map(
    cities.map((c, i) => {
      const [x, y, z] = onBall(i, cities.length);
      return [c, [x * 400, y * 235, z * 340]];
    }),
  );
  const places = accounts.map((a) => {
    const m = middles.get(a.district);
    const n = seen.get(a.district) || 0;
    seen.set(a.district, n + 1);
    if (size.get(a.district) === 1) return m;
    const r = 30 * Math.sqrt(n + 0.55);
    const turn = n * 2.399963;
    return [m[0] + Math.cos(turn) * r, m[1] + Math.sin(turn) * r * 0.85, m[2] + Math.sin(turn * 1.7) * r * 0.7];
  });
  return { places, middles };
}
