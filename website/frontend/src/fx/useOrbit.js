import { useEffect, useRef } from 'react';

// Pointer and keyboard control for a 3D canvas: drag to turn, tap to pick, arrows and +/- from the keyboard.
// Up-and-down swipes still scroll the page on a phone; Ctrl + wheel (or a pinch) zooms.
export function useOrbit(canvas, camera, { find, onPick, redraw }) {
  const calls = useRef({});
  calls.current = { find, onPick, redraw };
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    let from = null;
    let travelled = 0;
    const spot = (e) => {
      const box = el.getBoundingClientRect();
      return [e.clientX - box.left, e.clientY - box.top];
    };
    const down = (e) => {
      if (e.button) return;
      from = [e.clientX, e.clientY];
      travelled = 0;
      camera.held = true;
      el.setPointerCapture?.(e.pointerId);
    };
    const move = (e) => {
      if (!from) {
        el.style.cursor = calls.current.find(...spot(e)) ? 'pointer' : 'grab';
        return;
      }
      const dx = e.clientX - from[0];
      const dy = e.clientY - from[1];
      travelled += Math.abs(dx) + Math.abs(dy);
      if (travelled > 5) {
        el.style.cursor = 'grabbing';
        camera.drag(dx, dy);
      }
      from = [e.clientX, e.clientY];
      calls.current.redraw();
    };
    const up = (e) => {
      if (!from) return;
      from = null;
      camera.held = false;
      if (e.type === 'pointerup' && travelled <= 5) calls.current.onPick(calls.current.find(...spot(e)));
      calls.current.redraw();
    };
    const wheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      camera.zoomBy(e.deltaY < 0 ? 1.12 : 0.89);
      calls.current.redraw();
    };
    const key = (e) => {
      const turn = { ArrowLeft: [-26, 0], ArrowRight: [26, 0], ArrowUp: [0, -26], ArrowDown: [0, 26] }[e.key];
      if (turn) camera.drag(...turn);
      else if (e.key === '+' || e.key === '=') camera.zoomBy(1.15);
      else if (e.key === '-') camera.zoomBy(0.87);
      else return;
      e.preventDefault();
      calls.current.redraw();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('keydown', key);
    };
  }, [canvas, camera]);
}
