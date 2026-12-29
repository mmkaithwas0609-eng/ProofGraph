// A number that counts up to its value when it first appears or changes.
import { useEffect, useRef, useState } from 'react';
import { motionAllowed } from './motion.js';

// requestAnimationFrame where the browser has it, a 16 ms timer elsewhere.
const nextFrame = (cb) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : setTimeout(() => cb(performance.now()), 16);
const stopFrame = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id));

export default function CountUp({ value, decimals = 0, suffix = '', duration = 900 }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(() => (motionAllowed() ? 0 : target));
  const from = useRef(0);
  useEffect(() => {
    if (!motionAllowed()) {
      setShown(target);
      return undefined;
    }
    const start = performance.now();
    const begin = from.current;
    let frame;
    const tick = () => {
      const now = performance.now();
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(begin + (target - begin) * eased);
      if (t < 1) frame = nextFrame(tick);
      else from.current = target;
    };
    frame = nextFrame(tick);
    return () => stopFrame(frame);
  }, [target, duration]);
  return (
    <span className="count-up">
      {shown.toFixed(decimals)}
      {suffix}
    </span>
  );
}
