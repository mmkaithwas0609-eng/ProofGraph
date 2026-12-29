import { useEffect, useRef, useState } from 'react';
import { motionOK } from '../motion.js';

// A heading that rises word by word when it scrolls into view. The text itself never changes.
export function Words({ children }) {
  const box = useRef(null);
  const [seen, setSeen] = useState(() => !motionOK() || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !box.current) return undefined;
    const eye = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: '0px 0px -10% 0px' });
    eye.observe(box.current);
    return () => eye.disconnect();
  }, [seen]);
  return (
    <span ref={box} className={`words ${seen ? 'is-in' : ''}`}>
      {String(children)
        .split(' ')
        .map((word, i) => (
          <span key={i}>
            {i > 0 && ' '}
            <span className="word">
              <span style={{ '--i': i }}>{word}</span>
            </span>
          </span>
        ))}
    </span>
  );
}

const SIGNS = '01<>/#%&=+*:ABCDEFGHKLMNPRSTUXZ';
// A title that decodes itself from machine characters, once. Screen readers get the plain text.
export function Decode({ children }) {
  const text = String(children);
  const [shown, setShown] = useState(() => (motionOK() ? '' : text));
  useEffect(() => {
    if (!motionOK()) {
      setShown(text);
      return undefined;
    }
    let step = 0;
    const steps = Math.max(12, text.length + 6);
    const timer = setInterval(() => {
      step += 1;
      const ready = Math.floor((step / steps) * text.length * 1.05);
      setShown(
        [...text]
          .map((c, i) => (i < ready || c === ' ' ? c : i < ready + 7 ? SIGNS[Math.floor(Math.random() * SIGNS.length)] : ' '))
          .join(''),
      );
      if (step >= steps) {
        setShown(text);
        clearInterval(timer);
      }
    }, 32);
    return () => clearInterval(timer);
  }, [text]);
  return (
    <span className="decode">
      <span className="decode-real">{text}</span>
      <span className="decode-live" aria-hidden="true">
        {shown === text ? '' : shown}
      </span>
    </span>
  );
}
