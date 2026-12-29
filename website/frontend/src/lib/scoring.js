// The same small formulas the backend uses, so sliders and what-if switches answer at once.
// Every page starts from the backend's own numbers; tests/explain.test.jsx checks they agree.
import { RULES } from '../config.js';

export const logistic = (z) => 1 / (1 + Math.exp(-z));

export const strength = (reliability, age, halfLife) => reliability * 0.5 ** (age / halfLife);

// One entry per independent origin: copies of the same notice count once, freshest first.
// `signalOnly`: tenders, job posts and anonymous sessions can support a fact only up to Probable.
export function combine(sources, signalOnly = false) {
  const best = new Map();
  for (const s of sources) {
    const value = strength(s.reliability, s.age_days, s.half_life);
    const seen = best.get(s.origin);
    if (!seen || s.age_days < seen.age_days) best.set(s.origin, { ...s, value });
  }
  const counted = [...best.values()];
  const confidence = 1 - counted.reduce((miss, s) => miss * (1 - s.value), 1);
  return { confidence, counted: new Set(counted.map((s) => s.record_id)), state: stateOf(confidence, counted, signalOnly) };
}

function stateOf(confidence, counted, signalOnly) {
  if (counted.length && counted.every((s) => s.age_days > s.stale_after)) return 'Stale';
  if (confidence >= RULES.confirmed) return signalOnly ? 'Probable' : 'Confirmed';
  return confidence >= RULES.probable ? 'Probable' : 'Unknown';
}

export function decide(p, points, blocked) {
  if (blocked) return 'blocked';
  if (p >= RULES.mergeProbability && points >= RULES.mergePoints) return 'merge';
  return p >= RULES.probable ? 'review' : 'separate';
}

export const signed = (n, digits = 2) => {
  const shown = Number(Math.abs(n).toFixed(digits));
  return `${n < 0 ? '−' : '+'}${shown}`;
};
