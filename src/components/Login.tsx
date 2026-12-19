import { useState } from 'preact/hooks';
import { post } from '../api';
import { Mail } from '../icons';
import { fail } from '../lib';

/** Sign-in options. `next` sends people back where they started (for example an application form). */
export function SignIn({ next = '/', intro }: { next?: string; intro?: string }) {
  const [email, setEmail] = useState('');
  const [flow, setFlow] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const q = `?next=${encodeURIComponent(next)}`;

  const start = async (e: Event) => {
    e.preventDefault(); setBusy(true);
    try { setFlow((await post('/auth/email/start', { email, next })).flow); } catch (err) { fail(err); }
    setBusy(false);
  };
  const verify = async (e: Event) => {
    e.preventDefault(); setBusy(true);
    try { location.assign((await post('/auth/email/verify', { flow, code })).next || '/'); } catch (err) { fail(err); setBusy(false); }
  };

  return (
    <div class="signin">
      {intro && <p class="muted">{intro}</p>}
      <a class="btn sso" href={`/auth/microsoft${q}`}><svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true"><path fill="#f25022" d="M1 1h9v9H1z" /><path fill="#7fba00" d="M11 1h9v9h-9z" /><path fill="#00a4ef" d="M1 11h9v9H1z" /><path fill="#ffb900" d="M11 11h9v9h-9z" /></svg>Continue with Microsoft</a>
      <a class="btn sso" href={`/auth/google${q}`}><svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" /><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.8-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" /></svg>Continue with Google</a>
      <div class="or"><span>or get a code by email</span></div>
      {!flow ? (
        <form onSubmit={start} class="code-form">
          <label class="sr-only" for="email">Email</label>
          <input id="email" type="email" required autocomplete="email" placeholder="you@company.com" value={email} onInput={e => setEmail(e.currentTarget.value)} />
          <button class="btn" disabled={busy}><Mail size={14} /> Email me a code</button>
        </form>
      ) : (
        <form onSubmit={verify} class="code-form">
          <p class="small">If {email} can sign in, a 6-digit code is on its way. It expires in 10 minutes.</p>
          <label class="sr-only" for="code">Code</label>
          <input id="code" inputMode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required placeholder="123456" value={code} onInput={e => setCode(e.currentTarget.value)} autoFocus />
          <button class="btn primary" disabled={busy}>Sign in</button>
          <button type="button" class="btn ghost" onClick={() => { setFlow(null); setCode(''); }}>Use a different email</button>
        </form>
      )}
    </div>
  );
}

export function Login() {
  const error = new URLSearchParams(location.search).get('error');
  const next = new URLSearchParams(location.search).get('next') || '/';
  return (
    <main class="auth-page">
      <div class="auth-card">
        <div class="brand"><span class="brand-mark" aria-hidden="true">1</span>OneNasscom</div>
        <h1>Sign in</h1>
        {error && <p class="notice error" role="alert">{error}</p>}
        <SignIn next={next} intro="Sign in or create an account with Microsoft, Google or a one-time email code." />
      </div>
    </main>
  );
}
