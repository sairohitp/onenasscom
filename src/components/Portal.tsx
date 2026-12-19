import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, post, setCsrf } from '../api';
import { Check, LogOut } from '../icons';
import { cx, fail, fullDate, Me, navigate, shortDate } from '../lib';
import { SignIn } from './Login';

export function Frame({ me, children }: { me: Me | null; children: any }) {
  const go = (to: string) => (e: Event) => { e.preventDefault(); navigate(to); };
  return (
    <main class="portal">
      <header class="portal-head">
        <a class="brand" href="/explore" onClick={go('/explore')}><span class="brand-mark" aria-hidden="true">1</span>OneNasscom</a>
        <div class="toolbar">
          <a class="btn ghost" href="/explore" onClick={go('/explore')}>Explore</a>
          {me ? <>
            {me.role === 'applicant' ? <a class="btn ghost" href="/portal" onClick={go('/portal')}>My applications</a> : <a class="btn ghost" href="/" onClick={go('/')}>Open workspace</a>}
            <button class="btn ghost" onClick={() => post('/auth/logout').then(() => location.assign('/explore'))}><LogOut size={14} /> Sign out</button>
          </> : <a class="btn" href="/login" onClick={go('/login')}>Sign in</a>}
        </div>
      </header>
      {children}
    </main>
  );
}

export function Apply({ programKey, me }: { programKey: string; me: Me | null }) {
  const [p, setP] = useState<any>(null);
  const [error, setError] = useState('');
  const [data, setData] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/api/portal/program/${programKey}`).then(setP).catch(e => setError(e.message));
    if (me) api('/api/me').then(r => setCsrf(r.csrf)).catch(() => {});
  }, [programKey]);

  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true);
    try { await post(`/api/portal/${programKey}/apply`, { data }); location.assign('/portal'); }
    catch (err) { if ((err as ApiError).status === 409) location.assign('/portal'); else { fail(err); setBusy(false); } }
  };

  return (
    <Frame me={me}>
      <article class="portal-card">
        {error ? <><h1>Program not found</h1><p class="muted">Check the link you were given.</p></> : !p ? <div class="skeleton-rows"><i /><i /><i /></div> : <>
          <h1>{p.name}</h1>
          <p class="pre">{p.intro}</p>
          {!p.open ? <p class="notice">Applications for this program are closed.</p>
            : !me ? <><h2>Sign in to apply</h2><SignIn next={`/apply/${programKey}`} intro="Sign in so you can follow your application after you submit it." /></>
            : me.role !== 'applicant' ? <p class="notice">You are signed in as a team member. Open this link in a private window to see the form as an applicant.</p>
            : (
              <form class="form" onSubmit={submit}>
                {p.fields.map((f: any) => {
                  const id = `a-${f.key}`, set = (v: any) => setData({ ...data, [f.key]: v });
                  const common = { id, required: !!f.required, value: data[f.key] ?? '', onInput: (e: any) => set(e.currentTarget.value) };
                  return (
                    <div class="field" key={f.key}>
                      <label for={id}>{f.label}{f.required ? '' : <small class="muted"> (optional)</small>}</label>
                      {f.type === 'longtext' ? <textarea {...common} rows={5} maxLength={10000} />
                        : f.type === 'select' ? <select {...common} onChange={(e: any) => set(e.currentTarget.value)}><option value="">Choose…</option>{f.options.choices.map((c: string) => <option key={c}>{c}</option>)}</select>
                        : f.type === 'multiselect' ? <div class="check-grid">{f.options.choices.map((c: string) => <label class="check-row" key={c}><input type="checkbox" checked={(data[f.key] || []).includes(c)} onChange={e => set(e.currentTarget.checked ? [...(data[f.key] || []), c] : (data[f.key] || []).filter((x: string) => x !== c))} /> {c}</label>)}</div>
                        : f.type === 'checkbox' ? <input id={id} type="checkbox" checked={!!data[f.key]} onChange={e => set(e.currentTarget.checked)} />
                        : <input {...(common as any)} maxLength={1000} type={f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'phone' ? 'tel' : 'text'} />}
                    </div>
                  );
                })}
                <div class="row-actions"><span class="muted small">Signed in as {me.email}. You can apply once.</span><span class="grow" /><button class="btn primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit application'}</button></div>
              </form>
            )}
        </>}
      </article>
    </Frame>
  );
}

export function Portal({ me }: { me: Me }) {
  const [apps, setApps] = useState<any[] | null>(null);
  useEffect(() => { api('/api/portal/mine').then(r => setApps(r.applications)).catch(fail); }, []);
  return (
    <Frame me={me}>
      <article class="portal-card">
        <h1>Your applications</h1>
        {!apps ? <div class="skeleton-rows"><i /><i /></div> : !apps.length ? <p class="muted">You have not applied to a program yet. Use the link the program shared with you.</p> : apps.map(a => {
          const at = a.steps.indexOf(a.status);
          return (
            <section class="panel app" key={a.id}>
              <div class="app-head"><div><h2>{a.title}</h2><p class="muted small">{a.program}, submitted {fullDate(a.submitted)}</p></div>
                <span class={cx('chip big', a.closed && 'muted')}>{a.status}</span></div>
              {!a.closed && <ol class="steps" aria-label="Progress">
                {a.steps.map((s: string, i: number) => <li key={s} class={cx(i < at && 'done', i === at && 'current')} aria-current={i === at ? 'step' : undefined}>
                  <span class="step-dot">{i < at ? <Check size={12} /> : i + 1}</span>{s}</li>)}
              </ol>}
              <details><summary>What you submitted</summary>
                <dl class="answers">{a.answers.map((x: any) => <div key={x.label}><dt>{x.label}</dt><dd class="pre">{x.value == null ? <span class="muted">Not given</span> : Array.isArray(x.value) ? x.value.join(', ') : x.type === 'date' ? shortDate(x.value) : String(x.value)}</dd></div>)}</dl>
              </details>
            </section>
          );
        })}
      </article>
    </Frame>
  );
}
