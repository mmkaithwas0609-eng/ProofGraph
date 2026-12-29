import { describe, expect, it } from 'vitest';
import { STRINGS, translate } from '../src/i18n.js';

describe('labels', () => {
  const english = Object.keys(STRINGS.en);
  it.each(['hi', 'kn'])('%s has every English label', (lang) => {
    const missing = english.filter((k) => !(k in STRINGS[lang]));
    expect(missing).toEqual([]);
  });

  it('keeps the same {placeholders} in every language', () => {
    for (const key of english) {
      const want = (STRINGS.en[key].match(/\{\w+\}/g) || []).sort().join();
      for (const lang of ['hi', 'kn']) {
        expect((STRINGS[lang][key].match(/\{\w+\}/g) || []).sort().join(), `${lang} ${key}`).toBe(want);
      }
    }
  });

  it('fills placeholders and falls back to English', () => {
    expect(translate('en', 'alerts.sure', { pct: '92%' })).toBe('Link strength: 92%');
    expect(translate('xx', 'tab.today')).toBe('Today');
    expect(translate('hi', 'no.such.key')).toBe('no.such.key');
  });
});
