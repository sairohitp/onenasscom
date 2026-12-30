import { useEffect, useState } from 'react';
import { ExternalLink, FileText, Plus } from 'lucide-react';
import { api, del, patch, post, put } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { ago } from '@/lib/format';
import { compact } from '@/lib/money-format';
import { safeUrl } from '@/lib/sanitize';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';

// The deal room for founders and investors in the portal, the listing form shared with staff, and the mentor and
// startup consent switches for the public directories.

export type Deal = {
  id: string; group_id: string; group_name: string; stage: string; status: 'review' | 'live' | 'closed' | 'withdrawn'; org_id: string | null; org_name: string | null; title: string; round: string;
  amount: number | null; currency: string; summary: string; traction: string; use_of_funds: string; deck_url: string; website: string; sector: string | null; city: string | null;
  interest: number; mine: boolean; interested: boolean; listed_by_name: string | null; created_at: number; updated_at: number;
  contact_name?: string; contact_email?: string; contact_phone?: string;
};
export const DEAL_STATUS: Record<Deal['status'], string> = { review: 'In review', live: 'Live', closed: 'Closed', withdrawn: 'Withdrawn' };
export const ROUNDS = ['Pre-seed', 'Seed', 'Pre-Series A', 'Series A', 'Series B', 'Series C', 'Series D and later', 'Bridge', 'Debt', 'Grant'];
export const amountText = (d: Pick<Deal, 'amount' | 'currency'>) => d.amount ? compact(d.amount, d.currency || 'INR') : 'Amount not stated';

/** A worked example, shown read-only so founders see what a complete listing reads like. Nothing is saved from it. */
export const SAMPLE: Partial<Deal> = {
  title: 'Example: a B2B logistics startup', round: 'Seed', amount: 30000000, currency: 'INR',
  summary: 'Route-planning software for mid-sized freight carriers. Carriers upload the day\'s orders; the product assigns trucks and routes and tracks delivery against promised windows.',
  traction: 'Name the paying customers or pilots you can disclose, monthly revenue and its growth, retention, and one number that shows the product works (for example, kilometres saved per truck).',
  use_of_funds: 'Split the round by use and give the months of runway it buys: for example, product and engineering, sales in two new cities, and working capital.',
};
export const DECK_OUTLINE = ['Problem: who has it and what it costs them', 'Solution and a screenshot of the product working', 'Market: the customers you can reach and what they spend', 'Traction: revenue, customers, growth, retention',
  'Business model and unit economics', 'Competition and why you win', 'Team: founders and the key hires', 'The round: amount, use of funds, runway, milestones it reaches'];

// ================================================================================================ listing form

type FormValue = { org_id: string; title: string; website: string; round: string; amount: string; currency: string; summary: string; traction: string; use_of_funds: string; deck_url: string; contact_name: string; contact_email: string; contact_phone: string };
const STEPS = ['Company', 'Round', 'Pitch', 'Contact'];

export function DealForm({ open, onClose, onSaved, startups = [], suggestWebsite = '', endpoint, initial, staff }: {
  open: boolean; onClose: () => void; onSaved: (id?: string) => void; startups?: { id: string; name: string; website?: string }[]; suggestWebsite?: string;
  endpoint: string; initial?: Deal; staff?: boolean;
}) {
  const blank: FormValue = { org_id: startups[0]?.id ?? '', title: startups[0]?.name ?? '', website: startups[0]?.website || suggestWebsite, round: '', amount: '', currency: 'INR', summary: '', traction: '', use_of_funds: '', deck_url: '', contact_name: '', contact_email: '', contact_phone: '' };
  const [v, setV] = useState<FormValue>(blank);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState(false);
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setV(initial ? { org_id: initial.org_id ?? '', title: initial.title, website: initial.website, round: initial.round, amount: initial.amount != null ? String(initial.amount) : '', currency: initial.currency, summary: initial.summary,
      traction: initial.traction, use_of_funds: initial.use_of_funds, deck_url: initial.deck_url, contact_name: initial.contact_name ?? '', contact_email: initial.contact_email ?? '', contact_phone: initial.contact_phone ?? '' } : blank);
  }, [open]);
  const set = (p: Partial<FormValue>) => setV(x => ({ ...x, ...p }));
  const can = [!!v.title.trim() && (!v.website || /^https?:\/\/\S+$/i.test(v.website)), true, v.summary.trim().length >= 40 && (!v.deck_url || /^https:\/\//i.test(v.deck_url)), true][step];
  const save = async () => {
    setBusy(true);
    try {
      const payload = { ...v, org_id: v.org_id || null, amount: v.amount === '' ? null : Number(v.amount) };
      if (initial) { await patch(`${endpoint}/${initial.id}`, payload); ok('Listing saved'); onSaved(); }
      else { const r = await post<{ id: string }>(endpoint, payload); ok(staff ? 'Deal added' : 'Listing sent for review'); onSaved(r.id); }
    } catch (e) { fail(e); setBusy(false); return; }
    setBusy(false);
  };
  return (
    <ResponsiveDialog open={open} onOpenChange={o => !o && onClose()} title={initial ? `Edit ${initial.title}` : 'List a deal'} className="sm:max-w-xl"
      description={`Step ${step + 1} of 4: ${STEPS[step]}.${!initial && !staff ? ' The nasscom team reviews each listing before investors see it.' : ''}`}
      footer={<>
        {step > 0 ? <Button variant="outline" onClick={() => setStep(s => s - 1)}>Back</Button> : <Button variant="outline" onClick={onClose}>Cancel</Button>}
        {step < 3 ? <Button disabled={!can} onClick={() => setStep(s => s + 1)}>Next</Button> : <Button disabled={busy} onClick={save}>{initial ? 'Save' : staff ? 'Add deal' : 'Send for review'}</Button>}
      </>}>
      <ol className="mb-4 grid grid-cols-4 gap-1" aria-label="Steps">{STEPS.map((s, i) => <li key={s} className={`border-t-2 pt-1 text-xs ${i <= step ? 'border-primary text-foreground' : 'border-muted text-muted-foreground'}`} aria-current={i === step ? 'step' : undefined}>{s}</li>)}</ol>
      {step === 0 && <FieldGroup>
        {startups.length > 0 && <Field><FieldLabel htmlFor="df-org">Startup</FieldLabel>
          <NativeSelect id="df-org" value={v.org_id} onChange={e => { const o = startups.find(x => x.id === e.target.value); set({ org_id: e.target.value, title: o?.name ?? v.title, website: o?.website || v.website }); }}>
            {startups.map(o => <NativeSelectOption key={o.id} value={o.id}>{o.name}</NativeSelectOption>)}<NativeSelectOption value="">Another company</NativeSelectOption></NativeSelect></Field>}
        <Field><FieldLabel htmlFor="df-title">Company name</FieldLabel><Input id="df-title" value={v.title} onChange={e => set({ title: e.target.value })} maxLength={160} /></Field>
        <Field><FieldLabel htmlFor="df-web">Website</FieldLabel><Input id="df-web" value={v.website} onChange={e => set({ website: e.target.value })} placeholder="https://" maxLength={300} />
          {suggestWebsite && v.website === suggestWebsite && <FieldDescription>Suggested from your email address. Change it if it is not the company's site.</FieldDescription>}</Field>
      </FieldGroup>}
      {step === 1 && <FieldGroup>
        <Field><FieldLabel htmlFor="df-round">Round</FieldLabel>
          <NativeSelect id="df-round" value={v.round} onChange={e => set({ round: e.target.value })}><NativeSelectOption value="">Not stated</NativeSelectOption>{ROUNDS.map(r => <NativeSelectOption key={r} value={r}>{r}</NativeSelectOption>)}</NativeSelect></Field>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field><FieldLabel htmlFor="df-amt">Amount sought</FieldLabel><Input id="df-amt" type="number" min={0} inputMode="decimal" value={v.amount} onChange={e => set({ amount: e.target.value })} placeholder="In whole units, for example 30000000" />
            {v.amount && Number(v.amount) > 0 && <FieldDescription>{compact(Number(v.amount), v.currency || 'INR')}</FieldDescription>}</Field>
          <Field><FieldLabel htmlFor="df-cur">Currency</FieldLabel><Input id="df-cur" value={v.currency} onChange={e => set({ currency: e.target.value.toUpperCase() })} maxLength={3} /></Field>
        </div>
      </FieldGroup>}
      {step === 2 && <FieldGroup>
        <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => setSample(true)}><FileText /> See a sample listing and deck outline</Button></div>
        <Field><FieldLabel htmlFor="df-sum">What the company does</FieldLabel><Textarea id="df-sum" rows={3} value={v.summary} onChange={e => set({ summary: e.target.value })} maxLength={2000} />
          <FieldDescription>At least a few sentences: the customer, the problem and the product.</FieldDescription></Field>
        <Field><FieldLabel htmlFor="df-tr">Traction</FieldLabel><Textarea id="df-tr" rows={3} value={v.traction} onChange={e => set({ traction: e.target.value })} maxLength={2000} /></Field>
        <Field><FieldLabel htmlFor="df-use">Use of funds</FieldLabel><Textarea id="df-use" rows={2} value={v.use_of_funds} onChange={e => set({ use_of_funds: e.target.value })} maxLength={1500} /></Field>
        <Field><FieldLabel htmlFor="df-deck">Pitch deck link</FieldLabel><Input id="df-deck" value={v.deck_url} onChange={e => set({ deck_url: e.target.value })} placeholder="https:// link to a shared PDF" maxLength={500} />
          <FieldDescription>Share a view-only link. Investors open it only after they say they are interested.</FieldDescription></Field>
      </FieldGroup>}
      {step === 3 && <FieldGroup>
        <Field><FieldLabel htmlFor="df-cn">Contact name</FieldLabel><Input id="df-cn" value={v.contact_name} onChange={e => set({ contact_name: e.target.value })} maxLength={120} placeholder={staff ? '' : 'Leave blank to use your name'} /></Field>
        <Field><FieldLabel htmlFor="df-ce">Contact email</FieldLabel><Input id="df-ce" type="email" value={v.contact_email} onChange={e => set({ contact_email: e.target.value })} maxLength={254} placeholder={staff ? '' : 'Leave blank to use your email'} /></Field>
        <Field><FieldLabel htmlFor="df-cp">Contact phone</FieldLabel><Input id="df-cp" value={v.contact_phone} onChange={e => set({ contact_phone: e.target.value })} maxLength={30} /></Field>
        <p className="text-sm text-muted-foreground">Investors see these details only after they say they are interested. You get an in-app notification with their name, firm and email; nothing is emailed.</p>
      </FieldGroup>}
      <ResponsiveDialog open={sample} onOpenChange={setSample} title="A sample listing" description="Read-only. Use it as a guide; nothing here is saved." footer={<Button variant="outline" onClick={() => setSample(false)}>Close</Button>}>
        <div className="flex flex-col gap-3 text-sm">
          <p><span className="font-medium">{SAMPLE.title}</span>, {SAMPLE.round}, {amountText(SAMPLE as Deal)}</p>
          <p>{SAMPLE.summary}</p><p className="text-muted-foreground">{SAMPLE.traction}</p><p className="text-muted-foreground">{SAMPLE.use_of_funds}</p>
          <h3 className="font-medium">A deck investors can read in five minutes</h3>
          <ol className="ms-5 list-decimal">{DECK_OUTLINE.map(s => <li key={s}>{s}</li>)}</ol>
        </div>
      </ResponsiveDialog>
    </ResponsiveDialog>
  );
}

// ================================================================================================ deal card

export function DealBody({ d }: { d: Deal }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="whitespace-pre-wrap">{d.summary}</p>
      {d.traction && <div><h4 className="font-medium">Traction</h4><p className="whitespace-pre-wrap text-muted-foreground">{d.traction}</p></div>}
      {d.use_of_funds && <div><h4 className="font-medium">Use of funds</h4><p className="whitespace-pre-wrap text-muted-foreground">{d.use_of_funds}</p></div>}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {d.website && safeUrl(d.website) && <a href={safeUrl(d.website)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">Website <ExternalLink className="size-3" /></a>}
        {d.contact_email !== undefined && d.deck_url && safeUrl(d.deck_url) && <a href={safeUrl(d.deck_url)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">Pitch deck <ExternalLink className="size-3" /></a>}
      </div>
      {d.contact_email !== undefined && (d.contact_name || d.contact_email) && <p className="text-muted-foreground">Contact: {[d.contact_name, d.contact_email, d.contact_phone].filter(Boolean).join(', ')}</p>}
    </div>
  );
}

// ================================================================================================ portal section

type PortalDeals = { investor: boolean; accepted: number | null; disclaimer: string; staff: boolean; deals: Deal[]; mine: Deal[]; startups: { id: string; name: string; website: string }[]; suggest_website: string };

export function PortalDealRoom() {
  const [d, setD] = useState<PortalDeals | null>(null);
  const [listing, setListing] = useState<Deal | 'new' | null>(null);
  const [agree, setAgree] = useState(false);
  const [interest, setInterest] = useState<Deal | null>(null);
  const load = () => api<PortalDeals>('/api/portal/deals').then(setD).catch(() => setD(null));
  useEffect(() => { load(); }, []);
  if (!d) return null;
  const founder = d.startups.length > 0 || d.mine.length > 0;
  if (!d.investor && !founder) return null;
  const accept = async () => { try { await post('/api/portal/deals/disclaimer', {}); load(); } catch (e) { fail(e); } };
  const withdraw = async (x: Deal) => { try { await patch(`/api/portal/deals/${x.id}`, { status: 'withdrawn' }); ok('Listing withdrawn'); load(); } catch (e) { fail(e); } };
  const unInterest = async (x: Deal) => { try { await del(`/api/portal/deals/${x.id}/interest`); load(); } catch (e) { fail(e); } };
  return (
    <section id="deals" aria-labelledby="dr-h" className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex items-center gap-2"><h2 id="dr-h" className="text-lg font-semibold tracking-tight">Deal room</h2>
        {founder && <Button size="sm" variant="outline" className="ml-auto" onClick={() => setListing('new')}><Plus /> List a deal</Button>}</div>
      {d.investor && !d.accepted && (
        <Alert><AlertTitle>Before you read the listings</AlertTitle><AlertDescription className="flex flex-col gap-3">
          <p>{d.disclaimer}</p>
          <label className="flex items-start gap-2 text-foreground"><Checkbox checked={agree} onCheckedChange={v => setAgree(!!v)} className="mt-0.5" /> I have read this and accept it.</label>
          <Button size="sm" className="self-start" disabled={!agree} onClick={accept}>Open the deal room</Button>
        </AlertDescription></Alert>
      )}
      {d.investor && !!d.accepted && (!d.deals.length ? <p className="text-sm text-muted-foreground">No live listings right now.</p> : (
        <div className="grid gap-3 md:grid-cols-2">{d.deals.map(x => (
          <Card key={x.id}>
            <CardHeader><CardTitle className="text-base">{x.title}</CardTitle><CardDescription>{[x.round, amountText(x), x.sector, x.city].filter(Boolean).join(' · ')}</CardDescription>
              <CardAction>{x.interested && <Badge variant="outline" className="font-normal">Interested</Badge>}</CardAction></CardHeader>
            <CardContent><DealBody d={x} /></CardContent>
            <CardFooter className="gap-2">{x.interested
              ? <><Button size="sm" variant="outline" onClick={() => setInterest(x)}>Edit note</Button><Button size="sm" variant="ghost" onClick={() => unInterest(x)}>Withdraw interest</Button></>
              : <Button size="sm" onClick={() => setInterest(x)}>I'm interested</Button>}</CardFooter>
          </Card>
        ))}</div>
      ))}
      {founder && (d.mine.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Your listings</h3>
          {d.mine.map(x => <Card key={x.id} className="gap-2 py-4">
            <CardHeader className="px-4"><CardTitle className="text-base">{x.title}</CardTitle><CardDescription>{[x.round, amountText(x), `${DEAL_STATUS[x.status]}${x.status === 'live' ? `, ${x.stage}` : ''}`, x.interest ? `${x.interest} interested` : ''].filter(Boolean).join(' · ')}</CardDescription>
              <CardAction className="flex gap-1">{(x.status === 'review' || x.status === 'live') && <><Button size="sm" variant="outline" onClick={() => setListing(x)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => withdraw(x)}>Withdraw</Button></>}</CardAction></CardHeader>
          </Card>)}
        </div>
      ) : <p className="text-sm text-muted-foreground">Raising a round? List it here. The nasscom team reviews it, then investors on onenasscom can read it and tell you they are interested.</p>)}
      <DealForm open={!!listing} onClose={() => setListing(null)} onSaved={() => { setListing(null); load(); }} startups={d.startups} suggestWebsite={d.suggest_website} endpoint="/api/portal/deals" initial={listing && listing !== 'new' ? listing : undefined} />
      {interest && <InterestDialog deal={interest} onClose={() => setInterest(null)} onDone={() => { setInterest(null); load(); }} />}
    </section>
  );
}

function InterestDialog({ deal, onClose, onDone }: { deal: Deal; onClose: () => void; onDone: () => void }) {
  const [firm, setFirm] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { await put(`/api/portal/deals/${deal.id}/interest`, { firm, note }); ok('The founder has been told'); onDone(); } catch (e) { fail(e); setBusy(false); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Interested in ${deal.title}`} description="The person who listed it gets an in-app notification with your name, firm, email and note. Nothing is emailed. Their contact details and deck then show here."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={send}>Send</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="di-firm">Your firm</FieldLabel><Input id="di-firm" value={firm} onChange={e => setFirm(e.target.value)} maxLength={120} /></Field>
        <Field><FieldLabel htmlFor="di-note">Note</FieldLabel><Textarea id="di-note" rows={3} value={note} onChange={e => setNote(e.target.value)} maxLength={1000} placeholder="What you would like to discuss" /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}

// ================================================================================================ public directory consent

type DirProfile = { mentors_on: boolean; startups_on: boolean; mentor: boolean; profile: { listed: boolean; headline: string; bio: string; linkedin: string; consented_at: number | null }; startups: { id: string; name: string; listed: boolean; listed_at: number | null }[] };

export function PortalDirectoryProfile() {
  const [d, setD] = useState<DirProfile | null>(null);
  const [p, setP] = useState<DirProfile['profile'] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<DirProfile>('/api/portal/directory-profile').then(r => { setD(r); setP(r.profile); }).catch(() => setD(null));
  useEffect(() => { load(); }, []);
  if (!d || (!d.mentor && !d.startups.length) || (!d.mentors_on && !d.startups_on)) return null;
  const saveMentor = async (listed: boolean) => {
    setBusy(true);
    try { await put('/api/portal/directory-profile', { ...p, listed }); ok(listed ? 'You are listed in the mentor directory' : 'Profile saved'); load(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const toggleStartup = async (id: string, listed: boolean) => { try { await put(`/api/portal/directory-profile/startups/${id}`, { listed }); load(); } catch (e) { fail(e); } };
  return (
    <section aria-labelledby="pd-h" className="flex flex-col gap-3">
      <h2 id="pd-h" className="text-lg font-semibold tracking-tight">Public directory</h2>
      {d.mentor && d.mentors_on && p && <Card><CardHeader><CardTitle className="text-base">Your mentor profile</CardTitle>
        <CardDescription>{d.profile.listed ? `Listed publicly since ${ago(d.profile.consented_at!)}. Visitors see your name, headline, bio, LinkedIn link and expertise, never your email or phone.` : 'Not listed. Turn it on to appear in the public mentor directory. Visitors see your name, headline, bio, LinkedIn link and expertise, never your email or phone.'}</CardDescription></CardHeader>
        <CardContent><FieldGroup>
          <Field><FieldLabel htmlFor="mp-h">Headline</FieldLabel><Input id="mp-h" value={p.headline} onChange={e => setP({ ...p, headline: e.target.value })} maxLength={120} placeholder="For example: Go-to-market for B2B SaaS" /></Field>
          <Field><FieldLabel htmlFor="mp-b">About you</FieldLabel><Textarea id="mp-b" rows={3} value={p.bio} onChange={e => setP({ ...p, bio: e.target.value })} maxLength={1200} /></Field>
          <Field><FieldLabel htmlFor="mp-l">LinkedIn</FieldLabel><Input id="mp-l" value={p.linkedin} onChange={e => setP({ ...p, linkedin: e.target.value })} maxLength={300} placeholder="https://www.linkedin.com/in/" /></Field>
        </FieldGroup></CardContent>
        <CardFooter className="gap-2">
          {d.profile.listed ? <><Button size="sm" disabled={busy} onClick={() => saveMentor(true)}>Save</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => saveMentor(false)}>Remove me from the directory</Button></>
            : <Button size="sm" disabled={busy || !p.headline.trim()} onClick={() => saveMentor(true)}>List me publicly</Button>}
        </CardFooter></Card>}
      {d.startups_on && d.startups.map(s => (
        <div key={s.id} className="flex items-center gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1"><p className="text-sm font-medium">{s.name} in the public startup directory</p>
            <p className="text-xs text-muted-foreground">{s.listed ? `Listed ${ago(s.listed_at!)}. Shows the name, sector, city, stage, website, description and programmes.` : 'Not listed. Shows the name, sector, city, stage, website, description and programmes; no contact details.'}</p></div>
          <Switch checked={s.listed} onCheckedChange={v => toggleStartup(s.id, v)} aria-label={`List ${s.name} publicly`} />
        </div>
      ))}
    </section>
  );
}

