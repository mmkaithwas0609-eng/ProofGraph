import { Component } from 'react';

export function Loading({ label = 'Loading', rows = 3 }) {
  return (
    <div className="loading" role="status">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton" />
      ))}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function ErrorState({ error, onRetry, what = 'this' }) {
  return (
    <div className="empty error" role="alert">
      <h2>Could not load {what}</h2>
      <p>{error?.message || 'Something went wrong.'}</p>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

// Shown above data that did not come from the backend although it should have.
export function SourceNotice({ source, reason, onRetry }) {
  if (source !== 'fallback') return null;
  return (
    <div className="notice" role="alert">
      <p>
        <strong>Showing saved demo data.</strong> {reason} Changes are turned off.
      </p>
      {onRetry && (
        <button type="button" className="btn btn-small" onClick={onRetry}>
          Try the backend again
        </button>
      )}
    </div>
  );
}

export class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty error" role="alert">
        <h2>This screen hit a problem</h2>
        <p>The other screens still work. Reload to try this one again.</p>
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
