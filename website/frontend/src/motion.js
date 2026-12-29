import { useEffect, useState } from 'react';

// The "Pause motion" switch, remembered on this device.
const PAUSE = 'proofgraph.motion';
const CHANGED = 'proofgraph:motion';
export const motionPaused = () => typeof document !== 'undefined' && document.documentElement.dataset.motion === 'off';
export function setMotionPaused(paused) {
  document.documentElement.dataset.motion = paused ? 'off' : 'on';
  try {
    window.localStorage.setItem(PAUSE, paused ? 'off' : 'on');
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(CHANGED));
}
export function onMotionChange(tell) {
  window.addEventListener(CHANGED, tell);
  return () => window.removeEventListener(CHANGED, tell);
}
if (typeof document !== 'undefined') {
  try {
    if (window.localStorage.getItem(PAUSE) === 'off') document.documentElement.dataset.motion = 'off';
  } catch {
    /* storage blocked */
  }
}

// False when the person asked their device, or this site, for less motion, or there is no browser.
export const motionOK = () =>
  typeof window !== 'undefined' && !!window.matchMedia && !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !motionPaused();

// Counts up to `value` once it arrives. Without motion it returns the value at once.
export function useCountUp(value, duration = 800) {
  const [shown, setShown] = useState(() => (motionOK() && typeof value === 'number' ? 0 : value));
  useEffect(() => {
    if (!motionOK() || typeof value !== 'number') {
      setShown(value);
      return undefined;
    }
    let frame;
    let start;
    const from = typeof shown === 'number' ? shown : 0;
    const step = (now) => {
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      setShown(t === 1 ? value : from + (value - from) * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // Restart only when the target changes.
  }, [value, duration]);
  return typeof value === 'number' ? shown : value;
}
