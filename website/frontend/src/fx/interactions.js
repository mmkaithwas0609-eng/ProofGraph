// Pointer effects for the whole site, installed once:
//  - a soft glow follows the pointer inside cards (CSS reads --mx and --my)
//  - the "Visit next" tile tilts a little towards the pointer
import { motionAllowed } from './motion.js';

const GLOW =
  '.ledger-row, .how-block, .alert-card, .analysis-tiles > div, .figures > div, .sample-button, .evidence-card, .review-pair, .quiet-row, .next-visit';

export function installInteractions() {
  if (typeof document === 'undefined' || !motionAllowed()) return;
  document.addEventListener(
    'pointermove',
    (e) => {
      const card = e.target.closest?.(GLOW);
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - r.left}px`);
        card.style.setProperty('--my', `${e.clientY - r.top}px`);
      }
      const tile = e.target.closest?.('.next-visit');
      if (tile) {
        const r = tile.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        tile.style.transform = `perspective(900px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 7).toFixed(2)}deg) translateY(-2px)`;
      }
    },
    { passive: true },
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      const tile = e.target.closest?.('.next-visit');
      if (tile && !tile.contains(e.relatedTarget)) tile.style.transform = '';
    },
    { passive: true },
  );
}
