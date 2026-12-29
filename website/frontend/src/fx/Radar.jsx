import { clamp, glow, dot, ring, rgba, TAU, useCanvas } from '../lib/canvas.js';
import { Labels, short } from './stage.js';

// A radar over the customer base. Every open alert is a blip that lights up as the beam passes.
export default function Radar({ alerts, live }) {
  const color = alerts.length ? '#ff4655' : '#14f1c7';
  const [canvas] = useCanvas((ctx, { t, w, h }) => {
    const wide = w > 700;
    const cx = wide ? w * 0.5 : w / 2;
    const cy = h * 0.52;
    const r = Math.min(h * 0.46, w * 0.42);
    const sx = wide ? Math.min(2.5, (w * 0.47) / r) : 1; // stretched into an ellipse on wide screens
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, 1);
    for (let k = 1; k <= 4; k += 1) ring(ctx, 0, 0, (r * k) / 4, rgba(color, k === 4 ? 0.5 : 0.18), 1);
    for (let k = 0; k < 72; k += 1) {
      const a = (k / 72) * TAU;
      const len = k % 6 ? 0.97 : 0.93;
      ctx.strokeStyle = rgba(color, 0.4);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * len, Math.sin(a) * r * len);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(color, 0.14);
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    ctx.stroke();
    const beam = (t * 1.05) % TAU;
    if (live) {
      for (let k = 0; k < 34; k += 1) {
        ctx.fillStyle = rgba(color, 0.2 * (1 - k / 34) ** 1.6);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r, beam - (k + 1) * 0.034, beam - k * 0.034 + 0.004);
        ctx.fill();
      }
      ctx.strokeStyle = rgba(color, 0.95);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(beam) * r, Math.sin(beam) * r);
      ctx.stroke();
    }
    const wave = (t * 0.3) % 1;
    ring(ctx, 0, 0, r * wave, rgba(color, 0.4 * (1 - wave)), 1.4);
    ctx.restore();
    const names = new Labels(ctx, w, h);
    alerts.slice(0, 14).forEach((a, i) => {
      const seed = parseInt(a.id.slice(3, 9), 16) || i * 7919;
      const angle = (i / Math.max(1, Math.min(14, alerts.length))) * TAU + ((seed % 100) / 100) * 0.7 - 0.6;
      const far = r * (0.45 + ((seed >> 5) % 100) / 260);
      const x = cx + Math.cos(angle) * far * sx;
      const y = cy + Math.sin(angle) * far;
      const since = live ? ((beam - (((angle % TAU) + TAU) % TAU) + TAU * 2) % TAU) / TAU : 0.4;
      const lit = 0.35 + 0.65 * (1 - since) ** 2;
      const tone = a.severity === 'High' ? '#ff4655' : '#ffd166';
      glow(ctx, x, y, 34 * lit, tone, lit);
      dot(ctx, x, y, 4.5, '#ffffff');
      if (since < 0.28) ring(ctx, x, y, 6 + since * 130, rgba(tone, clamp(1 - since / 0.28)), 2);
      names.put(short(a.account_name, wide ? 34 : 20), x, y + 22, { size: 13.5, weight: 640, alpha: 0.5 + 0.5 * lit, color: '#ffffff' });
    });
  });
  return <canvas ref={canvas} className="radar" aria-hidden="true" />;
}
