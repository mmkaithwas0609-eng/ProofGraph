import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, usingMocks } from '../api.js';
import { useRequest } from '../useRequest.js';
import { setSession } from '../lib/session.js';
import { useSession } from '../lib/useSession.js';

const EMAIL = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

function check(values, creating, codeNeeded) {
  const wrong = {};
  if (creating && values.name.trim().length < 2) wrong.name = 'Enter your name.';
  if (!EMAIL.test(values.email.trim())) wrong.email = 'Enter a valid email address.';
  if (creating && values.password.length < 8) wrong.password = 'Use at least 8 characters.';
  if (!values.password) wrong.password = 'Enter your password.';
  if (creating && codeNeeded && !values.code.trim()) wrong.code = 'Enter the code from your team lead.';
  return wrong;
}

function Field({ id, label, error, hint, ...input }) {
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-note` : undefined} {...input} />
      {(error || hint) && (
        <p id={`${id}-note`} className={error ? 'field-error' : 'muted small'}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

export default function SignIn() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const session = useSession();
  const config = useRequest((o) => api.authConfig(o), 'auth');
  const [creating, setCreating] = useState(params.get('new') === '1');
  const [values, setValues] = useState({ name: '', email: '', password: '', code: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const codeNeeded = Boolean(config.data?.signup_code_needed);
  const wrong = tried ? check(values, creating, codeNeeded) : {};
  const next = params.get('next') || '';
  const back = next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard'; // never leave this site
  const set = (key) => (e) => setValues({ ...values, [key]: e.target.value });

  async function submit(event) {
    event.preventDefault();
    setTried(true);
    setFailure('');
    if (Object.keys(check(values, creating, codeNeeded)).length) return;
    setBusy(true);
    try {
      const { data } = await (creating ? api.signUp(values) : api.signIn({ email: values.email, password: values.password }));
      setSession(data);
      navigate(back);
    } catch (error) {
      setFailure(error.detail || error.message);
      setBusy(false);
    }
  }

  async function leave() {
    await api.signOut().catch(() => {}); // the token is forgotten here even if the backend is down
    setSession(null);
  }

  if (session) {
    return (
      <div className="sign-box panel">
        <h1>Signed in</h1>
        <p>
          <strong>{session.user.name}</strong>
          <br />
          <span className="muted">{session.user.email}</span>
        </p>
        <p className="muted">Your name is saved with each alert you split or keep.</p>
        <div className="actions">
          <Link className="btn" to={back}>
            Continue
          </Link>
          <button type="button" className="btn btn-plain" onClick={leave}>
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="sign-box panel" onSubmit={submit} noValidate>
      <h1>{creating ? 'Create your account' : 'Sign in'}</h1>
      <p className="muted">
        {config.data?.sign_in_required
          ? 'Changing data on this site needs an account. Reading does not.'
          : 'You can look around without an account. Sign in to put your name on the decisions you make.'}
      </p>
      {creating && (
        <Field
          id="name"
          label="Your name"
          autoComplete="name"
          maxLength={80}
          value={values.name}
          onChange={set('name')}
          error={wrong.name}
        />
      )}
      <Field
        id="email"
        label="Email"
        type="email"
        autoComplete="email"
        maxLength={200}
        value={values.email}
        onChange={set('email')}
        error={wrong.email}
      />
      <Field
        id="password"
        label="Password"
        type="password"
        autoComplete={creating ? 'new-password' : 'current-password'}
        maxLength={200}
        value={values.password}
        onChange={set('password')}
        error={wrong.password}
        hint={creating ? 'At least 8 characters' : ''}
      />
      {creating && codeNeeded && (
        <Field id="code" label="Sign-up code" autoComplete="off" value={values.code} onChange={set('code')} error={wrong.code} />
      )}
      {failure && (
        <p className="field-error" role="alert">
          {failure}
        </p>
      )}
      <button type="submit" className="btn" disabled={busy || usingMocks()}>
        {busy ? 'One moment…' : creating ? 'Create account' : 'Sign in'}
      </button>
      {usingMocks() && <p className="notice">Demo mode: accounts need the backend.</p>}
      <button
        type="button"
        className="text-btn"
        onClick={() => {
          setCreating(!creating);
          setTried(false);
          setFailure('');
        }}
      >
        {creating ? 'I already have an account' : 'Create an account'}
      </button>
    </form>
  );
}
