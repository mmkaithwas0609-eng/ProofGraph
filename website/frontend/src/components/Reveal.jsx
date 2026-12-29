import { useEffect, useRef, useState } from 'react';
import { motionOK } from '../motion.js';

// Marks its box "is-in" the first time it scrolls into view. Without motion it is in from the start.
export default function Reveal({ as: Tag = 'div', className = '', delay = 0, children, ...rest }) {
  const box = useRef(null);
  const [seen, setSeen] = useState(() => !motionOK() || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !box.current) return undefined;
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { rootMargin: '0px 0px -8% 0px' });
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, [seen]);
  return (
    <Tag ref={box} className={`reveal-in ${seen ? 'is-in' : ''} ${className}`} style={{ '--delay': `${delay}ms` }} {...rest}>
      {children}
    </Tag>
  );
}
