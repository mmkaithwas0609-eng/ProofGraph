import { clamp, dice, dot, glow, TAU, useCanvas } from '../lib/canvas.js';
import { SOURCE_COLOR } from '../components/SourceTag.jsx';

const COLORS = Object.values(SOURCE_COLOR);
const rand = dice(7);
const STARS = Array.from({ length: 64 }, (_, i) => ({
  x: rand(),
  y: rand(),
  vx: (rand() - 0.5) * 0.013,
  vy: (rand() - 0.5) * 0.013,
  r: 0.8 + rand() * 1.4,
  c: COLORS[i % COLORS.length],
}));

// The living background of every screen: drifting records that link up when they come close,
// reach for the pointer, and a floor of light rolling towards the viewer.
export default function Backdrop() {
  const [canvas] = useCanvas(
    (ctx, { t, dt, w, h, pointer }) => {
      const floor = h * 0.74;
      ctx.lineWidth = 1;
      for (let i = 0; i < 13; i += 1) {
        const k = ((i + t * 0.35) % 13) / 13;
        const y = floor + (h - floor) * k ** 2.3;
        ctx.strokeStyle = `rgba(255,70,85,${0.17 * k})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let i = -14; i <= 14; i += 1) {
        const fade = ctx.createLinearGradient(0, floor, 0, h);
        fade.addColorStop(0, 'rgba(174,123,255,0)');
        fade.addColorStop(1, 'rgba(174,123,255,0.13)');
        ctx.strokeStyle = fade;
        ctx.beginPath();
        ctx.moveTo(w / 2 + i * w * 0.024, floor);
        ctx.lineTo(w / 2 + i * w * 0.15, h);
        ctx.stroke();
      }
      const spots = STARS.slice(0, Math.max(16, Math.round((w * h) / 20000))).map((s) => {
        s.x = (s.x + s.vx * dt + 1) % 1;
        s.y = (s.y + s.vy * dt + 1) % 1;
        return [s.x * w, s.y * h, s];
      });
      const reach = 150;
      for (let i = 0; i < spots.length; i += 1) {
        const [x, y, s] = spots[i];
        for (let j = i + 1; j < spots.length; j += 1) {
          const d = Math.hypot(x - spots[j][0], y - spots[j][1]);
          if (d > reach) continue;
          ctx.strokeStyle = `rgba(255,255,255,${0.1 * (1 - d / reach)})`;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(spots[j][0], spots[j][1]);
          ctx.stroke();
        }
        if (pointer.inside) {
          const d = Math.hypot(x - pointer.x, y - pointer.y);
          if (d < 210) {
            ctx.strokeStyle = `rgba(255,90,102,${0.5 * (1 - d / 210)})`;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(pointer.x, pointer.y);
            ctx.stroke();
          }
        }
        glow(ctx, x, y, s.r * 7, s.c, 0.28);
        ctx.globalAlpha = 0.5;
        dot(ctx, x, y, s.r, s.c);
        ctx.globalAlpha = 1;
      }
      if (pointer.inside) glow(ctx, pointer.x, pointer.y, 210, '#ff2d46', 0.1 + 0.02 * Math.sin((t * TAU) / 3) * clamp(1));
    },
    { fps: 40, ratio: 1 },
  );
  return <canvas ref={canvas} className="backdrop" aria-hidden="true" />;
}
