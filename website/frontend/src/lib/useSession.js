import { useEffect, useState } from 'react';
import { getSession, onSession } from './session.js';

export function useSession() {
  const [session, set] = useState(getSession);
  useEffect(() => onSession(() => set(getSession())), []);
  return session;
}
