import { useEffect, useState } from 'react';
import { motionOK } from '../motion.js';

const bolt = () =>
  Array.from({ length: 7 }, (_, i) => `${i ? 'L' : 'M'}${(i / 6) * 100} ${i === 0 || i === 6 ? 20 : 4 + Math.random() * 32}`).join('');

// The strained link between two pieces of an account, crackling like it is about to give.
export default function Spark() {
  const [paths, setPaths] = useState(['M0 20L100 20']);
  useEffect(() => {
    if (!motionOK()) return undefined;
    const timer = setInterval(() => setPaths([bolt(), bolt()]), 95);
    return () => clearInterval(timer);
  }, []);
  return (
    <svg className="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      {paths.map((d, i) => (
        <path key={i} d={d} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
