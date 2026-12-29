// Is motion allowed? Off when the person asks their system to reduce motion, and in tests (no matchMedia).
export function motionAllowed() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
