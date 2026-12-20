import { useEffect, useState } from 'react';
import { api, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel, FieldSeparator } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@/components/ui/input-otp';
import { Spinner } from '@/components/ui/spinner';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';

const Microsoft = () => <svg viewBox="0 0 21 21" aria-hidden="true"><path fill="currentColor" d="M1 1h9v9H1zM11 1h9v9h-9zM1 11h9v9H1zM11 11h9v9h-9z" /></svg>;
const Google = () => <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="currentColor" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5zM46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5zM10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.8-6.1zM24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" /></svg>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
/** password: sign in with a password (default). code: one-time code by email. set: create an account or reset a password (code, then a new password). */
type Mode = 'password' | 'code' | 'set';

function Otp({ value, onChange, onComplete, disabled }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean }) {
  return (
    <InputOTP id="otp" maxLength={6} value={value} onChange={onChange} onComplete={onComplete} autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="^[0-9]*$" disabled={disabled}>
      <InputOTPGroup><InputOTPSlot index={0} /><InputOTPSlot index={1} /><InputOTPSlot index={2} /></InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup><InputOTPSlot index={3} /><InputOTPSlot index={4} /><InputOTPSlot index={5} /></InputOTPGroup>
    </InputOTP>
  );
}

/** Sign-in options. `next` brings people back where they started (an application, a form, an event). */
export function SignIn({ next = '/' }: { next?: string }) {
  const [mode, setMode] = useState<Mode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [flow, setFlow] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const q = `?next=${encodeURIComponent(next)}`;

  const switchTo = (m: Mode) => { setMode(m); setFlow(null); setCode(''); setPassword(''); setError(''); };
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); } catch (e: any) { setError(e?.message || 'Something went wrong. Please try again.'); setBusy(false); }
  };
  const checkEmail = () => { if (!EMAIL_RE.test(email.trim())) throw new Error('Enter a valid email address'); };

  const signInPassword = () => run(async () => {
    checkEmail();
    if (!password) throw new Error('Enter your password');
    location.assign((await post('/auth/password', { email: email.trim(), password, next })).next || '/');
  });
  const sendCode = () => run(async () => {
    checkEmail();
    setFlow((await post('/auth/email/start', { email: email.trim(), next })).flow);
    setBusy(false);
  });
  const verify = (value = code) => run(async () => {
    if (value.length !== 6) throw new Error('Enter the six-digit code');
    if (mode === 'set' && password.length < 12) throw new Error('Use at least 12 characters for the password');
    const r = await post('/auth/email/verify', { flow, code: value, ...(mode === 'set' ? { password } : {}) });
    location.assign(r.next || '/');
  });

  const emailField = (
    <Field>
      <FieldLabel htmlFor="email">Email</FieldLabel>
      <Input id="email" type="email" autoComplete="username" placeholder="you@company.com" value={email} onChange={e => setEmail(e.target.value)} disabled={!!flow} required />
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}

      {mode === 'password' && (
        <form className="flex flex-col gap-3" noValidate onSubmit={e => { e.preventDefault(); signInPassword(); }}>
          {emailField}
          <Field>
            <div className="flex items-center justify-between">
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Button type="button" variant="link" className="h-auto p-0" onClick={() => switchTo('set')}>Forgot password?</Button>
            </div>
            <Input id="password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
          </Field>
          <Button type="submit" disabled={busy}>{busy && <Spinner />} Sign in</Button>
          <Button type="button" variant="ghost" onClick={() => switchTo('code')}>Email me a sign-in code instead</Button>
        </form>
      )}

      {mode !== 'password' && (
        <form className="flex flex-col gap-3" noValidate onSubmit={e => { e.preventDefault(); flow ? verify() : sendCode(); }}>
          {mode === 'set' && <p className="text-muted-foreground">We will email you a code to confirm the address, then you can choose a password. This also creates your account if you are new.</p>}
          {emailField}
          {flow && (
            <>
              <Field>
                <FieldLabel htmlFor="otp">Six-digit code</FieldLabel>
                <Otp value={code} onChange={setCode} onComplete={mode === 'code' ? v => verify(v) : undefined} disabled={busy} />
                <FieldDescription>If {email} can sign in, the code is on its way. It expires in 10 minutes.</FieldDescription>
              </Field>
              {mode === 'set' && (
                <Field>
                  <FieldLabel htmlFor="new-password">New password</FieldLabel>
                  <Input id="new-password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
                  <FieldDescription>At least 12 characters. A short phrase is easier to remember.</FieldDescription>
                </Field>
              )}
            </>
          )}
          <Button type="submit" disabled={busy || (!!flow && code.length !== 6)}>{busy && <Spinner />} {!flow ? 'Email me a code' : mode === 'set' ? 'Save password and sign in' : 'Sign in'}</Button>
          {flow && <Button type="button" variant="ghost" onClick={() => { setFlow(null); setCode(''); }}>Use a different email</Button>}
          <Button type="button" variant="ghost" onClick={() => switchTo('password')}>Sign in with a password</Button>
        </form>
      )}

      <FieldSeparator>or</FieldSeparator>
      <div className="grid gap-2">
        <Button variant="outline" asChild><a href={`/auth/microsoft${q}`}><Microsoft /> Continue with Microsoft</a></Button>
        <Button variant="outline" asChild><a href={`/auth/google${q}`}><Google /> Continue with Google</a></Button>
      </div>
      {mode === 'password' && <p className="text-center text-muted-foreground">New here? <Button variant="link" className="h-auto p-0" onClick={() => switchTo('set')}>Create an account</Button></p>}
    </div>
  );
}

/** Set or change the password of the signed-in account. */
export function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [has, setHas] = useState<boolean | null>(null);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setCurrent(''); setPassword(''); api('/api/me').then(r => setHas(!!r.hasPassword)).catch(fail); } }, [open]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await post('/api/me/password', { current, password }); ok('Password saved. Other devices are signed out.'); onOpenChange(false); } catch (err) { fail(err); }
    setBusy(false);
  };
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={has ? 'Change password' : 'Set a password'} description="Sign in with your email and this password. Saving signs you out on other devices.">
      <form className="flex flex-col gap-3" onSubmit={save}>
        {has && <Field><FieldLabel htmlFor="cur-pw">Current password</FieldLabel><Input id="cur-pw" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>}
        <Field>
          <FieldLabel htmlFor="new-pw">New password</FieldLabel>
          <Input id="new-pw" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
          <FieldDescription>At least 12 characters. Passwords found in known data breaches are refused.</FieldDescription>
        </Field>
        <Button type="submit" disabled={busy || has === null || password.length < 12}>{busy && <Spinner />} Save password</Button>
      </form>
    </ResponsiveDialog>
  );
}

export default function Login() {
  const params = new URLSearchParams(location.search);
  const error = params.get('error');
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-5">
        <div className="flex flex-col gap-1">
          <a href="/explore" className="text-lg font-semibold">onenasscom</a>
          <h1 className="text-2xl font-semibold">Sign in</h1>
        </div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <SignIn next={params.get('next') || '/'} />
      </div>
    </main>
  );
}
