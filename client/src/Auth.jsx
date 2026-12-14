import { useState } from 'react';
import { ArrowRight, Check, CircleDashed, Clock3 } from 'lucide-react';
import { request } from './api.js';
import { Brand, ErrorMessage } from './ui.jsx';

export default function Auth({ onSession }) {
  const [signup, setSignup] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    const body = Object.fromEntries(new FormData(event.currentTarget));
    try {
      onSession(await request(`/auth/${signup ? 'signup' : 'signin'}`, { method: 'POST', body }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-main">
        <Brand />
        <div className="auth-content">
          <h1>{signup ? 'Create your account' : 'Welcome back'}</h1>
          <p>{signup ? 'Set up your SprintDesk account to create or join a project.' : 'Sign in to pick up where your team left off.'}</p>
          <form className="form-stack" onSubmit={submit}>
            <ErrorMessage message={error} />
            {signup && <label>Full name<input name="name" autoComplete="name" maxLength={80} required /></label>}
            <label>Email address<input name="email" type="email" placeholder="you@example.com" autoComplete="email" maxLength={254} required /></label>
            <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} placeholder={signup ? 'At least 8 characters' : 'Enter your password'} minLength={signup ? 8 : undefined} required /></label>
            <button className="button primary auth-submit" disabled={pending}>
              {pending ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}<ArrowRight size={17} />
            </button>
          </form>
          <p className="auth-switch">
            {signup ? 'Already have an account?' : 'New to SprintDesk?'}
            <button className="text-button" disabled={pending} onClick={() => { setSignup(!signup); setError(''); }}>
              {signup ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        </div>
      </div>
      <aside className="auth-panel">
        <div className="auth-preview">
          <div className="auth-illustration" aria-hidden="true">
            <div className="preview-lane"><CircleDashed size={20} /><div /><div /></div>
            <div className="preview-lane"><Clock3 size={20} /><div /></div>
            <div className="preview-lane"><Check size={20} /><div /><div /></div>
          </div>
          <h2>See what’s moving.</h2>
          <p>Plan the sprint, share updates, and watch work move across the board together.</p>
        </div>
      </aside>
    </main>
  );
}
