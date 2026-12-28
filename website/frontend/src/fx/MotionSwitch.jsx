import { useState } from 'react';
import { motionPaused, setMotionPaused } from '../motion.js';

// For a slow projector laptop, or anyone who finds the movement too much.
export default function MotionSwitch() {
  const [paused, setPaused] = useState(motionPaused);
  return (
    <button
      type="button"
      className="motion-switch"
      aria-pressed={paused}
      onClick={() => {
        setMotionPaused(!paused);
        setPaused(!paused);
      }}
    >
      <i aria-hidden="true" />
      {paused ? 'Play motion' : 'Pause motion'}
    </button>
  );
}
