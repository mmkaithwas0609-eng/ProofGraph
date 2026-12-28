import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, usingMocks } from './api.js';
import { Empty, ErrorBoundary, Loading } from './components/States.jsx';
import Icon from './components/Icon.jsx';
import Search from './pages/Search.jsx';
import Brief from './pages/Brief.jsx';
import Territory from './pages/Territory.jsx';
import Review from './pages/Review.jsx';
import Privacy from './pages/Privacy.jsx';
import Leads from './pages/Leads.jsx';
import Import from './pages/Import.jsx';
import Roadmap from './pages/Roadmap.jsx';

// The chart library is the heaviest part, so it loads only when Accuracy is opened.
const Accuracy = lazy(() => import('./pages/Accuracy.jsx'));

const MAIN = [
  ['/', 'Search', 'search'],
  ['/territory', 'Territory', 'territory'],
  ['/leads', 'Leads', 'leads'],
  ['/accuracy', 'Accuracy', 'accuracy'],
];
const MORE = [
  ['/import', 'Import', 'import'],
  ['/review', 'Review queue', 'review'],
  ['/privacy', 'Privacy', 'privacy'],
  ['/roadmap', 'Roadmap', 'roadmap'],
];

function Links({ items }) {
  return items.map(([to, label, icon]) => (
    <NavLink key={to} to={to} end={to === '/'}>
      <Icon name={icon} />
      <span>{label}</span>
    </NavLink>
  ));
}

export default function App() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [more, setMore] = useState(false);
  const [health, setHealth] = useState(null);

  useEffect(() => {
    setMore(false);
    window.scrollTo?.(0, 0);
    const controller = new AbortController();
    api.health({ signal: controller.signal }).then(setHealth, () => !controller.signal.aborted && setHealth(null));
    return () => controller.abort();
  }, [pathname]);

  // "/" jumps to the search box from any screen, for the live query.
  useEffect(() => {
    function onKey(event) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest?.('input, textarea, select')) return;
      event.preventDefault();
      const box = pathname === '/' && document.getElementById('q');
      if (box) {
        box.focus();
        box.select();
      } else navigate('/');
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pathname, navigate]);

  const demo = usingMocks();
  const live = health?.source === 'live';
  let status = 'Connecting to the backend';
  if (demo) status = 'Demo data, no backend';
  else if (live)
    status = `Live: ${health.data.records ?? '?'} records, ${health.data.accounts ?? '?'} accounts, seed ${health.data.dataset_seed ?? '?'}`;
  else if (health) status = 'Backend not reachable';

  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            ✓
          </span>
          ProofGraph
        </Link>
        <p className={`status ${live ? 'is-live' : ''}`}>{status}</p>
      </header>

      <nav className="side" aria-label="Main">
        <Links items={MAIN} />
        <Links items={MORE} />
        <p className="hint">
          Press <kbd>/</kbd> to search
        </p>
      </nav>

      <main id="main">
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<Loading />}>
            <div className="page">
              <Routes>
                <Route path="/" element={<Search />} />
                <Route path="/account" element={<Brief />} />
                <Route path="/account/:id" element={<Brief />} />
                <Route path="/territory" element={<Territory />} />
                <Route path="/accuracy" element={<Accuracy />} />
                <Route path="/review" element={<Review />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/leads" element={<Leads />} />
                <Route path="/import" element={<Import />} />
                <Route path="/roadmap" element={<Roadmap />} />
                <Route
                  path="*"
                  element={
                    <Empty title="Page not found">
                      <Link className="btn" to="/">
                        Go to search
                      </Link>
                    </Empty>
                  }
                />
              </Routes>
            </div>
          </Suspense>
        </ErrorBoundary>
      </main>

      <nav className="tabs" aria-label="Main">
        <Links items={MAIN} />
        <button
          type="button"
          aria-expanded={more}
          className={MORE.some(([to]) => to === pathname) ? 'active' : ''}
          onClick={() => setMore(!more)}
        >
          <Icon name="more" />
          <span>More</span>
        </button>
      </nav>
      {more && (
        <nav className="sheet" aria-label="More screens" onKeyDown={(e) => e.key === 'Escape' && setMore(false)}>
          <Links items={MORE} />
        </nav>
      )}
    </div>
  );
}
