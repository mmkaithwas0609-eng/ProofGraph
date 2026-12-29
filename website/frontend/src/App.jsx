import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api.js';
import Today from './screens/Today.jsx';
import Search from './screens/Search.jsx';
import Brief from './screens/Brief.jsx';
import TabBar from './components/TabBar.jsx';
import LogoMark from './components/Logo.jsx';
import GraphField from './fx/GraphField.jsx';
import HowItWorks from './screens/HowItWorks.jsx';
import Settings from './screens/Settings.jsx';
import Alerts from './screens/Alerts.jsx';
import Review from './screens/Review.jsx';
import { useT } from './i18n.js';
import Icon from './components/Icon.jsx';
export default function App() {
  const t = useT();
  const [status, setStatus] = useState({ state: 'wait', text: 'Connecting…' });
  const location = useLocation();
  // Check the server now, on every page change, and every 10 s until it answers (and every 30 s after).
  useEffect(() => {
    let active = true;
    let timer;
    const check = () => {
      api
        .health()
        .then((d) => {
          if (!active) return;
          setStatus({ state: 'ok', text: `${d.records ?? '—'} records` });
          timer = setTimeout(check, 30000);
        })
        .catch(() => {
          if (!active) return;
          setStatus({ state: 'off', text: 'Not connected' });
          timer = setTimeout(check, 10000);
        });
    };
    check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [location.pathname]);
  return (
    <div className="app-shell">
      <GraphField />
      <header className="app-header">
        <Link to="/" className="wordmark" aria-label="ProofGraph, Today">
          <LogoMark size={32} />
          <span>
            Proof<span className="wordmark-graph">Graph</span>
          </span>
        </Link>
        <span className={`conn conn-${status.state}`} role="status">
          <span className="conn-dot" aria-hidden="true" />
          <span className="sr-only">{status.state === 'ok' ? 'Connected, ' : ''}</span>
          {status.text}
        </span>
        <Link to="/settings" className="header-button" aria-label={t('tab.settings')}>
          <Icon name="settings" />
        </Link>
      </header>
      <main className="screen">
        <div className="page" key={location.pathname}>
          <Routes>
            <Route path="/" element={<Today showUpload={false} />} />
            <Route path="/search" element={<Search />} />
            <Route path="/brief/:id" element={<Brief />} />
            <Route path="/brief" element={<div className="empty">Choose a customer from Search.</div>} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/review" element={<Review />} />
            <Route path="/upload" element={<Navigate to={{ pathname: '/search', hash: '#upload' }} replace />} />
            <Route path="/how" element={<HowItWorks />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
      <TabBar />
    </div>
  );
}
