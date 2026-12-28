import { useState } from 'react';

// Phones opening the app over Wi-Fi use plain http, where navigator.clipboard is unavailable.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
    }
  }
}

export default function PitchCard({ pitch }) {
  const [copied, setCopied] = useState('');
  if (!pitch.items.length) {
    return (
      <section className="pitch pitch-empty" aria-label="What to pitch">
        <h2>No pitch yet</h2>
        <p>{pitch.reason || 'There is not enough purchase evidence to suggest a part.'}</p>
      </section>
    );
  }
  const line = [`Pitch ${pitch.items.join(' + ')}.`, pitch.reason, pitch.timing].filter(Boolean).join(' ');
  async function copy() {
    setCopied((await copyText(line)) ? 'Pitch copied' : 'Copy is blocked in this browser');
  }
  return (
    <section className="pitch" aria-label="What to pitch">
      <p className="pitch-build">{pitch.build ? `Missing from their ${pitch.build.toLowerCase()}` : 'What to pitch'}</p>
      <h2>{pitch.items.join(' + ')}</h2>
      {pitch.reason && <p>{pitch.reason}</p>}
      {pitch.timing && <p className="pitch-timing">{pitch.timing}</p>}
      <button type="button" className="btn btn-on-dark" onClick={copy}>
        Copy pitch
      </button>
      <span className="copied" role="status">
        {copied}
      </span>
    </section>
  );
}
