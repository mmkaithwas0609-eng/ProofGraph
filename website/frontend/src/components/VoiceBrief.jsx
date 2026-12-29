import { useEffect, useState } from 'react';

// Reads the pitch aloud with the device's own voices. Nothing is sent anywhere.
const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
const list = (items, and) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} ${and} ${items.at(-1)}` : items[0]);

export function script(brief, lang) {
  const items = brief.pitch.items.slice(0, 2);
  const days = brief.last_order_days;
  if (lang === 'hi-IN') {
    return [
      `${brief.legal_name}.`,
      days === null ? 'अभी तक कोई ऑर्डर नहीं है।' : `आखिरी ऑर्डर ${Math.round(days)} दिन पहले आया था।`,
      items.length ? `आज ${list(items, 'और')} के बारे में बात करें।` : '',
    ].join(' ');
  }
  return [
    `${brief.legal_name}.`,
    `Stage: ${brief.stage}.`,
    days === null ? 'No orders yet.' : `Last order ${Math.round(days)} days ago.`,
    items.length ? `Pitch ${list(items, 'and')}. ${brief.pitch.reason}` : '',
  ].join(' ');
}

export default function VoiceBrief({ brief }) {
  const [playing, setPlaying] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => () => canSpeak() && window.speechSynthesis.cancel(), []);
  if (!canSpeak()) return null;

  function play(lang) {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (playing === lang) {
      setPlaying('');
      return;
    }
    const voices = synth.getVoices();
    const voice = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang.startsWith(lang.slice(0, 2)));
    if (lang === 'hi-IN' && voices.length && !voice) {
      setNote('This device has no Hindi voice installed.');
      return;
    }
    const speech = new SpeechSynthesisUtterance(script(brief, lang));
    speech.lang = lang;
    if (voice) speech.voice = voice;
    speech.onend = () => setPlaying('');
    speech.onerror = () => setPlaying('');
    setNote('');
    setPlaying(lang);
    synth.speak(speech);
  }

  return (
    <div className="voice" role="group" aria-label="Hear this brief">
      <span className={`voice-bars ${playing ? 'on' : ''}`} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {[
        ['en-IN', 'Listen'],
        ['hi-IN', 'हिन्दी में सुनें'],
      ].map(([lang, label]) => (
        <button key={lang} type="button" className="btn btn-plain btn-small" lang={lang} onClick={() => play(lang)}>
          {playing === lang ? 'Stop' : label}
        </button>
      ))}
      {note && <span className="muted small">{note}</span>}
    </div>
  );
}
