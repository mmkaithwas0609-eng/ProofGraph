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
import { AlertsProvider, useAlerts } from './lib/alertsFeed.jsx';
import Backdrop from './fx/Backdrop.jsx';
import BrandMark from './fx/BrandMark.jsx';
import MotionSwitch from './fx/MotionSwitch.jsx';
import { startPointerLight } from './fx/pointerLight.js';
import { useSession } from './lib/useSession.js';

// The chart library is the heaviest part, so it loads only when Accuracy is opened.
const Accuracy = lazy(() => import('./pages/Accuracy.jsx'));
const Landing = lazy(() => import('./pages/Landing.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Simulator = lazy(() => import('./pages/Simulator.jsx'));
const SignIn = lazy(() => import('./pages/SignIn.jsx'));
const Pipeline = lazy(() => import('./explain/Pipeline.jsx'));
const GraphView = lazy(() => import('./explain/GraphView.jsx'));
const ScoringLab = lazy(() => import('./explain/ScoringLab.jsx'));
const ConfidenceLab = lazy(() => import('./explain/ConfidenceLab.jsx'));
const Segments = lazy(() => import('./explain/Segments.jsx'));
const Alerts = lazy(() => import('./explain/Alerts.jsx'));
const LiveUpload = lazy(() => import('./explain/LiveUpload.jsx'));
const Ask = lazy(() => import('./explain/Ask.jsx'));
const ModelCompare = lazy(() => import('./explain/ModelCompare.jsx'));

const MAIN = [
  ['/dashboard', 'Dashboard', 'dashboard'],
  ['/search', 'Search', 'search'],
  ['/territory', 'Territory', 'territory'],
  ['/leads', 'Leads', 'leads'],
];
// W2: add ['/how/ask', 'Ask', 'ask'] and ['/how/models', 'Models', 'models'] here, and their <Route> below.
const HOW = [
  ['/how/ask', 'Ask', 'ask'],
  ['/how/models', 'Model comparison', 'models'],
  ['/how/pipeline', 'Pipeline', 'pipeline'],
  ['/how/scoring', 'Scoring Lab', 'scoring'],
  ['/how/confidence', 'Confidence Lab', 'confidence'],
  ['/how/graph', 'Knowledge graph', 'graph'],
  ['/how/segments', 'Segments', 'segments'],
  ['/how/alerts', 'Alerts', 'alerts'],
  ['/how/upload', 'Live upload', 'import'],
  ['/simulator', 'Simulator', 'simulator'],
];
const MORE = [
  ['/accuracy', 'Accuracy', 'accuracy'],
  ['/review', 'Review queue', 'review'],
  ['/import', 'Import', 'import'],
  ['/privacy', 'Privacy', 'privacy'],
  ['/roadmap', 'Roadmap', 'roadmap'],
];
const GROUPS = [
  ['Work', MAIN],
  ['How it works', HOW],
  ['Data', MORE],
];

function Links({ items }) {
  const { alerts } = useAlerts();
  return items.map(([to, label, icon]) => (
    <NavLink key={to} to={to}>
      <Icon name={icon} />
      <span>{label}</span>
      {to === '/how/alerts' && alerts.length > 0 && (
        <b className="nav-count" aria-label={`${alerts.length} open`}>
          {alerts.length}
        </b>
      )}
    </NavLink>
  ));
}

// Pops up on any screen the moment a new false merge is suspected.
function AlertToast() {
  const { fresh, dismiss } = useAlerts();
  const { pathname } = useLocation();
  const quiet = pathname === '/how/alerts' || pathname === '/how/upload'; // those screens already show it
  useEffect(() => {
    if (!fresh) return undefined;
    if (quiet) dismiss();
    const timer = setTimeout(dismiss, 9000);
    return () => clearTimeout(timer);
  }, [fresh, dismiss, quiet]);
  if (!fresh || quiet) return null;
  return (
    <div className="toast" role="alert">
      <div>
        <strong>{fresh.alert.title}</strong>
        <p>
          {fresh.alert.account_name}
          {fresh.more > 0 && ` and ${fresh.more} more`}
        </p>
      </div>
      <Link className="btn btn-small" to="/how/alerts" onClick={dismiss}>
        Decide
      </Link>
      <button type="button" className="toast-x" aria-label="Dismiss" onClick={dismiss}>
        ×
      </button>
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  useEffect(startPointerLight, []);
  return (
    <AlertsProvider>
      <Backdrop />
      {pathname === '/' ? (
        <ErrorBoundary>
          <Suspense fallback={<Loading />}>
            <Landing />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <Shell />
      )}
      <AlertToast />
    </AlertsProvider>
  );
}

function Shell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [more, setMore] = useState(false);
  const [health, setHealth] = useState(null);
  const session = useSession();
  const { revision } = useAlerts();

  useEffect(() => {
    setMore(false);
    window.scrollTo?.(0, 0);
  }, [pathname]);

  useEffect(() => {
    const controller = new AbortController();
    api.health({ signal: controller.signal }).then(setHealth, () => !controller.signal.aborted && setHealth(null));
    return () => controller.abort();
  }, [pathname, revision]);

  // "/" jumps to the search box from any screen, for the live query.
  useEffect(() => {
    function onKey(event) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest?.('input, textarea, select')) return;
      event.preventDefault();
      const box = pathname === '/search' && document.getElementById('q');
      if (box) {
        box.focus();
        box.select();
      } else navigate('/search');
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
          <BrandMark />
          ProofGraph
        </Link>
        <p className={`status ${live ? 'is-live' : ''}`}>{status}</p>
        <Link className="who-link" to="/signin">
          {session ? session.user.name.split(' ')[0] : 'Sign in'}
        </Link>
      </header>

      <nav className="side" aria-label="Main">
        {GROUPS.map(([title, items]) => (
          <div key={title} className="side-group">
            <p>{title}</p>
            <Links items={items} />
          </div>
        ))}
        <MotionSwitch />
        <p className="hint">
          Press <kbd>/</kbd> to search
        </p>
      </nav>

      <main id="main">
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<Loading />}>
            <div className="page" key={pathname}>
              <Routes>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/search" element={<Search />} />
                <Route path="/how/ask" element={<Ask />} />
                <Route path="/how/models" element={<ModelCompare />} />
                <Route path="/how/pipeline" element={<Pipeline />} />
                <Route path="/how/scoring" element={<ScoringLab />} />
                <Route path="/how/confidence" element={<ConfidenceLab />} />
                <Route path="/how/graph" element={<GraphView />} />
                <Route path="/how/segments" element={<Segments />} />
                <Route path="/how/alerts" element={<Alerts />} />
                <Route path="/how/upload" element={<LiveUpload />} />
                <Route path="/simulator" element={<Simulator />} />
                <Route path="/signin" element={<SignIn />} />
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
                      <Link className="btn" to="/search">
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
          className={[...HOW, ...MORE].some(([to]) => to === pathname) ? 'active' : ''}
          onClick={() => setMore(!more)}
        >
          <Icon name="more" />
          <span>More</span>
        </button>
      </nav>
      {more && (
        <nav className="sheet" aria-label="More screens" onKeyDown={(e) => e.key === 'Escape' && setMore(false)}>
          {GROUPS.slice(1).map(([title, items]) => (
            <div key={title} className="side-group">
              <p>{title}</p>
              <Links items={items} />
            </div>
          ))}
          <MotionSwitch />
        </nav>
      )}
    </div>
  );
}
