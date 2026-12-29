import { useCallback, useEffect, useRef } from 'react';
import { motionOK, onMotionChange } from '../motion.js';

const TAU = Math.PI * 2;
export { TAU };
export const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const ease = (t) => 1 - (1 - clamp(t)) ** 3;
export const mix = (a, b, t) => a + (b - a) * t;

export function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}

// Always the same "random" numbers for the same seed, so a scene does not reshuffle on every render.
export function dice(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0;
    s = (s + 0x6d2b79f5) >>> 0;
    return (s % 100000) / 100000;
  };
}

// A soft light, painted once per colour and then stamped: far cheaper than shadowBlur.
const lights = new Map();
function light(color) {
  if (lights.has(color)) return lights.get(color);
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const g = c.getContext('2d');
  const fade = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  fade.addColorStop(0, rgba(color, 0.95));
  fade.addColorStop(0.18, rgba(color, 0.5));
  fade.addColorStop(0.5, rgba(color, 0.13));
  fade.addColorStop(1, rgba(color, 0));
  g.fillStyle = fade;
  g.fillRect(0, 0, 96, 96);
  lights.set(color, c);
  return c;
}
export function glow(ctx, x, y, radius, color, alpha = 1) {
  if (radius <= 0 || alpha <= 0) return;
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * alpha;
  ctx.drawImage(light(color), x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = before;
}
export function dot(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, radius), 0, TAU);
  ctx.fill();
}
export function ring(ctx, x, y, radius, color, width = 1, from = 0, to = TAU) {
  if (radius <= 0) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, radius, from, to);
  ctx.stroke();
}
export const FONT = "'Anek Latin Variable', 'Anek Devanagari Variable', 'Anek Kannada Variable', system-ui, sans-serif";

// Runs draw(ctx, scene) on every frame while the canvas is on screen and the tab is open.
// scene = { t: seconds since the start, dt, w, h, pointer: {x, y, inside}, still }
// With motion switched off it draws one settled frame, and again whenever redraw() is called.
export function useCanvas(draw, { fps = 60, ratio = 1.75 } = {}) {
  const canvas = useRef(null);
  const paint = useRef(draw);
  const kick = useRef(() => {});
  paint.current = draw;

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext?.('2d');
    if (!ctx) return undefined;
    const scene = { t: 0, dt: 0, w: 0, h: 0, pointer: { x: 0, y: 0, inside: false }, still: false };
    let frame = 0;
    let last = 0;
    let seen = true;

    const fit = () => {
      const box = element.getBoundingClientRect();
      const scale = Math.min(ratio, window.devicePixelRatio || 1);
      scene.w = element.clientWidth || box.width;
      scene.h = element.clientHeight || box.height;
      element.width = Math.max(1, Math.round(scene.w * scale));
      element.height = Math.max(1, Math.round(scene.h * scale));
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    };
    const once = () => {
      ctx.clearRect(0, 0, scene.w, scene.h);
      paint.current(ctx, scene);
    };
    const loop = (now) => {
      frame = requestAnimationFrame(loop);
      const gap = now - last;
      if (gap < 1000 / fps - 3) return;
      last = now;
      scene.dt = Math.min(0.05, gap / 1000);
      scene.t += scene.dt;
      once();
    };
    const start = () => {
      cancelAnimationFrame(frame);
      scene.still = !motionOK();
      if (scene.still) {
        scene.t = Math.max(scene.t, 60);
        scene.dt = 0;
        once();
      } else if (seen && !document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };
    kick.current = () => {
      if (scene.still) once();
    };

    fit();
    start();
    const resized = new ResizeObserver(() => {
      fit();
      if (scene.still) once();
    });
    resized.observe(element);
    const eye =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([e]) => {
            seen = e.isIntersecting;
            start();
          });
    eye?.observe(element);
    const moved = (e) => {
      const box = element.getBoundingClientRect();
      scene.pointer.x = e.clientX - box.left;
      scene.pointer.y = e.clientY - box.top;
      scene.pointer.inside = scene.pointer.x >= 0 && scene.pointer.y >= 0 && scene.pointer.x <= box.width && scene.pointer.y <= box.height;
    };
    window.addEventListener('pointermove', moved, { passive: true });
    document.addEventListener('visibilitychange', start);
    const off = onMotionChange(start);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      eye?.disconnect();
      window.removeEventListener('pointermove', moved);
      document.removeEventListener('visibilitychange', start);
      off();
    };
  }, [fps, ratio]);

  const redraw = useCallback(() => kick.current(), []);
  return [canvas, redraw];
}
