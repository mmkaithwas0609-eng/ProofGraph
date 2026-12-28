import { motionOK } from '../motion.js';

const LIT =
  '.panel, .kpi, .problem, .person, .arch-col, .alert, .rec, .rec-tile, .samples button, .try, .row, .card, .sim-scores > div, .summary > div, .fact-sources li';
const TILT = '.kpi, .arch-col, .person, .problem, .samples button, .sim-scores > div, .rec, .fact-sources li';

// One listener for the whole site: the card under the pointer gets a light that follows it, and leans towards it.
export function startPointerLight() {
  if (typeof window === 'undefined' || !window.matchMedia?.('(hover: hover)').matches) return () => {};
  let leaning = null;
  const rest = () => {
    if (!leaning) return;
    leaning.style.removeProperty('--rx');
    leaning.style.removeProperty('--ry');
    leaning.classList.remove('is-leaning');
    leaning = null;
  };
  const move = (e) => {
    const box = e.target.closest?.(LIT);
    if (box) {
      const r = box.getBoundingClientRect();
      box.style.setProperty('--mx', `${e.clientX - r.left}px`);
      box.style.setProperty('--my', `${e.clientY - r.top}px`);
    }
    const card = motionOK() ? e.target.closest?.(TILT) : null;
    if (card !== leaning) rest();
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 9}deg`);
      card.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 9}deg`);
      card.classList.add('is-leaning');
      leaning = card;
    }
  };
  document.addEventListener('pointermove', move, { passive: true });
  document.addEventListener('pointerleave', rest);
  return () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerleave', rest);
  };
}
