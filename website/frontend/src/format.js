import { RECORD_TYPES, RULES } from './config.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function inr(value) {
  if (!isNum(value)) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
}

// A rate that is not exactly 0 or 1 is never rounded to 0% or 100%.
export function pct(rate, digits = 1) {
  if (!isNum(rate)) return '—';
  const p = rate * 100;
  const step = 10 ** -digits;
  if (p > 0 && p < step) return `<${step.toFixed(digits)}%`;
  if (p < 100 && p > 100 - step / 2) return `>${(100 - step).toFixed(digits)}%`;
  return `${p.toFixed(digits)}%`;
}

export function ago(days) {
  if (!isNum(days)) return 'date unknown';
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  return `${Math.round(days)} days ago`;
}

export function typeName(type, count = 1) {
  const names = RECORD_TYPES[type];
  if (names) return names[count === 1 ? 0 : 1];
  return type ? String(type) : 'record';
}

export const isPin = (q) => /^[1-9]\d{2}\s?\d{3}$/.test(String(q).trim());
export const cleanPin = (q) => String(q).replace(/\s/g, '');

// Why a pair is or is not merged, using the two tests in section 7.1.
export function mergeGates(probability, points) {
  return {
    probabilityOk: isNum(probability) && probability >= RULES.mergeProbability,
    pointsOk: isNum(points) && points >= RULES.mergePoints,
  };
}
