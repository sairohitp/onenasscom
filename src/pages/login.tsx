import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Mail } from 'lucide-react';
import { post } from '@/lib/api';
import { fail } from '@/lib/app';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldLabel, FieldSeparator } from '@/components/ui/field';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@/components/ui/input-otp';
import { Spinner } from '@/components/ui/spinner';

const emailSchema = z.object({ email: z.string().trim().email('Enter a valid email address') });

const Microsoft = () => <svg viewBox="0 0 21 21" aria-hidden="true"><path fill="currentColor" d="M1 1h9v9H1zM11 1h9v9h-9zM1 11h9v9H1zM11 11h9v9h-9z" /></svg>;
const Google = () => <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="currentColor" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5zM46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5zM10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.8-6.1zM24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" /></svg>;

/** Sign-in options. `next` brings people back where they started (an application, a form, an event). */
export function SignIn({ next = '/' }: { next?: string }) {
  const [flow, setFlow] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useForm<z.infer<typeof emailSchema>>({ resolver: zodResolver(emailSchema), mode: 'onBlur', defaultValues: { email: '' } });
  const q = `?next=${encodeURIComponent(next)}`;

  const start = form.handleSubmit(async ({ email }) => {
    setBusy(true);
    try { setFlow((await post('/auth/email/start', { email, next })).flow); setSentTo(email); } catch (e) { fail(e); }
    setBusy(false);
  });
  const verify = async (value = code) => {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    try { location.assign((await post('/auth/email/verify', { flow, code: value })).next || '/'); } catch (e) { fail(e); setCode(''); setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-2">
        <Button variant="outline" asChild><a href={`/auth/microsoft${q}`}><Microsoft /> Continue with Microsoft</a></Button>
        <Button variant="outline" asChild><a href={`/auth/google${q}`}><Google /> Continue with Google</a></Button>
      </div>
      <FieldSeparator>or get a code by email</FieldSeparator>
      {!flow ? (
        <Form {...form}>
          <form onSubmit={start} className="flex flex-col gap-3" noValidate>
            <FormField control={form.control} name="email" render={({ field }) => (
              <FormItem><FormLabel>Work email</FormLabel><FormControl><Input type="email" autoComplete="email" placeholder="you@company.com" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <Button type="submit" disabled={busy}>{busy ? <Spinner /> : <Mail />} Email me a code</Button>
          </form>
        </Form>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); verify(); }}>
          <Field>
            <FieldLabel htmlFor="otp">Six-digit code</FieldLabel>
            <InputOTP id="otp" maxLength={6} value={code} onChange={setCode} onComplete={verify} autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="^[0-9]*$" disabled={busy}>
              <InputOTPGroup><InputOTPSlot index={0} /><InputOTPSlot index={1} /><InputOTPSlot index={2} /></InputOTPGroup>
              <InputOTPSeparator />
              <InputOTPGroup><InputOTPSlot index={3} /><InputOTPSlot index={4} /><InputOTPSlot index={5} /></InputOTPGroup>
            </InputOTP>
            <FieldDescription>If {sentTo} can sign in, the code is on its way. It expires in 10 minutes.</FieldDescription>
          </Field>
          <Button type="submit" disabled={busy || code.length !== 6}>{busy && <Spinner />} Sign in</Button>
          <Button type="button" variant="ghost" onClick={() => { setFlow(null); setCode(''); }}>Use a different email</Button>
        </form>
      )}
    </div>
  );
}

export default function Login() {
  const params = new URLSearchParams(location.search);
  const error = params.get('error');
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 p-4">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <a href="/explore" className="flex items-center gap-2 self-center font-semibold"><img src="/favicon.svg" alt="" className="size-7" /> onenasscom</a>
        <Card>
          <CardHeader className="text-center"><CardTitle className="text-lg">Sign in</CardTitle><CardDescription>New here? Signing in creates your account.</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
            <SignIn next={params.get('next') || '/'} />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
