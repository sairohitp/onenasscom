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
/**
 * One purpose per screen, as on Cloudflare's sign-in:
 * password (default) | code -> codeVerify (signs in) | reset -> resetVerify -> resetNew -> resetDone.
 * A reset never signs in from the code screen; the password is set on its own screen and confirmed on another.
 */
type Step = 'password' | 'code' | 'codeVerify' | 'reset' | 'resetVerify' | 'resetNew' | 'resetDone' | 'mfa';

export function Otp({ value, onChange, onComplete, disabled }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean }) {
  return (
    <InputOTP id="otp" maxLength={6} value={value} onChange={onChange} onComplete={onComplete} autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="^[0-9]*$" disabled={disabled}>
      <InputOTPGroup><InputOTPSlot index={0} /><InputOTPSlot index={1} /><InputOTPSlot index={2} /></InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup><InputOTPSlot index={3} /><InputOTPSlot index={4} /><InputOTPSlot index={5} /></InputOTPGroup>
    </InputOTP>
  );
}

/** Sign-in options. `next` brings people back where they started (an application, a form, an event). `heading` renders each step's title as the page h1. */
export function SignIn({ next = '/', heading = false, mfa = '' }: { next?: string; heading?: boolean; mfa?: string }) {
  const [step, setStep] = useState<Step>(mfa ? 'mfa' : 'password');
  const [recovery, setRecovery] = useState(false);
  const [creating, setCreating] = useState(false);   // the reset screens double as sign-up; only the wording changes
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [flow, setFlow] = useState('');
  const [reset, setReset] = useState('');
  const [code, setCode] = useState('');
  const [dest, setDest] = useState(next);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const q = `?next=${encodeURIComponent(next)}`;

  /** Every move clears what belonged to the previous screen; only the email address carries over. */
  const go = (s: Step) => { setStep(s); setError(''); setCode(''); setPassword(''); setConfirm(''); if (s === 'password' || s === 'code' || s === 'reset') { setFlow(''); setReset(''); } };
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); } catch (e: any) { setError(e?.message || 'Something went wrong. Please try again.'); }
    setBusy(false);
  };
  const checkEmail = () => { if (!EMAIL_RE.test(email.trim())) throw new Error('Enter a valid email address'); };

  const signInPassword = () => run(async () => {
    checkEmail();
    if (!password) throw new Error('Enter your password');
    location.assign((await post('/auth/password', { email: email.trim(), password, next })).next || '/');
  });
  const sendCode = (purpose: 'email' | 'reset', then: Step, again = false) => run(async () => {
    checkEmail();
    setFlow((await post('/auth/email/start', { email: email.trim(), next, purpose })).flow);
    go(then);
    if (again) ok('A new code is on its way.');
  });
  const verify = (value = code) => run(async () => {
    if (value.length !== 6) throw new Error('Enter the six-digit code');
    const r = await post('/auth/email/verify', { flow, code: value }).catch(e => { setCode(''); throw e; });   // empty boxes, ready to retype
    if (step === 'resetVerify') { setReset(r.reset); go('resetNew'); }
    else location.assign(r.next || '/');
  });
  const secondStep = (value = code) => run(async () => {
    if (!recovery && value.length !== 6) throw new Error('Enter the six-digit code');
    if (recovery && value.replace(/[^a-z0-9]/gi, '').length !== 8) throw new Error('Enter a recovery code, like abcd-2345');
    const r = await post('/auth/mfa', { mfa, code: value }).catch(e => { setCode(''); throw e; });
    location.assign(r.next || '/');
  });
  const savePassword = () => run(async () => {
    if (password.length < 12) throw new Error('Use at least 12 characters.');
    if (password !== confirm) throw new Error('The two passwords do not match.');
    const r = await post('/auth/password/reset', { reset, password });
    if (String(r.next).startsWith('/login?mfa=')) { location.assign(r.next); return; }   // password saved; the two-step code is still to come
    setDest(r.next || '/'); go('resetDone');
  });

  const titles: Record<Step, string> = {
    password: 'Sign in', code: 'Sign in with an email code', codeVerify: 'Check your email',
    reset: creating ? 'Create an account' : 'Reset your password', resetVerify: 'Check your email',
    resetNew: creating ? 'Choose a password' : 'Choose a new password', resetDone: creating ? 'Account ready' : 'Password updated', mfa: 'Two-step sign-in',
  };
  const back = <Button type="button" variant="ghost" onClick={() => go('password')}>Back to sign in</Button>;
  const emailField = (
    <Field>
      <FieldLabel htmlFor="email">Email</FieldLabel>
      <Input id="email" type="email" autoComplete="username" placeholder="you@company.com" value={email} onChange={e => setEmail(e.target.value)} autoFocus={step !== 'password'} required />
    </Field>
  );
  const codeForm = (purpose: 'email' | 'reset', label: string) => (
    <form className="flex flex-col gap-3" noValidate onSubmit={e => { e.preventDefault(); verify(); }}>
      <p className="text-muted-foreground">If {email.trim()} can sign in, we have sent it a six-digit code. It expires in 10 minutes.</p>
      <Field>
        <FieldLabel htmlFor="otp">Six-digit code</FieldLabel>
        <Otp key={flow} value={code} onChange={setCode} onComplete={v => verify(v)} />
      </Field>
      <Button type="submit" disabled={busy || code.length !== 6}>{busy && <Spinner />} {label}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => sendCode(purpose, step, true)}>Send a new code</Button>
      <Button type="button" variant="ghost" onClick={() => go(purpose === 'reset' ? 'reset' : 'code')}>Use a different email</Button>
      {back}
    </form>
  );

  return (
    <div className="flex flex-col gap-4">
      {heading ? <h1 className="text-2xl font-semibold">{titles[step]}</h1> : step !== 'password' && <p className="font-semibold">{titles[step]}</p>}
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}

      {step === 'password' && (
        <>
          <form className="flex flex-col gap-3" noValidate onSubmit={e => { e.preventDefault(); signInPassword(); }}>
            {emailField}
            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => { setCreating(false); go('reset'); }}>Forgot password?</Button>
              </div>
              <Input id="password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
            </Field>
            <Button type="submit" disabled={busy}>{busy && <Spinner />} Sign in</Button>
            <Button type="button" variant="ghost" onClick={() => go('code')}>Email me a sign-in code instead</Button>
          </form>
          <FieldSeparator>or</FieldSeparator>
          <div className="grid gap-2">
            <Button variant="outline" asChild><a href={`/auth/microsoft${q}`}><Microsoft /> Continue with Microsoft</a></Button>
            <Button variant="outline" asChild><a href={`/auth/google${q}`}><Google /> Continue with Google</a></Button>
          </div>
          <p className="text-center text-muted-foreground">New here? <Button variant="link" className="h-auto p-0" onClick={() => { setCreating(true); go('reset'); }}>Create an account</Button></p>
        </>
      )}

      {(step === 'code' || step === 'reset') && (
        <form className="flex flex-col gap-3" noValidate onSubmit={e => { e.preventDefault(); step === 'code' ? sendCode('email', 'codeVerify') : sendCode('reset', 'resetVerify'); }}>
          <p className="text-muted-foreground">{step === 'code' ? 'We will email you a code that signs you in. No password needed.'
            : creating ? 'We will email you a code to confirm the address. Then you choose a password.' : 'We will email you a code to confirm it is you. Then you choose a new password.'}</p>
          {emailField}
          <Button type="submit" disabled={busy}>{busy && <Spinner />} Email me a code</Button>
          {back}
        </form>
      )}

      {step === 'mfa' && (
        <form className="flex flex-col gap-3" noValidate onSubmit={e => { e.preventDefault(); secondStep(); }}>
          <p className="text-muted-foreground">{recovery ? 'Enter one of the recovery codes you saved when you turned on two-step sign-in. Each works once.' : 'Enter the six-digit code from your authenticator app.'}</p>
          <Field>
            <FieldLabel htmlFor={recovery ? 'recovery' : 'otp'}>{recovery ? 'Recovery code' : 'Six-digit code'}</FieldLabel>
            {recovery ? <Input id="recovery" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={code} onChange={e => setCode(e.target.value)} autoFocus />
              : <Otp value={code} onChange={setCode} onComplete={v => secondStep(v)} />}
          </Field>
          <Button type="submit" disabled={busy || !code}>{busy && <Spinner />} Sign in</Button>
          <Button type="button" variant="ghost" onClick={() => { setRecovery(!recovery); setCode(''); setError(''); }}>{recovery ? 'Use the authenticator app' : 'Use a recovery code instead'}</Button>
          <Button type="button" variant="ghost" onClick={() => { history.replaceState(null, '', `/login?next=${encodeURIComponent(next)}`); go('password'); }}>Back to sign in</Button>
        </form>
      )}
      {step === 'codeVerify' && codeForm('email', 'Sign in')}
      {step === 'resetVerify' && codeForm('reset', 'Continue')}

      {step === 'resetNew' && (
        <form className="flex flex-col gap-3" noValidate onSubmit={e => { e.preventDefault(); savePassword(); }}>
          <p className="text-muted-foreground">Email confirmed for {email.trim()}. This screen expires in 10 minutes.</p>
          <input type="email" autoComplete="username" value={email.trim()} readOnly hidden />
          <Field>
            <FieldLabel htmlFor="new-password">New password</FieldLabel>
            <Input id="new-password" type="password" autoComplete="new-password" autoFocus value={password} onChange={e => setPassword(e.target.value)} />
            <FieldDescription>At least 12 characters. A short phrase is easier to remember. Passwords found in known data breaches are refused.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="confirm-password">Confirm new password</FieldLabel>
            <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
          </Field>
          <Button type="submit" disabled={busy || !password || !confirm}>{busy && <Spinner />} Save password</Button>
          {back}
        </form>
      )}

      {step === 'resetDone' && (
        <div className="flex flex-col gap-3">
          <p>{creating ? 'Your account is ready and your password is saved.' : 'Your password has been changed.'} You are signed in as {email.trim()}. Use this password the next time you sign in.</p>
          {!creating && <p className="text-muted-foreground">For your security, other devices have been signed out.</p>}
          <Button onClick={() => location.assign(dest)}>Continue</Button>
        </div>
      )}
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
        <a href="/explore" className="text-lg font-semibold">onenasscom</a>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <SignIn next={params.get('next') || '/'} mfa={params.get('mfa') || ''} heading />
      </div>
    </main>
  );
}
