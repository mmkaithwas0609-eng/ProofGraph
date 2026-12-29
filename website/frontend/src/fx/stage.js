import { FONT, TAU, dice, dot, glow, rgba } from '../lib/canvas.js';

// Pieces both 3D scenes share: the dust, the turning rings and the labels.
const rand = dice(41);
const DUST = Array.from({ length: 170 }, () => {
  const a = rand() * TAU;
  const b = Math.acos(2 * rand() - 1);
  const r = 420 + rand() * 420;
  return [Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r * 0.7, Math.sin(b) * Math.sin(a) * r, 0.5 + rand() * 1.1, rand()];
});

export function dust(ctx, camera, t) {
  for (const [x, y, z, size, phase] of DUST) {
    const [sx, sy, s, depth] = camera.see(x, y, z);
    ctx.globalAlpha = (0.12 + 0.34 * ((depth + 800) / 1600)) * (0.6 + 0.4 * Math.sin(t * 1.3 + phase * 9));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx, sy, size * s, size * s);
  }
  ctx.globalAlpha = 1;
}

// A flat ring in 3D, tilted by (a, b), with measuring ticks and two lights running round it.
export function hoop(ctx, camera, radius, a, b, color, t, { alpha = 0.3, ticks = 0, speed = 0.4, squash = 0.86 } = {}) {
  const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
  const at = (turn, r = radius) => {
    const x = Math.cos(turn) * r * 1.1;
    const z = Math.sin(turn) * r;
    const y = z * sa;
    const z1 = z * ca;
    return camera.see(x * cb - y * sb, (x * sb + y * cb) * squash, z1);
  };
  ctx.lineWidth = 1;
  const parts = 72;
  let before = at(0);
  for (let i = 1; i <= parts; i += 1) {
    const p = at((i / parts) * TAU);
    ctx.strokeStyle = rgba(color, alpha * (0.3 + 0.7 * ((p[3] + radius) / (2 * radius))));
    ctx.beginPath();
    ctx.moveTo(before[0], before[1]);
    ctx.lineTo(p[0], p[1]);
    ctx.stroke();
    before = p;
  }
  for (let i = 0; i < ticks; i += 1) {
    const turn = (i / ticks) * TAU + t * 0.06;
    const p = at(turn);
    const q = at(turn, radius + (i % 6 ? 6 : 13));
    ctx.strokeStyle = rgba(color, alpha * 1.3);
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
  }
  for (const start of [0, Math.PI]) {
    const p = at(start + t * speed);
    glow(ctx, p[0], p[1], 13 * p[2], color, 0.9);
    dot(ctx, p[0], p[1], 1.8 * p[2], '#ffffff');
  }
}

// Labels never print over each other: the first to ask for a spot keeps it.
export class Labels {
  constructor(ctx, w, h) {
    Object.assign(this, { ctx, w, h, taken: [] });
  }

  block(x, y, w, h) {
    this.taken.push([x - w / 2, y - h / 2, x + w / 2, y + h / 2]);
  }

  put(text, x, y, { size = 13, weight = 560, color = '#e4e4e7', alpha = 1, force = false, chip = null } = {}) {
    const { ctx } = this;
    ctx.font = `${weight} ${size}px ${FONT}`;
    const wide = ctx.measureText(text).width + (chip ? 16 : 4);
    const tall = size + (chip ? 10 : 4);
    const cx = Math.min(this.w - wide / 2 - 6, Math.max(wide / 2 + 6, x));
    const cy = Math.min(this.h - tall / 2 - 4, Math.max(tall / 2 + 4, y));
    const box = [cx - wide / 2, cy - tall / 2, cx + wide / 2, cy + tall / 2];
    if (!force && this.taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return false;
    this.taken.push(box);
    ctx.globalAlpha = alpha;
    if (chip) {
      ctx.fillStyle = 'rgba(8,9,13,0.86)';
      ctx.strokeStyle = chip;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(box[0], box[1], wide, tall, 6);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(8,9,13,0.85)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText(text, cx, cy + 1);
    }
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 1);
    ctx.globalAlpha = 1;
    return true;
  }
}
export const short = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);
