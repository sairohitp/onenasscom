import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronDown, ChevronRight, ExternalLink, FileText, Mail, MoreHorizontal, Pencil, Plus, ThumbsDown, ThumbsUp, Trash2, Upload } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { api, del, patch, post, put, upload } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { ago, date, num, plural } from '@/lib/format';
import { compact, useMoney } from '@/lib/money';
import { linkClick, navigate } from '@/lib/router';
import { safeUrl } from '@/lib/sanitize';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { DirectoryPicker, EntityLink } from '@/components/app/fields';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { useConfirm } from '@/components/app/states';

// The organisation profile at the depth of the Tracxn company profile (Tracxn SRS section 8; features directory.profile and
// directory.profile-actions): a section navigator that lists only sections holding data, sections that load as they near
// view, one currency and number format for the whole profile, and per-section update requests and feedback.

export type KeyMetric = { key: string; label: string; value: number | null; currency?: string; text?: string | null; money?: boolean; ratio?: boolean; estimated?: boolean; series: { at: string; v: number | null; est?: number }[]; section: string };
export type Standing = { size: number; score: number; ranks: Record<'overall' | 'size' | 'execution' | 'growth' | 'team', number | null>; measures: Record<string, number | null> } | null;
export type Summary = {
  facts: any | null; has: Record<string, number>; sections: string[]; key_metrics: KeyMetric[]; chosen: string[];
  metric_catalogue: Record<string, { label: string; money?: boolean; pct?: boolean }>; standing: Standing; currencies: string[];
};
export const SECTION_TITLE: Record<string, string> = {
  key_metrics: 'Key metrics', about: 'About', structure: 'Corporate structure', market: 'Public market fundamentals', coverage: 'Coverage areas', ipo: 'IPO',
  funding: 'Funding and investors', valuation: 'Valuation', people: 'People', trademarks: 'Trademarks', competitors: 'Competitors', financials: 'Financials',
  cap_tables: 'Cap tables', documents: 'Documents', investments: 'Investments and acquisitions', comparables: 'Comparables', reports: 'Reports', news: 'News', similars: 'Explore similars',
};
const ORDER = Object.keys(SECTION_TITLE);
const SOURCES: Record<string, string> = { annual_report: 'Annual report', labour_filing: 'Labour filing', social_media: 'Social media', website: 'Website', app_store: 'App store', exchange: 'Stock exchange', filing: 'Regulatory filing', survey: 'Survey', manual: 'Staff entry' };
const STATUS: Record<string, string> = { active: 'Active', acquired: 'Acquired', acqui_hired: 'Acqui-hired', deadpooled: 'Deadpooled', public: 'Public' };
const NEWS: Record<string, string> = { all: 'All', company_update: 'Company updates', transaction: 'Transactions', partnership: 'Partnerships', people_movement: 'People movement', legal: 'Legal', other: 'Other' };
const GROUPS: Record<string, string> = { founder: 'Founders', fund: 'Funds', angel: 'Angels', corporate: 'Corporates', esop: 'ESOP pool', public: 'Public', other: 'Others' };
const FIN_LABEL: Record<string, string> = { revenue: 'Revenue from operations', other_income: 'Other income', expenses: 'Total expenses', employee_cost: 'Employee cost', ebitda: 'EBITDA', depreciation: 'Depreciation', finance_cost: 'Finance cost', profit_before_tax: 'Profit before tax', net_profit: 'Net profit', total_assets: 'Total assets', total_liabilities: 'Total liabilities', equity: 'Shareholders\' equity', cash: 'Cash and equivalents', borrowings: 'Borrowings' };
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED', 'JPY'];
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const pct = (v: number | null | undefined, d = 1) => v == null ? '' : `${(v * 100).toFixed(d)}%`;
const ratio = (v: number | null | undefined) => v == null ? '' : `${v.toFixed(1)}x`;
const ordinal = (n: number) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

/** LinkedIn mark in one colour (lucide no longer ships brand icons). */
function Linkedin(props: React.SVGProps<SVGSVGElement>) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9.5h4V21H3V9.5Zm7 0h3.8v1.6h.06c.53-1 1.83-2.06 3.77-2.06 4.03 0 4.77 2.65 4.77 6.1V21h-4v-5.2c0-1.24-.02-2.84-1.73-2.84-1.73 0-2 1.35-2 2.75V21h-4V9.5Z" /></svg>;
}

// ============================================================================================== data hooks

export function useProfile(id: string) {
  const [s, setS] = useState<Summary | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => { api<Summary>(`/api/organizations/${id}/profile`).then(setS).catch(fail); }, [id, v]);
  return { s, reload: () => setV(x => x + 1), version: v };
}
function useSection<T>(id: string, key: string, version: number, visible: boolean) {
  const [d, setD] = useState<T | null>(null);
  const [own, setOwn] = useState(0);
  useEffect(() => { if (visible) api<T>(`/api/organizations/${id}/profile/${key}`).then(setD).catch(fail); }, [id, key, version, own, visible]);
  return { d, reload: () => setOwn(x => x + 1) };
}
const items = (id: string, kind: string) => ({
  add: (b: Record<string, unknown>) => post(`/api/organizations/${id}/profile-items/${kind}`, b),
  save: (rid: string, b: Record<string, unknown>) => patch(`/api/organizations/${id}/profile-items/${kind}/${rid}`, b),
  remove: (rid: string) => del(`/api/organizations/${id}/profile-items/${kind}/${rid}`),
});

// ============================================================================================== shared pieces

/** One figure in the display currency and format; rupee totals from the server pass currency INR. */
export function Amount({ v, currency = 'INR', est, muted }: { v: number | null | undefined; currency?: string; est?: boolean | number; muted?: boolean }) {
  const { fmt } = useMoney();
  if (v == null) return <span className="text-muted-foreground">{muted ? '' : 'Undisclosed'}</span>;
  const f = fmt(v, currency);
  const t = <span className="tabular-nums">{f.text}{est ? <span className="text-muted-foreground"> est.</span> : null}</span>;
  return f.converted || f.missing ? <Tooltip><TooltipTrigger asChild>{t}</TooltipTrigger><TooltipContent>{f.missing ? `No ${currency} rate is set, so this shows in ${currency}` : `Originally ${compact(v, currency)}`}</TooltipContent></Tooltip> : t;
}
function Spark({ series, height = 28 }: { series: { at: string; v: number | null }[]; height?: number }) {
  const pts = series.filter(p => p.v != null);
  if (pts.length < 2) return <div style={{ height }} />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={pts} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}><Line type="monotone" dataKey="v" stroke="var(--foreground)" strokeWidth={1.5} dot={false} isAnimationActive={false} /></LineChart>
    </ResponsiveContainer>
  );
}
/** Score ring: where the company stands in its competitor set, 0 to 100. */
export function ScoreRing({ standing, size = 44 }: { standing: Standing; size?: number }) {
  if (!standing) return null;
  const r = size / 2 - 4, c = 2 * Math.PI * r, on = c * standing.score / 100;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex items-center gap-2 text-sm" aria-label={`Score ${standing.score} of 100`}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={4} />
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--primary)" strokeWidth={4} strokeDasharray={`${on} ${c}`} strokeLinecap="round" />
          </svg>
          <span className="flex flex-col leading-tight"><span className="font-semibold tabular-nums">{standing.score}</span><span className="text-xs text-muted-foreground">{ordinal(standing.ranks.overall!)} of {standing.size}</span></span>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">Rank within its {standing.size}-company competitor set, from four measures held in onenasscom: equity funding, latest revenue, employee growth over a year and people with a role on record. Measures not recorded are left out.</TooltipContent>
    </Tooltip>
  );
}
/** Currency and number format for every figure on the profile (T:8.11.6). */
export function CurrencyFormat() {
  const { show, setShow, format, setFormat, rates } = useMoney();
  const options = ['INR', ...rates.map(r => r.currency)];
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">Currency and format</span>
      <div className="flex gap-1.5">
        <Select value={options.includes(show) ? show : 'INR'} onValueChange={setShow}>
          <SelectTrigger size="sm" className="w-20" aria-label="Currency"><SelectValue /></SelectTrigger>
          <SelectContent>{options.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={format} onValueChange={v => setFormat(v as 'compact' | 'full')}>
          <SelectTrigger size="sm" className="flex-1" aria-label="Number format"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="compact">{show === 'INR' ? 'Lakh, crore' : 'K, M, B'}</SelectItem><SelectItem value="full">Full figure</SelectItem></SelectContent>
        </Select>
      </div>
    </div>
  );
}
function Stat({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border p-3"><span className="text-xs text-muted-foreground">{label}</span><span className="text-base font-semibold">{children}</span>{note && <span className="text-xs text-muted-foreground">{note}</span>}</div>;
}
function Source({ url, file, fileName }: { url?: string; file?: string | null; fileName?: string | null }) {
  const u = safeUrl(url ?? '');
  if (!u && !file) return null;
  return <span className="inline-flex gap-2">{file && <a href={`/api/files/${file}`} className="inline-flex items-center gap-1 underline-offset-4 hover:underline"><FileText className="size-3.5" />{fileName || 'Filing'}</a>}{u && <a href={u} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline-offset-4 hover:underline"><ExternalLink className="size-3.5" />Source</a>}</span>;
}
function Empty({ children }: { children: ReactNode }) { return <p className="text-sm text-muted-foreground">{children}</p>; }
function RowMenu({ onEdit, onDelete, label }: { onEdit?: () => void; onDelete?: () => void; label: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`${label} actions`}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onEdit && <DropdownMenuItem onSelect={onEdit}><Pencil /> Edit</DropdownMenuItem>}
        {onDelete && <DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 /> Delete</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
function useDelete(reload: () => void) {
  const [confirm, dialog] = useConfirm();
  const run = async (what: string, fn: () => Promise<unknown>) => {
    if (!await confirm({ title: `Delete ${what}?`, description: 'It is removed from the profile. The change is kept in the change log.', action: 'Delete', destructive: true })) return;
    try { await fn(); ok('Deleted'); reload(); } catch (e) { fail(e); }
  };
  return [run, dialog] as const;
}

// ---------------------------------------------------------------------------------------------- generic form

type FieldSpec = { k: string; label: string; type?: 'text' | 'number' | 'date' | 'url' | 'textarea' | 'select' | 'switch' | 'file' | 'org' | 'currency'; options?: Record<string, string>; hint?: string; required?: boolean; half?: boolean; max?: number };
function ItemDialog({ orgId, title, description, fields, initial, onClose, onSubmit, children }: {
  orgId: string; title: string; description?: string; fields: FieldSpec[]; initial: Record<string, any>; onClose: () => void; onSubmit: (v: Record<string, any>) => Promise<unknown>; children?: (v: Record<string, any>, set: (k: string, x: any) => void) => ReactNode;
}) {
  const [v, setV] = useState<Record<string, any>>(() => Object.fromEntries(fields.map(f => [f.k, initial[f.k] ?? (f.type === 'switch' ? false : f.type === 'currency' ? 'INR' : '')])).valueOf() as any);
  const [extra, setExtra] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: string, x: any) => setV(o => ({ ...o, [k]: x }));
  const missing = fields.some(f => f.required && (v[f.k] === '' || v[f.k] == null));
  const save = async () => {
    setBusy(true);
    const b: Record<string, any> = {};
    for (const f of fields) b[f.k] = f.type === 'number' ? (v[f.k] === '' ? null : Number(v[f.k])) : f.type === 'switch' ? !!v[f.k] : v[f.k] === '' ? null : v[f.k];
    try { await onSubmit({ ...b, ...extra }); onClose(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={title} description={description} className="sm:max-w-2xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || missing}>Save</Button></>}>
      <FieldGroup className="grid gap-4 sm:grid-cols-2">
        {fields.map(f => <FormField key={f.k} orgId={orgId} f={f} value={v[f.k]} onChange={x => set(f.k, x)} />)}
        {children && <div className="sm:col-span-2">{children({ ...v, ...extra }, (k, x) => setExtra(o => ({ ...o, [k]: x })))}</div>}
      </FieldGroup>
    </ResponsiveDialog>
  );
}
function FormField({ orgId, f, value, onChange }: { orgId: string; f: FieldSpec; value: any; onChange: (v: any) => void }) {
  const id = `pf-${f.k}`, wide = !f.half && (f.type === 'textarea' || f.type === 'file' || f.type === 'org');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [refs, setRefs] = useState<Record<string, { title: string; type?: 'organization' | 'person' }>>({});
  if (f.type === 'switch') return <Field orientation="horizontal" className="sm:col-span-2"><Switch id={id} checked={!!value} onCheckedChange={onChange} /><FieldLabel htmlFor={id} className="font-normal">{f.label}</FieldLabel></Field>;
  return (
    <Field className={wide ? 'sm:col-span-2' : ''}>
      <FieldLabel htmlFor={id}>{f.label}{f.required && <span className="text-muted-foreground"> (required)</span>}</FieldLabel>
      {f.type === 'textarea' ? <Textarea id={id} value={value ?? ''} maxLength={f.max ?? 2000} onChange={e => onChange(e.target.value)} />
        : f.type === 'select' || f.type === 'currency' ? (
          <Select value={value || ''} onValueChange={onChange}><SelectTrigger id={id} className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
            <SelectContent>{Object.entries(f.type === 'currency' ? Object.fromEntries(CURRENCIES.map(c => [c, c])) : f.options ?? {}).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
        ) : f.type === 'org' ? (
          <DirectoryPicker id={id} target="organizations" value={value ? [value] : []} refs={refs} onChange={(ids, hit: any) => { if (hit) setRefs({ [hit.id]: { title: hit.title ?? hit.name, type: 'organization' } }); onChange(ids[0] ?? ''); }} />
        ) : f.type === 'file' ? (
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm" disabled={busy}><label htmlFor={id} className="cursor-pointer"><Upload /> {value ? 'Replace file' : 'Upload file'}</label></Button>
            <input id={id} type="file" className="sr-only" onChange={async e => {
              const file = e.target.files?.[0]; if (!file) return; setBusy(true);
              try { const r = await upload(file, 'organization', orgId, 'Documents'); onChange(r.id); setName(r.name); } catch (er) { fail(er); } finally { setBusy(false); e.target.value = ''; }
            }} />
            <span className="truncate text-sm text-muted-foreground">{busy ? 'Uploading' : name || (value ? 'File attached' : 'No file')}</span>
            {value && <Button variant="ghost" size="sm" onClick={() => { onChange(''); setName(''); }}>Remove</Button>}
          </div>
        ) : <Input id={id} type={f.type === 'url' ? 'url' : f.type ?? 'text'} value={value ?? ''} max={f.type === 'date' ? today() : undefined} step={f.type === 'number' ? 'any' : undefined} maxLength={f.max ?? 300} placeholder={f.type === 'url' ? 'https://' : undefined} onChange={e => onChange(e.target.value)} />}
      {f.hint && <FieldDescription>{f.hint}</FieldDescription>}
    </Field>
  );
}

// ============================================================================================== the navigator

type Ctx = { id: string; name: string; s: Summary; version: number; reloadAll: () => void; staff: boolean; onAddPerson: () => void; go?: (k: string) => void };

export function ProfileNavigator(p: Omit<Ctx, 'staff'>) {
  const { me } = useApp();
  const ctx: Ctx = { ...p, staff: true };
  const [shown, setShown] = useState<string[]>([]);
  const [active, setActive] = useState('');
  const [emptyOpen, setEmptyOpen] = useState(false);
  const visible = ORDER.filter(k => p.s.has[k] || shown.includes(k) || k === 'about');
  const empty = ORDER.filter(k => !visible.includes(k) && !['reports', 'similars', 'comparables', 'key_metrics'].includes(k));
  useEffect(() => {
    const els = visible.map(k => document.getElementById(`sec-${k}`)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(es => { const v = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (v) setActive(v.target.id.slice(4)); }, { rootMargin: '-20% 0px -70% 0px' });
    els.forEach(e => io.observe(e));
    return () => io.disconnect();
  }, [visible.join()]);
  // Sections above the target load as they scroll past and grow, so the jump is repeated until the target stays put.
  const go = (k: string) => {
    setActive(k);
    let tries = 0, last = NaN;
    const step = () => { const el = document.getElementById(`sec-${k}`); if (!el) return; const top = el.getBoundingClientRect().top; if (Math.abs(top - last) < 2 || tries++ > 8) return; last = top; el.scrollIntoView({ block: 'start' }); setTimeout(step, 350); };
    step();
  };
  ctx.go = go;
  const reveal = (k: string) => { setShown(x => [...x, k]); setTimeout(() => go(k), 50); };
  void me;
  return (
    <div className="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label="Profile sections" className="hidden lg:block">
        <div className="sticky top-28 flex max-h-[calc(100vh-8rem)] flex-col gap-4 overflow-y-auto pb-4">
          <CurrencyFormat />
          <ul className="flex flex-col">{visible.map(k => (
            <li key={k}><button type="button" onClick={() => go(k)} aria-current={active === k ? 'true' : undefined}
              className={`w-full border-l-2 px-3 py-1.5 text-left text-sm ${active === k ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{SECTION_TITLE[k]}</button></li>
          ))}</ul>
          {!!empty.length && <div className="flex flex-col gap-1">
            <button type="button" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => setEmptyOpen(o => !o)} aria-expanded={emptyOpen}>{emptyOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} Add data to a section ({empty.length})</button>
            {emptyOpen && <ul className="flex flex-col">{empty.map(k => <li key={k}><button type="button" onClick={() => reveal(k)} className="w-full px-3 py-1 text-left text-xs text-muted-foreground hover:text-foreground">{SECTION_TITLE[k]}</button></li>)}</ul>}
          </div>}
        </div>
      </nav>
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3 lg:hidden">
          <CurrencyFormat />
          {!!empty.length && <Select onValueChange={reveal}><SelectTrigger size="sm" className="w-56"><SelectValue placeholder="Add data to a section" /></SelectTrigger><SelectContent>{empty.map(k => <SelectItem key={k} value={k}>{SECTION_TITLE[k]}</SelectItem>)}</SelectContent></Select>}
        </div>
        <ProfileAsk ctx={ctx} go={go} />
        {visible.map(k => <SectionShell key={k} k={k} ctx={ctx} />)}
      </div>
    </div>
  );
}

/** Section frame: lazy load, the data-update request and helpful / not helpful (T:8.13.3, 8.14.4). */
function SectionShell({ k, ctx }: { k: string; ctx: Ctx }) {
  const ref = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [asking, setAsking] = useState(false);
  const [vote, setVote] = useState<boolean | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: '800px 0px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  const feedback = async (helpful: boolean) => {
    try { await put(`/api/organizations/${ctx.id}/feedback/${k}`, { helpful }); setVote(helpful); ok('Thank you. Your feedback is recorded.'); } catch (e) { fail(e); }
  };
  const Body = BODIES[k];
  return (
    <section ref={ref} id={`sec-${k}`} className="scroll-mt-28" aria-labelledby={`sec-${k}-h`}>
      <Card>
        <CardHeader>
          <CardTitle id={`sec-${k}-h`} className="text-lg">{SECTION_TITLE[k]}</CardTitle>
          <CardAction className="flex items-center gap-1">
            <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Helpful" aria-pressed={vote === true} onClick={() => feedback(true)}><ThumbsUp className={vote === true ? 'fill-current' : ''} /></Button></TooltipTrigger><TooltipContent>Helpful</TooltipContent></Tooltip>
            <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Not helpful" aria-pressed={vote === false} onClick={() => feedback(false)}><ThumbsDown className={vote === false ? 'fill-current' : ''} /></Button></TooltipTrigger><TooltipContent>Not helpful</TooltipContent></Tooltip>
            <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>Request update</Button>
          </CardAction>
        </CardHeader>
        <CardContent>{near ? <Body ctx={ctx} /> : <Skeleton className="h-32 w-full" />}</CardContent>
      </Card>
      {asking && <SectionRequest ctx={ctx} k={k} onClose={() => setAsking(false)} />}
    </section>
  );
}
function SectionRequest({ ctx, k, onClose }: { ctx: Ctx; k: string; onClose: () => void }) {
  const [msg, setMsg] = useState('');
  const send = async () => { try { await post(`/api/organizations/${ctx.id}/section-update`, { section: k, message: msg }); ok('Request sent to the research queue'); onClose(); } catch (e) { fail(e); } };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Request an update to ${SECTION_TITLE[k]}`} description={`It joins Directory requests and the SPOC of ${ctx.name} is told.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={send}>Send request</Button></>}>
      <Field><FieldLabel htmlFor="sr-msg">What is missing or out of date</FieldLabel><Textarea id="sr-msg" value={msg} maxLength={2000} onChange={e => setMsg(e.target.value)} placeholder="For example: FY 2024-25 statements were filed in October" /></Field>
    </ResponsiveDialog>
  );
}

/** Ask bar answered from the profile itself; anything wider goes to the assistant (T:8.14.7). */
function ProfileAsk({ ctx, go }: { ctx: Ctx; go: (k: string) => void }) {
  const [q, setQ] = useState('');
  const [a, setA] = useState<{ text: string; section?: string } | null>(null);
  const { fmt } = useMoney();
  const fromInr = (v: number | null, c = 'INR') => v == null ? '' : fmt(v, c).text;
  const ask = () => {
    const t = q.toLowerCase(), m = (k: string) => ctx.s.key_metrics.find(x => x.key === k);
    const say = (km: KeyMetric | undefined, empty: string) => km && (km.value != null || km.text) ? `${km.label}: ${km.value != null ? (km.money ? fromInr(km.value, km.currency) : km.ratio ? ratio(km.value) : num(km.value)) : km.text}${km.value != null && km.text ? ` (${km.text})` : ''}${km.estimated ? ', an estimate' : ''}.` : empty;
    const rules: [RegExp, string, () => string][] = [
      [/fund|raise|raised|money/, 'funding', () => say(m('total_equity_funding'), `No funding rounds are recorded for ${ctx.name}.`) + (m('latest_round')?.text ? ` Latest round: ${m('latest_round')!.text}.` : '')],
      [/valu/, 'valuation', () => say(m('post_money'), 'No valuation is recorded.')],
      [/revenue|turnover|sales/, 'financials', () => say(m('annual_revenue'), 'No financial statements are recorded.')],
      [/employ|headcount|staff|team size/, 'people', () => say(m('employees'), 'No employee count is recorded.')],
      [/compet|rival|peer/, 'competitors', () => ctx.s.standing ? `${ctx.name} ranks ${ordinal(ctx.s.standing.ranks.overall!)} of ${ctx.s.standing.size} in its competitor set (score ${ctx.s.standing.score}).` : say(m('competitors'), 'No competitors are recorded.')],
      [/investor|backer|vc/, 'funding', () => say(m('investors'), 'No investors are recorded.')],
      [/market cap|share price|stock|listed|ticker/, 'market', () => ctx.s.facts?.ticker ? `Listed as ${ctx.s.facts.ticker}${ctx.s.facts.exchange ? ` on ${ctx.s.facts.exchange}` : ''}. ${say(m('market_cap'), '')}` : `${ctx.name} is not recorded as listed.`],
      [/acqui|exit/, 'investments', () => say(m('exit'), 'No exit is recorded.') + (m('investments')?.value ? ` It has ${plural(m('investments')!.value!, 'investment or acquisition', 'investments and acquisitions')} on record.` : '')],
      [/cap table|sharehold|stake|own/, 'cap_tables', () => ctx.s.has.cap_tables ? `${plural(ctx.s.has.cap_tables, 'cap table')} on record.` : 'No cap table is recorded.'],
      [/trademark|brand/, 'trademarks', () => ctx.s.has.trademarks ? `${plural(ctx.s.has.trademarks, 'trademark')} on record.` : 'No trademarks are recorded.'],
      [/news|announce/, 'news', () => ctx.s.has.news ? `${plural(ctx.s.has.news, 'news item')} on record.` : 'No news is recorded.'],
    ];
    const hit = rules.find(([re]) => re.test(t));
    setA(hit ? { text: hit[2](), section: hit[1] } : { text: `This profile has no answer to that. Ask the assistant, which searches all records.` });
  };
  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={e => { e.preventDefault(); if (q.trim()) ask(); }} aria-label={`Ask about ${ctx.name}`}>
        <InputGroup><InputGroupInput value={q} onChange={e => { setQ(e.target.value); setA(null); }} placeholder={`Ask about ${ctx.name}, for example: how much has it raised?`} aria-label="Question" maxLength={300} />
          <InputGroupAddon align="inline-end"><InputGroupButton type="submit" size="icon-xs" variant="default" aria-label="Ask" disabled={!q.trim()}><ArrowUp /></InputGroupButton></InputGroupAddon></InputGroup>
      </form>
      {a && <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
        <span className="min-w-0 flex-1">{a.text}</span>
        {a.section && ctx.s.has[a.section] ? <Button size="sm" variant="outline" onClick={() => go(a.section!)}>Go to {SECTION_TITLE[a.section]}</Button> : null}
        <Button size="sm" variant="ghost" onClick={() => navigate(`/assistant?q=${encodeURIComponent(`${q} (${ctx.name})`)}`)}>Ask the assistant</Button>
      </div>}
    </div>
  );
}

// ============================================================================================== sections

type Body = (p: { ctx: Ctx }) => ReactNode;

const KeyMetrics: Body = ({ ctx }) => {
  const { fmt } = useMoney();
  const fromInr = (v: number | null, c = 'INR') => v == null ? '' : fmt(v, c).text;
  const [curated, setCurated] = useState(false);
  const [custom, setCustom] = useState(false);
  const chosen = ctx.s.chosen.length ? ctx.s.chosen : ctx.s.key_metrics.map(m => m.key);
  const rows = ctx.s.key_metrics.filter(m => chosen.includes(m.key));
  const value = (m: KeyMetric) => curated && m.estimated ? null : m.text && m.value == null ? m.text : m.value == null ? null : m.money ? fromInr(m.value, m.currency) : m.ratio ? ratio(m.value) : num(m.value);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Field orientation="horizontal" className="w-auto"><Switch id="km-cur" checked={curated} onCheckedChange={setCurated} /><FieldLabel htmlFor="km-cur" className="font-normal">Curated figures only</FieldLabel></Field>
        <Button size="sm" variant="outline" onClick={() => setCustom(true)}>Customise</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(m => {
          const v = value(m);
          return (
            <button key={m.key} type="button" className="flex flex-col gap-1 rounded-lg border p-3 text-left hover:bg-muted/50" onClick={() => ctx.go?.(m.section)}>
              <span className="text-xs text-muted-foreground">{m.label}</span>
              <span className="text-base font-semibold tabular-nums">{v ?? <span className="font-normal text-muted-foreground">{curated && m.estimated ? 'Estimate hidden' : 'Not recorded'}</span>}{v && m.estimated && !curated ? <span className="text-xs font-normal text-muted-foreground"> est.</span> : null}</span>
              {m.text && m.value != null && <span className="text-xs text-muted-foreground">{m.text}</span>}
              <Spark series={curated ? m.series.filter(p => !p.est) : m.series} />
            </button>
          );
        })}
      </div>
      {custom && <ItemDialog orgId={ctx.id} title="Choose key metrics" description="Pick the measures shown here for everyone. Leave all ticked to show the standard set." fields={[]} initial={{}} onClose={() => setCustom(false)}
        onSubmit={async (v) => { await put(`/api/organizations/${ctx.id}/facts`, { key_metrics: v.keys ?? chosen }); ok('Key metrics saved'); ctx.reloadAll(); }}>
        {(v, set) => <div className="grid gap-2 sm:grid-cols-2">{ctx.s.key_metrics.map(m => { const cur: string[] = v.keys ?? chosen; return <Field key={m.key} orientation="horizontal"><Checkbox id={`km-${m.key}`} checked={cur.includes(m.key)} onCheckedChange={c => set('keys', c ? [...cur, m.key] : cur.filter(x => x !== m.key))} /><FieldLabel htmlFor={`km-${m.key}`} className="font-normal">{m.label}</FieldLabel></Field>; })}</div>}
      </ItemDialog>}
    </div>
  );
};

const About: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'about', ctx.version, true);
  const [edit, setEdit] = useState(false);
  const [entity, setEntity] = useState<any>(null);
  const [filters, setFilters] = useState<{ fin: boolean; emp: boolean }>({ fin: false, emp: false });
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-40 w-full" />;
  const o = d.organization, f = d.facts ?? {};
  const ents = d.entities.filter((e: any) => (!filters.fin || e.statements > 0) && (!filters.emp || e.employees != null));
  const contacts: [string, ReactNode][] = [
    ['Website', safeUrl(o.website) ? <a href={safeUrl(o.website)!} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{o.website.replace(/^https?:\/\//, '')}</a> : null],
    ['Email', f.email ? <a href={`mailto:${f.email}`} className="underline-offset-4 hover:underline">{f.email}</a> : null], ['Phone', f.phone || null],
    ['LinkedIn', safeUrl(o.linkedin) ? <a href={safeUrl(o.linkedin)!} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">Profile</a> : null],
    ['X (Twitter)', safeUrl(f.twitter) ? <a href={safeUrl(f.twitter)!} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">Profile</a> : null],
    ['Address', [o.city, o.state, o.country].filter(Boolean).join(', ') || null], ['Status', STATUS[f.status ?? 'active']], ['First recorded', o.first_on ? date(new Date(o.first_on).toISOString()) : date(new Date(o.created_at).toISOString())],
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          {f.short_description && <p className="font-medium">{f.short_description}</p>}
          <p className="whitespace-pre-line text-sm text-muted-foreground">{o.description || 'No description yet.'}</p>
          <p className="text-sm">{[o.sector, o.sub_sector].filter(Boolean).join(' > ') || 'Sector not set'}</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setEdit(true)}><Pencil /> Edit</Button>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{contacts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid grid-cols-[7rem_1fr] gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
      <div>
        <h3 className="mb-2 text-sm font-medium">Key people</h3>
        {!d.key_people.length ? <Empty>No founders or leaders on record. <Button variant="link" className="h-auto p-0" onClick={ctx.onAddPerson}>Add a person</Button></Empty> : (
          <ul className="grid gap-2 sm:grid-cols-2">{d.key_people.map((p: any) => (
            <li key={p.id} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
              <div className="min-w-0 flex-1"><EntityLink id={p.id} type="person">{p.full_name}</EntityLink><p className="truncate text-xs text-muted-foreground">{p.is_founder ? 'Founder' : ''}{p.is_founder && p.designation ? ', ' : ''}{p.designation}</p></div>
              {safeUrl(p.linkedin) && <Button variant="ghost" size="icon-sm" asChild aria-label={`${p.full_name} on LinkedIn`}><a href={safeUrl(p.linkedin)!} target="_blank" rel="noopener noreferrer"><Linkedin /></a></Button>}
              {p.email && <Button variant="ghost" size="icon-sm" asChild aria-label={`Email ${p.full_name}`}><a href={`mailto:${p.email}`}><Mail /></a></Button>}
            </li>))}</ul>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Facet title="Mobile apps" empty="None recorded">{f.mobile_apps?.map((a: any, i: number) => <li key={i}>{safeUrl(a.url) ? <a href={safeUrl(a.url)!} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{a.name}</a> : a.name} <span className="text-muted-foreground">{a.platform === 'ios' ? 'iOS' : a.platform === 'android' ? 'Android' : ''}</span></li>)}</Facet>
        <Facet title="Subsidiaries" empty="None recorded">{d.subsidiaries.map((x: any) => <li key={x.id}><EntityLink id={x.id} type="organization">{x.name}</EntityLink></li>)}</Facet>
        <Facet title="Technologies" empty="None recorded">{d.technologies.map((t: string) => <li key={t}>{t}</li>)}</Facet>
        <Facet title="Vendors" empty="None recorded">{f.vendors?.map((v: string) => <li key={v}>{v}</li>)}</Facet>
      </div>
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium">Legal entities</h3>
          <div className="flex flex-wrap items-center gap-3">
            <Field orientation="horizontal" className="w-auto"><Checkbox id="le-fin" checked={filters.fin} onCheckedChange={c => setFilters({ ...filters, fin: !!c })} /><FieldLabel htmlFor="le-fin" className="font-normal">Has financials</FieldLabel></Field>
            <Field orientation="horizontal" className="w-auto"><Checkbox id="le-emp" checked={filters.emp} onCheckedChange={c => setFilters({ ...filters, emp: !!c })} /><FieldLabel htmlFor="le-emp" className="font-normal">Has employee count</FieldLabel></Field>
            <Button size="sm" variant="outline" onClick={() => setEntity({})}><Plus /> Add entity</Button>
          </div>
        </div>
        {!d.entities.length ? <Empty>No legal entities. Add the registered company behind {ctx.name}, so financial statements can be filed against it.</Empty> : (
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader className="bg-muted"><TableRow><TableHead>Entity</TableHead><TableHead>Registration</TableHead><TableHead>Location</TableHead><TableHead>Incorporated</TableHead><TableHead className="text-right">Employees</TableHead><TableHead>Latest financials</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
            <TableBody>{ents.map((e: any) => <TableRow key={e.id}>
              <TableCell className="font-medium">{e.name}</TableCell><TableCell className="tabular-nums">{e.registration_no}</TableCell><TableCell>{e.location}</TableCell>
              <TableCell className="tabular-nums">{e.incorporated_on ? date(e.incorporated_on) : ''}</TableCell><TableCell className="text-right tabular-nums">{e.employees != null ? num(e.employees) : ''}</TableCell>
              <TableCell>{e.latest_period ?? <span className="text-muted-foreground">None</span>}</TableCell>
              <TableCell><RowMenu label={e.name} onEdit={() => setEntity(e)} onDelete={() => run(e.name, () => items(ctx.id, 'entities').remove(e.id))} /></TableCell>
            </TableRow>)}</TableBody>
          </Table></div>
        )}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-medium">Website capture</h3>
        {f.capture_file_id ? <figure className="space-y-1"><img src={`/api/files/${f.capture_file_id}`} alt={`${ctx.name} website as captured on ${f.capture_on}`} className="max-h-80 rounded-lg border object-contain" /><figcaption className="text-xs text-muted-foreground">Captured {date(f.capture_on)}</figcaption></figure> : <Empty>No capture yet. Upload a screenshot of the website under Edit.</Empty>}
      </div>
      {edit && <AboutDialog ctx={ctx} o={o} f={f} onClose={() => setEdit(false)} onDone={() => { reload(); ctx.reloadAll(); }} />}
      {entity && <EntityDialog ctx={ctx} e={entity} entities={d.entities} onClose={() => setEntity(null)} onDone={() => { reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
};
function Facet({ title, empty, children }: { title: string; empty: string; children?: ReactNode[] }) {
  return <div><h3 className="mb-1 text-sm font-medium">{title}</h3>{children?.length ? <ul className="space-y-0.5 text-sm">{children}</ul> : <Empty>{empty}</Empty>}</div>;
}
function AboutDialog({ ctx, o, f, onClose, onDone }: { ctx: Ctx; o: any; f: any; onClose: () => void; onDone: () => void }) {
  const [apps, setApps] = useState<{ name: string; platform: string; url: string }[]>(f.mobile_apps ?? []);
  return (
    <ItemDialog orgId={ctx.id} title={`Edit About for ${ctx.name}`} description="Name, sector, website and description are edited under Edit details." onClose={onClose}
      fields={[
        { k: 'status', label: 'Operating status', type: 'select', options: STATUS, half: true }, { k: 'short_description', label: 'One-line description', max: 300 },
        { k: 'email', label: 'Contact email', half: true }, { k: 'phone', label: 'Contact phone', half: true, max: 40 }, { k: 'twitter', label: 'X (Twitter) link', type: 'url' },
        { k: 'vendors', label: 'Vendors', hint: 'Separate with commas.' }, { k: 'capture_file_id', label: 'Website capture (image)', type: 'file' }, { k: 'capture_on', label: 'Captured on', type: 'date', half: true },
      ]}
      initial={{ ...f, status: f.status ?? 'active', vendors: (f.vendors ?? []).join(', ') }}
      onSubmit={async v => { await put(`/api/organizations/${ctx.id}/facts`, { ...v, vendors: String(v.vendors ?? '').split(',').map((s: string) => s.trim()).filter(Boolean), mobile_apps: apps }); ok('About saved'); onDone(); }}>
      {() => <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Mobile apps</span>
        {apps.map((a, i) => <div key={i} className="grid grid-cols-[1fr_7rem_1fr_auto] gap-2">
          <Input aria-label="App name" value={a.name} onChange={e => setApps(apps.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="App name" />
          <Select value={a.platform} onValueChange={p => setApps(apps.map((x, j) => j === i ? { ...x, platform: p } : x))}><SelectTrigger aria-label="Platform"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="android">Android</SelectItem><SelectItem value="ios">iOS</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent></Select>
          <Input aria-label="Store link" value={a.url} onChange={e => setApps(apps.map((x, j) => j === i ? { ...x, url: e.target.value } : x))} placeholder="https://" />
          <Button variant="ghost" size="icon-sm" aria-label="Remove app" onClick={() => setApps(apps.filter((_, j) => j !== i))}><Trash2 /></Button>
        </div>)}
        <Button variant="outline" size="sm" className="self-start" onClick={() => setApps([...apps, { name: '', platform: 'android', url: '' }])}><Plus /> Add app</Button>
      </div>}
    </ItemDialog>
  );
}
function EntityDialog({ ctx, e, entities, onClose, onDone }: { ctx: Ctx; e: any; entities: any[]; onClose: () => void; onDone: () => void }) {
  const parents = Object.fromEntries([['', 'None (top of the group)'], ...entities.filter(x => x.id !== e.id).map(x => [x.id, x.name])]);
  return <ItemDialog orgId={ctx.id} title={e.id ? `Edit ${e.name}` : 'Add a legal entity'} onClose={onClose} initial={{ ...e, parent_entity_id: e.parent_entity_id ?? '' }}
    fields={[{ k: 'name', label: 'Registered name', required: true }, { k: 'registration_no', label: 'CIN or registration number', half: true, max: 40 }, { k: 'location', label: 'Registered location', half: true },
      { k: 'incorporated_on', label: 'Incorporated on', type: 'date', half: true }, { k: 'parent_entity_id', label: 'Held by', type: 'select', options: parents, half: true },
      { k: 'shares_held', label: 'Per cent held by that entity', type: 'number', half: true }, { k: 'employees', label: 'Employees', type: 'number', half: true }, { k: 'employees_on', label: 'Employee count as of', type: 'date', half: true }]}
    onSubmit={async v => { const b = { ...v, parent_entity_id: v.parent_entity_id || null }; e.id ? await items(ctx.id, 'entities').save(e.id, b) : await items(ctx.id, 'entities').add(b); ok('Entity saved'); onDone(); }} />;
}

const Structure: Body = ({ ctx }) => {
  const { d } = useSection<any>(ctx.id, 'structure', ctx.version, true);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!d) return <Skeleton className="h-32 w-full" />;
  const kids = (pid: string | null) => d.entities.filter((e: any) => (e.parent_entity_id ?? null) === pid || (pid === null && e.parent_entity_id && !d.entities.some((x: any) => x.id === e.parent_entity_id)));
  const Node = ({ e, depth }: { e: any; depth: number }): ReactNode => {
    const ch = d.entities.filter((x: any) => x.parent_entity_id === e.id), isOpen = open[e.id] ?? depth < 1;
    return <>
      <TableRow>
        <TableCell style={{ paddingLeft: `${0.75 + depth * 1.25}rem` }}>
          <span className="inline-flex items-center gap-1">{ch.length ? <Button variant="ghost" size="icon-sm" aria-label={isOpen ? 'Collapse' : 'Expand'} aria-expanded={isOpen} onClick={() => setOpen({ ...open, [e.id]: !isOpen })}>{isOpen ? <ChevronDown /> : <ChevronRight />}</Button> : <span className="inline-block w-8" />}<span className="font-medium">{e.name}</span></span>
        </TableCell>
        <TableCell className="text-right tabular-nums">{e.shares_held != null ? `${e.shares_held}%` : ''}</TableCell><TableCell>{e.location}</TableCell>
        <TableCell className="text-right">{e.revenue != null ? <><Amount v={e.revenue} currency={e.currency} /> <span className="text-xs text-muted-foreground">{e.period}</span></> : ''}</TableCell>
        <TableCell className="text-right tabular-nums">{e.employees != null ? num(e.employees) : ''}</TableCell>
      </TableRow>
      {isOpen && ch.map((c: any) => <Node key={c.id} e={c} depth={depth + 1} />)}
    </>;
  };
  return (
    <div className="flex flex-col gap-4">
      {(d.parent || d.children.length > 0) && <p className="text-sm">{d.parent && <>Part of <EntityLink id={d.parent.id} type="organization">{d.parent.name}</EntityLink>. </>}{d.children.length > 0 && <>Group organisations: {d.children.map((c: any, i: number) => <span key={c.id}>{i > 0 && ', '}<EntityLink id={c.id} type="organization">{c.name}</EntityLink></span>)}.</>}</p>}
      {!d.entities.length ? <Empty>No legal entities. Add them under About, Legal entities.</Empty> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>Entity</TableHead><TableHead className="text-right">Shares held</TableHead><TableHead>Location</TableHead><TableHead className="text-right">Latest revenue</TableHead><TableHead className="text-right">Employees</TableHead></TableRow></TableHeader>
          <TableBody>{kids(null).map((e: any) => <Node key={e.id} e={e} depth={0} />)}</TableBody>
        </Table></div>
      )}
    </div>
  );
};

/** Add a dated measure (employees, price, market share and others) with its source. */
function MetricDialog({ ctx, metrics, initial, onClose, onDone }: { ctx: Ctx; metrics: string[]; initial?: any; onClose: () => void; onDone: () => void }) {
  const cat = ctx.s.metric_catalogue;
  return <ItemDialog orgId={ctx.id} title={initial?.id ? 'Edit figure' : 'Add a figure'} description="Enter the value as of a date, with where it came from. Per cent measures are entered as a fraction, 0.42 for 42%." onClose={onClose}
    initial={{ metric: metrics[0], as_of: today(), source: 'manual', currency: '', ...initial }}
    fields={[{ k: 'metric', label: 'Measure', type: 'select', options: Object.fromEntries(metrics.map(m => [m, cat[m]?.label ?? m])), required: true, half: true }, { k: 'as_of', label: 'As of', type: 'date', required: true, half: true },
      { k: 'value', label: 'Value', type: 'number', required: true, half: true }, { k: 'currency', label: 'Currency (money measures)', type: 'select', options: { '': 'Not money', ...Object.fromEntries(CURRENCIES.map(c => [c, c])) }, half: true },
      { k: 'source', label: 'Source', type: 'select', options: SOURCES, half: true }, { k: 'source_url', label: 'Source link', type: 'url', half: true }, { k: 'estimated', label: 'This is an estimate', type: 'switch' }]}
    onSubmit={async v => { initial?.id ? await items(ctx.id, 'metrics').save(initial.id, v) : await items(ctx.id, 'metrics').add(v); ok('Figure saved'); onDone(); }} />;
}

const RANGES: [string, number | 'ytd' | 'all'][] = [['1M', 30], ['3M', 91], ['6M', 182], ['YTD', 'ytd'], ['1Y', 365], ['3Y', 1095], ['5Y', 1826], ['All', 'all']];
const Market: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'market', ctx.version, true);
  const { d: cmp } = useSection<any>(ctx.id, 'comparables', ctx.version, true);
  const [range, setRange] = useState('1Y');
  const [adding, setAdding] = useState(false);
  const [listing, setListing] = useState(false);
  if (!d) return <Skeleton className="h-40 w-full" />;
  const last = (m: string) => d.points.filter((p: any) => p.metric === m).pop();
  const price = d.points.filter((p: any) => p.metric === 'share_price');
  const lp = price[price.length - 1];
  const r = RANGES.find(x => x[0] === range)![1];
  const from = !lp ? '' : r === 'all' ? '' : r === 'ytd' ? `${lp.as_of.slice(0, 4)}-01-01` : new Date(Date.parse(lp.as_of) - (r as number) * 86400e3).toISOString().slice(0, 10);
  const series = price.filter((p: any) => p.as_of >= from).map((p: any) => ({ at: p.as_of, v: p.value }));
  const change = series.length > 1 ? series[series.length - 1].v / series[0].v - 1 : null;
  const self = cmp?.rows?.find((x: any) => x.self);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">{d.ticker ? <><span className="font-medium">{d.ticker}</span>{d.exchange && <span className="text-muted-foreground"> on {d.exchange}</span>}</> : <span className="text-muted-foreground">No ticker recorded.</span>}</p>
        <p className="text-sm text-muted-foreground">Prices are not fed from the exchange. Staff record each figure with its date and source under Metrics.</p>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setListing(true)}><Pencil /> Listing</Button><Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Add figure</Button></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Share price" note={lp ? `As of ${date(lp.as_of)}` : undefined}>{lp ? <Amount v={lp.value} currency={lp.currency || 'INR'} /> : <span className="font-normal text-muted-foreground">Not recorded</span>}</Stat>
        <Stat label="Market capitalisation" note={last('market_cap') ? `As of ${date(last('market_cap').as_of)}` : undefined}>{last('market_cap') ? <Amount v={last('market_cap').value} currency={last('market_cap').currency || 'INR'} /> : <span className="font-normal text-muted-foreground">Not recorded</span>}</Stat>
        <Stat label="Enterprise value" note={last('enterprise_value') ? `As of ${date(last('enterprise_value').as_of)}` : undefined}>{last('enterprise_value') ? <Amount v={last('enterprise_value').value} currency={last('enterprise_value').currency || 'INR'} /> : <span className="font-normal text-muted-foreground">Not recorded</span>}</Stat>
        <Stat label="52-week range">{d.range52 ? <span className="tabular-nums">{compact(d.range52.low, lp?.currency || 'INR')} to {compact(d.range52.high, lp?.currency || 'INR')}</span> : <span className="font-normal text-muted-foreground">Not enough prices</span>}</Stat>
      </div>
      {price.length > 1 && <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup type="single" size="sm" variant="outline" value={range} onValueChange={v => v && setRange(v)} aria-label="Range">{RANGES.map(([k]) => <ToggleGroupItem key={k} value={k}>{k}</ToggleGroupItem>)}</ToggleGroup>
          {change != null && <span className="text-sm tabular-nums">{change >= 0 ? '+' : ''}{pct(change)} over {range}</span>}
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="at" tickLine={false} axisLine={false} fontSize={11} minTickGap={40} /><YAxis tickLine={false} axisLine={false} fontSize={11} width={56} domain={['auto', 'auto']} />
            <RTooltip formatter={(v: any) => compact(Number(v), lp?.currency || 'INR')} labelFormatter={(l: any) => date(String(l))} />
            <Line type="monotone" dataKey="v" name="Price" stroke="var(--foreground)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>}
      {self && <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-muted"><TableRow><TableHead>Fundamental</TableHead><TableHead className="text-right">Value</TableHead></TableRow></TableHeader>
        <TableBody>
          <TableRow><TableCell>Revenue (latest statement{self.period ? `, ${date(self.period)}` : ''})</TableCell><TableCell className="text-right"><Amount v={self.revenue} muted /></TableCell></TableRow>
          <TableRow><TableCell>EBITDA</TableCell><TableCell className="text-right"><Amount v={self.ebitda} muted /></TableCell></TableRow>
          <TableRow><TableCell>EV / revenue</TableCell><TableCell className="text-right tabular-nums">{ratio(self.ev_revenue)}</TableCell></TableRow>
          <TableRow><TableCell>EV / EBITDA</TableCell><TableCell className="text-right tabular-nums">{ratio(self.ev_ebitda)}</TableCell></TableRow>
          <TableRow><TableCell>Price / earnings</TableCell><TableCell className="text-right tabular-nums">{ratio(self.pe)}</TableCell></TableRow>
        </TableBody>
      </Table></div>}
      {adding && <MetricDialog ctx={ctx} metrics={['share_price', 'market_cap', 'enterprise_value']} onClose={() => setAdding(false)} onDone={() => { reload(); ctx.reloadAll(); }} />}
      {listing && <ItemDialog orgId={ctx.id} title="Listing" onClose={() => setListing(false)} initial={{ ticker: d.ticker, exchange: d.exchange }} fields={[{ k: 'ticker', label: 'Ticker', half: true, max: 20 }, { k: 'exchange', label: 'Exchange', half: true, max: 40 }]}
        onSubmit={async v => { await put(`/api/organizations/${ctx.id}/facts`, { ticker: v.ticker ?? '', exchange: v.exchange ?? '' }); ok('Listing saved'); reload(); ctx.reloadAll(); }} />}
    </div>
  );
};

const Coverage: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'coverage', ctx.version, true);
  const [edit, setEdit] = useState(false);
  if (!d) return <Skeleton className="h-20 w-full" />;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <dl className="grid flex-1 gap-2">
          <div className="grid grid-cols-[9rem_1fr] gap-2"><dt className="text-muted-foreground">Primary market</dt><dd>{[d.sector, d.sub_sector].filter(Boolean).join(' > ') || 'Not set'}</dd></div>
          <div className="grid grid-cols-[9rem_1fr] gap-2"><dt className="text-muted-foreground">Other markets</dt><dd>{d.other_markets.length ? <ul>{d.other_markets.map((m: string) => <li key={m}>{m}</li>)}</ul> : 'None recorded'}</dd></div>
          <div className="grid grid-cols-[9rem_1fr] gap-2"><dt className="text-muted-foreground">Geographies served</dt><dd>{d.geographies.length ? d.geographies.join(', ') : 'None recorded'}</dd></div>
          <div className="grid grid-cols-[9rem_1fr] gap-2"><dt className="text-muted-foreground">Based in</dt><dd>{d.home || 'Not set'}</dd></div>
        </dl>
        <Button size="sm" variant="outline" onClick={() => setEdit(true)}><Pencil /> Edit</Button>
      </div>
      {edit && <ItemDialog orgId={ctx.id} title="Coverage areas" description="One market per line, written as a path, for example Fintech > Payments > UPI." onClose={() => setEdit(false)}
        initial={{ other_markets: d.other_markets.join('\n'), geographies: d.geographies.join(', ') }}
        fields={[{ k: 'other_markets', label: 'Other markets', type: 'textarea' }, { k: 'geographies', label: 'Geographies served', hint: 'Countries or regions, separated by commas.' }]}
        onSubmit={async v => { await put(`/api/organizations/${ctx.id}/facts`, { other_markets: String(v.other_markets ?? '').split('\n').map((s: string) => s.trim()).filter(Boolean), geographies: String(v.geographies ?? '').split(',').map((s: string) => s.trim()).filter(Boolean) }); ok('Coverage saved'); reload(); ctx.reloadAll(); }} />}
    </div>
  );
};

const Ipo: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'ipo', ctx.version, true);
  const [edit, setEdit] = useState(false);
  if (!d) return <Skeleton className="h-20 w-full" />;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Listed on">{d.ipo_on ? date(d.ipo_on) : <span className="font-normal text-muted-foreground">Not listed</span>}</Stat>
          <Stat label="Exchange and ticker">{[d.exchange, d.ticker].filter(Boolean).join(', ') || <span className="font-normal text-muted-foreground">Not recorded</span>}</Stat>
          <Stat label="Issue price"><Amount v={d.ipo_price} currency={d.ipo_currency} /></Stat>
          <Stat label="Amount raised"><Amount v={d.ipo_raised} currency={d.ipo_currency} /></Stat>
        </div>
        <Button size="sm" variant="outline" onClick={() => setEdit(true)}><Pencil /> Edit</Button>
      </div>
      {d.ipo_notes && <p className="whitespace-pre-line text-sm text-muted-foreground">{d.ipo_notes}</p>}
      {edit && <ItemDialog orgId={ctx.id} title="IPO" onClose={() => setEdit(false)} initial={d}
        fields={[{ k: 'ipo_on', label: 'Listing date', type: 'date', half: true }, { k: 'ipo_currency', label: 'Currency', type: 'currency', half: true }, { k: 'ipo_price', label: 'Issue price per share', type: 'number', half: true },
          { k: 'ipo_raised', label: 'Amount raised', type: 'number', half: true }, { k: 'ticker', label: 'Ticker', half: true, max: 20 }, { k: 'exchange', label: 'Exchange', half: true, max: 40 }, { k: 'ipo_notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async v => { await put(`/api/organizations/${ctx.id}/facts`, { ...v, ticker: v.ticker ?? '', exchange: v.exchange ?? '', ipo_notes: v.ipo_notes ?? '' }); ok('IPO saved'); reload(); ctx.reloadAll(); }} />}
    </div>
  );
};

export type RoundRow = { id: string; round: string; announced_on: string | null; amount: number | null; currency: string; estimated: number; investors: string; source_url: string; pre_money: number | null; post_money: number | null;
  revenue_ttm: number | null; ev_ebitda: number | null; lead_investors: string; facilitators: string; is_grant: number; file_id: string | null; file_name?: string; ev_revenue: number | null; linked: { investor_id: string; name: string; lead: number }[]; cap_table: { id: string; as_of: string } | null };
const Funding: Body = ({ ctx }) => {
  const { d, reload } = useSection<{ rounds: RoundRow[]; summary: any }>(ctx.id, 'funding', ctx.version, true);
  const [noGrants, setNoGrants] = useState(false);
  const [edit, setEdit] = useState<Partial<RoundRow> | null>(null);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-40 w-full" />;
  const rows = d.rounds.filter(r => !noGrants || !r.is_grant), s = d.summary;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Funding rounds" note={s.rounds.breakdown}>{num(s.rounds.value)}</Stat>
        <Stat label="Total equity funding" note={s.funding.missing ? `${plural(s.funding.missing, 'round')} left out: no rate for its currency` : s.funding.breakdown}><Amount v={s.funding.value} /></Stat>
        <Stat label="Investors" note={s.investors.breakdown}>{num(s.investors.value)}</Stat>
        <Stat label="Latest EV / revenue" note={s.ev_revenue.breakdown}>{s.ev_revenue.value != null ? ratio(s.ev_revenue.value) : <span className="font-normal text-muted-foreground">Not enough data</span>}</Stat>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Field orientation="horizontal" className="w-auto"><Switch id="fd-grants" checked={noGrants} onCheckedChange={setNoGrants} /><FieldLabel htmlFor="fd-grants" className="font-normal">Exclude grants</FieldLabel></Field>
        <Button size="sm" variant="outline" onClick={() => setEdit({ currency: 'INR' })}><Plus /> Add round</Button>
      </div>
      {!rows.length ? <Empty>No rounds recorded.</Empty> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>Date</TableHead><TableHead>Round</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Pre-money</TableHead><TableHead className="text-right">Post-money</TableHead>
            <TableHead className="text-right">Revenue (TTM)</TableHead><TableHead className="text-right">EV / revenue</TableHead><TableHead className="text-right">EV / EBITDA</TableHead><TableHead>Investors</TableHead><TableHead>Facilitator</TableHead><TableHead>Sources</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
          <TableBody>{rows.map(r => {
            const leads = new Set([...r.linked.filter(l => l.lead).map(l => l.name.toLowerCase()), ...r.lead_investors.split(',').map(x => x.trim().toLowerCase()).filter(Boolean)]);
            const names = [...new Map([...r.linked.map(l => [l.name.toLowerCase(), { name: l.name, id: l.investor_id }] as const), ...r.investors.split(',').map(x => x.trim()).filter(Boolean).map(n => [n.toLowerCase(), { name: n, id: '' }] as const)]).values()];
            const srcCount = (r.source_url ? 1 : 0) + (r.file_id ? 1 : 0);
            return <TableRow key={r.id}>
              <TableCell className="tabular-nums">{r.announced_on ? date(r.announced_on) : 'Not dated'}</TableCell>
              <TableCell className="font-medium">{r.round}{!!r.is_grant && <Badge variant="outline" className="ml-1 font-normal">Grant</Badge>}{r.cap_table && <span className="block text-xs font-normal text-muted-foreground">Cap table {date(r.cap_table.as_of)}</span>}</TableCell>
              <TableCell className="text-right"><Amount v={r.amount} currency={r.currency} est={r.estimated} /></TableCell>
              <TableCell className="text-right"><Amount v={r.pre_money} currency={r.currency} muted /></TableCell><TableCell className="text-right"><Amount v={r.post_money} currency={r.currency} muted /></TableCell>
              <TableCell className="text-right"><Amount v={r.revenue_ttm} currency={r.currency} muted /></TableCell><TableCell className="text-right tabular-nums">{ratio(r.ev_revenue)}</TableCell><TableCell className="text-right tabular-nums">{ratio(r.ev_ebitda)}</TableCell>
              <TableCell className="min-w-48 whitespace-normal text-sm">{names.map((n, i) => <span key={n.name}>{i > 0 && ', '}{n.id ? <EntityLink id={n.id} type="organization">{n.name}</EntityLink> : n.name}{leads.has(n.name.toLowerCase()) && <span className="text-muted-foreground"> (lead)</span>}</span>)}</TableCell>
              <TableCell className="whitespace-normal text-sm">{r.facilitators}</TableCell>
              <TableCell className="text-sm">{srcCount ? <span className="flex flex-col gap-0.5"><span className="text-xs text-muted-foreground">{plural(srcCount, 'source')}</span><Source url={r.source_url} file={r.file_id} fileName={r.file_name} /></span> : <span className="text-muted-foreground">None</span>}</TableCell>
              <TableCell><RowMenu label={r.round} onEdit={() => setEdit(r)} onDelete={() => run(`the ${r.round} round`, () => del(`/api/org-rounds/${r.id}`))} /></TableCell>
            </TableRow>;
          })}</TableBody>
        </Table></div>
      )}
      {edit && <RoundDialog ctx={ctx} r={edit} onClose={() => setEdit(null)} onDone={() => { reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
};
function RoundDialog({ ctx, r, onClose, onDone }: { ctx: Ctx; r: Partial<RoundRow>; onClose: () => void; onDone: () => void }) {
  const [linked, setLinked] = useState<{ id: string; name: string; lead: boolean }[]>((r.linked ?? []).map(l => ({ id: l.investor_id, name: l.name, lead: !!l.lead })));
  return <ItemDialog orgId={ctx.id} title={r.id ? `Edit ${r.round}` : 'Add a funding round'} description="Enter full amounts in the round's own currency, for example 25000000 for 2.5 crore. A round that has happened cannot be dated in the future." onClose={onClose}
    initial={{ ...r, is_grant: !!r.is_grant, estimated: !!r.estimated, file_id: r.file_id ?? '' }}
    fields={[{ k: 'round', label: 'Round', required: true, half: true, max: 80 }, { k: 'announced_on', label: 'Announced on', type: 'date', half: true }, { k: 'amount', label: 'Amount', type: 'number', half: true }, { k: 'currency', label: 'Currency', type: 'currency', half: true },
      { k: 'pre_money', label: 'Pre-money valuation', type: 'number', half: true }, { k: 'post_money', label: 'Post-money valuation', type: 'number', half: true }, { k: 'revenue_ttm', label: 'Revenue, trailing twelve months', type: 'number', half: true }, { k: 'ev_ebitda', label: 'EV / EBITDA', type: 'number', half: true },
      { k: 'investors', label: 'Investors not in the directory', hint: 'Separate with commas.', max: 1000 }, { k: 'lead_investors', label: 'Lead investors among those', max: 500 }, { k: 'facilitators', label: 'Facilitators (bankers, advisers)', max: 500 },
      { k: 'source_url', label: 'Source link', type: 'url' }, { k: 'file_id', label: 'Source document', type: 'file' }, { k: 'is_grant', label: 'This is a grant, not equity', type: 'switch' }, { k: 'estimated', label: 'The amount is an estimate', type: 'switch' }]}
    onSubmit={async v => {
      const b = { ...v, investors: v.investors ?? '', lead_investors: v.lead_investors ?? '', facilitators: v.facilitators ?? '', source_url: v.source_url ?? '', investor_ids: linked.map(l => ({ id: l.id, lead: l.lead })) };
      r.id ? await patch(`/api/org-rounds/${r.id}`, b) : await post(`/api/organizations/${ctx.id}/rounds`, b); ok('Round saved'); onDone();
    }}>
    {() => <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">Investors in the directory</span>
      <DirectoryPicker target="organizations" multiple value={linked.map(l => l.id)} refs={Object.fromEntries(linked.map(l => [l.id, { title: l.name, type: 'organization' as const }]))}
        onChange={(ids, hit: any) => setLinked(ids.map(id => linked.find(l => l.id === id) ?? { id, name: hit?.title ?? hit?.name ?? 'Investor', lead: false }))} />
      {linked.map(l => <Field key={l.id} orientation="horizontal"><Checkbox id={`ld-${l.id}`} checked={l.lead} onCheckedChange={c => setLinked(linked.map(x => x.id === l.id ? { ...x, lead: !!c } : x))} /><FieldLabel htmlFor={`ld-${l.id}`} className="font-normal">{l.name} led the round</FieldLabel></Field>)}
    </div>}
  </ItemDialog>;
}

const Valuation: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'valuation', ctx.version, true);
  const { fromInr } = useMoney();
  const [adding, setAdding] = useState(false);
  if (!d) return <Skeleton className="h-40 w-full" />;
  const steps = d.history.filter((h: any) => h.step_up != null);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid flex-1 gap-3 sm:grid-cols-3">
          <Stat label="Latest valuation" note={d.latest ? `${d.latest.event}, ${d.latest.at ? date(d.latest.at) : 'not dated'}` : undefined}>{d.latest ? <Amount v={d.latest.value} currency={d.latest.currency} est={d.latest.estimated} /> : <span className="font-normal text-muted-foreground">Not recorded</span>}</Stat>
          <Stat label="Latest step-up">{steps.length ? ratio(steps[steps.length - 1].step_up) : <span className="font-normal text-muted-foreground">{d.history.length > 1 ? 'Not comparable: set the exchange rate' : 'Needs two valuations'}</span>}</Stat>
          <Stat label="Valuations on record">{num(d.history.length)}</Stat>
        </div>
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Add valuation</Button>
      </div>
      {d.history.length > 1 && <ResponsiveContainer width="100%" height={200}>
        <LineChart data={d.history.map((h: any) => ({ at: h.at, v: h.value_inr }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="at" tickLine={false} axisLine={false} fontSize={11} /><YAxis tickLine={false} axisLine={false} fontSize={11} width={64} tickFormatter={(v: number) => fromInr(v)} />
          <RTooltip formatter={(v: any) => fromInr(Number(v))} /><Line type="stepAfter" dataKey="v" name="Valuation" stroke="var(--foreground)" strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>}
      {!!d.history.length && <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-muted"><TableRow><TableHead>Date</TableHead><TableHead>Event</TableHead><TableHead className="text-right">Valuation</TableHead><TableHead className="text-right">Step-up</TableHead><TableHead>Source</TableHead></TableRow></TableHeader>
        <TableBody>{[...d.history].reverse().map((h: any, i: number) => <TableRow key={i}><TableCell className="tabular-nums">{h.at ? date(h.at) : 'Not dated'}</TableCell><TableCell>{h.event}</TableCell><TableCell className="text-right"><Amount v={h.value} currency={h.currency} est={h.estimated} /></TableCell><TableCell className="text-right tabular-nums">{ratio(h.step_up)}</TableCell><TableCell><Source url={h.source_url} /></TableCell></TableRow>)}</TableBody>
      </Table></div>}
      {adding && <MetricDialog ctx={ctx} metrics={['valuation']} initial={{ currency: 'INR' }} onClose={() => setAdding(false)} onDone={() => { reload(); ctx.reloadAll(); }} />}
    </div>
  );
};

const People: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'people', ctx.version, true);
  const [tab, setTab] = useState<'current' | 'former'>('current');
  const [adding, setAdding] = useState(false);
  if (!d) return <Skeleton className="h-40 w-full" />;
  const flag = async (pid: string, b: Record<string, boolean>) => { try { await patch(`/api/organizations/${ctx.id}/people/${pid}`, b); reload(); ctx.reloadAll(); } catch (e) { fail(e); } };
  const leaders = d.people.filter((p: any) => !p.former && (p.is_founder || /\b(ceo|chief executive|founder|managing director)\b/i.test(p.designation || '')));
  const rows = d.people.filter((p: any) => tab === 'former' ? p.former : !p.former);
  const bySource = Object.values(d.latest_by_source) as any[];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {bySource.length ? bySource.map(c => <Stat key={c.source} label={`Employees, ${SOURCES[c.source]}`} note={`As of ${date(c.as_of)}`}><span className="tabular-nums">{num(c.value)}</span>{c.estimated ? <span className="text-xs font-normal text-muted-foreground"> est.</span> : null}</Stat>)
            : <Stat label="Employee count"><span className="font-normal text-muted-foreground">Not recorded</span></Stat>}
        </div>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Employee count</Button><Button size="sm" variant="outline" onClick={ctx.onAddPerson}><Plus /> Person</Button></div>
      </div>
      {d.counts.length > 1 && <ResponsiveContainer width="100%" height={160}><LineChart data={d.counts.map((c: any) => ({ at: c.as_of, v: c.value }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}><CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="at" tickLine={false} axisLine={false} fontSize={11} /><YAxis tickLine={false} axisLine={false} fontSize={11} width={48} /><RTooltip /><Line dataKey="v" name="Employees" stroke="var(--foreground)" strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer>}
      <div><h3 className="mb-2 text-sm font-medium">Founders and chief executives</h3>{leaders.length ? <p className="text-sm">{leaders.map((p: any, i: number) => <span key={p.id}>{i > 0 && ', '}<EntityLink id={p.id} type="person">{p.full_name}</EntityLink><span className="text-muted-foreground"> {p.designation}</span></span>)}</p> : <Empty>None marked. Tick Founder against a person below.</Empty>}</div>
      <Tabs value={tab} onValueChange={v => setTab(v as any)}><TabsList><TabsTrigger value="current">Current <span className="tabular-nums text-muted-foreground">{num(d.people.filter((p: any) => !p.former).length)}</span></TabsTrigger><TabsTrigger value="former">Former <span className="tabular-nums text-muted-foreground">{num(d.people.filter((p: any) => p.former).length)}</span></TabsTrigger></TabsList></Tabs>
      {!rows.length ? <Empty>{tab === 'former' ? 'No former people on record.' : 'No people on record.'}</Empty> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead>Contact</TableHead><TableHead>Founder</TableHead><TableHead>Former</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((p: any) => <TableRow key={p.id}>
            <TableCell className="font-medium"><EntityLink id={p.id} type="person">{p.full_name}</EntityLink></TableCell><TableCell className="whitespace-normal">{p.designation}</TableCell>
            <TableCell><span className="flex gap-1">{safeUrl(p.linkedin) && <Button variant="ghost" size="icon-sm" asChild aria-label={`${p.full_name} on LinkedIn`}><a href={safeUrl(p.linkedin)!} target="_blank" rel="noopener noreferrer"><Linkedin /></a></Button>}{p.email && <Button variant="ghost" size="icon-sm" asChild aria-label={`Email ${p.full_name}`}><a href={`mailto:${p.email}`}><Mail /></a></Button>}</span></TableCell>
            <TableCell><Checkbox aria-label={`${p.full_name} is a founder`} checked={!!p.is_founder} onCheckedChange={c => flag(p.id, { is_founder: !!c })} /></TableCell>
            <TableCell><Checkbox aria-label={`${p.full_name} has left`} checked={!!p.former} onCheckedChange={c => flag(p.id, { former: !!c })} /></TableCell>
          </TableRow>)}</TableBody>
        </Table></div>
      )}
      {adding && <MetricDialog ctx={ctx} metrics={['employees']} onClose={() => setAdding(false)} onDone={() => { reload(); ctx.reloadAll(); }} />}
    </div>
  );
};

const Trademarks: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'trademarks', ctx.version, true);
  const [edit, setEdit] = useState<any>(null);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-20 w-full" />;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => setEdit({})}><Plus /> Add trademark</Button></div>
      {!d.rows.length ? <Empty>No trademarks recorded.</Empty> : <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-muted"><TableRow><TableHead>Mark</TableHead><TableHead>Number</TableHead><TableHead>Class</TableHead><TableHead>Jurisdiction</TableHead><TableHead>Status</TableHead><TableHead>Filed</TableHead><TableHead>Registered</TableHead><TableHead>Source</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
        <TableBody>{d.rows.map((t: any) => <TableRow key={t.id}><TableCell className="font-medium">{t.mark}</TableCell><TableCell className="tabular-nums">{t.number}</TableCell><TableCell>{t.class}</TableCell><TableCell>{t.jurisdiction}</TableCell><TableCell className="capitalize">{t.status}</TableCell>
          <TableCell className="tabular-nums">{t.filed_on ? date(t.filed_on) : ''}</TableCell><TableCell className="tabular-nums">{t.registered_on ? date(t.registered_on) : ''}</TableCell><TableCell><Source url={t.source_url} /></TableCell>
          <TableCell><RowMenu label={t.mark} onEdit={() => setEdit(t)} onDelete={() => run(t.mark, () => items(ctx.id, 'trademarks').remove(t.id))} /></TableCell></TableRow>)}</TableBody>
      </Table></div>}
      {edit && <ItemDialog orgId={ctx.id} title={edit.id ? `Edit ${edit.mark}` : 'Add a trademark'} onClose={() => setEdit(null)} initial={{ jurisdiction: 'India', status: 'registered', ...edit }}
        fields={[{ k: 'mark', label: 'Mark', required: true }, { k: 'number', label: 'Application number', half: true, max: 40 }, { k: 'class', label: 'Class', half: true, max: 40 }, { k: 'jurisdiction', label: 'Jurisdiction', half: true, max: 80 },
          { k: 'status', label: 'Status', type: 'select', half: true, options: { filed: 'Filed', objected: 'Objected', registered: 'Registered', abandoned: 'Abandoned', expired: 'Expired' } }, { k: 'filed_on', label: 'Filed on', type: 'date', half: true }, { k: 'registered_on', label: 'Registered on', type: 'date', half: true }, { k: 'source_url', label: 'Registry link', type: 'url' }]}
        onSubmit={async v => { edit.id ? await items(ctx.id, 'trademarks').save(edit.id, v) : await items(ctx.id, 'trademarks').add(v); ok('Trademark saved'); reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
};

function CompetitorTable({ ctx, rows, reload }: { ctx: Ctx; rows: any[]; reload: () => void }) {
  const [run, dialog] = useDelete(reload);
  const rate = async (cid: string, relevant: boolean | null) => { try { await patch(`/api/organizations/${ctx.id}/competitors/${cid}`, { relevant }); reload(); } catch (e) { fail(e); } };
  return <>
    <div className="overflow-x-auto rounded-lg border"><Table>
      <TableHeader className="bg-muted"><TableRow><TableHead>Company</TableHead><TableHead>Market</TableHead><TableHead>Founded</TableHead><TableHead>Location</TableHead><TableHead>Stage</TableHead><TableHead className="text-right">Equity funding</TableHead><TableHead>Status</TableHead><TableHead>Relevant</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
      <TableBody>{rows.map(c => <TableRow key={c.id} className={c.relevant === 0 ? 'text-muted-foreground' : ''}>
        <TableCell className="font-medium"><EntityLink id={c.id} type="organization">{c.name}</EntityLink>{c.short_description && <span className="block max-w-64 truncate text-xs font-normal text-muted-foreground">{c.short_description}</span>}</TableCell>
        <TableCell className="whitespace-normal">{c.sub_sector || c.sector}</TableCell><TableCell className="tabular-nums">{c.founded_year}</TableCell><TableCell>{[c.city, c.country].filter(Boolean).join(', ')}</TableCell><TableCell>{c.funding_stage}</TableCell>
        <TableCell className="text-right"><Amount v={c.funding_inr} muted /></TableCell><TableCell>{STATUS[c.status]}</TableCell>
        <TableCell><span className="flex gap-0.5">
          <Button variant="ghost" size="icon-sm" aria-label={`${c.name} is relevant`} aria-pressed={c.relevant === 1} onClick={() => rate(c.id, c.relevant === 1 ? null : true)}><ThumbsUp className={c.relevant === 1 ? 'fill-current' : ''} /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={`${c.name} is not relevant`} aria-pressed={c.relevant === 0} onClick={() => rate(c.id, c.relevant === 0 ? null : false)}><ThumbsDown className={c.relevant === 0 ? 'fill-current' : ''} /></Button>
        </span></TableCell>
        <TableCell><RowMenu label={c.name} onDelete={() => run(`${c.name} as a competitor`, () => del(`/api/organizations/${ctx.id}/competitors/${c.id}`))} /></TableCell>
      </TableRow>)}</TableBody>
    </Table></div>
    {dialog}
  </>;
}
function AddCompetitors({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [refs, setRefs] = useState<Record<string, { title: string; type?: 'organization' | 'person' }>>({});
  const save = async () => { try { await post(`/api/organizations/${ctx.id}/competitors`, { ids }); ok(`${plural(ids.length, 'competitor')} added`); setOpen(false); setIds([]); onDone(); } catch (e) { fail(e); } };
  return <>
    <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus /> Add competitors</Button>
    <ResponsiveDialog open={open} onOpenChange={setOpen} title={`Competitors of ${ctx.name}`} description="Pick companies from the directory. Ranks and the score use the competitors marked relevant or not yet rated."
      footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!ids.length} onClick={save}>Add {ids.length || ''}</Button></>}>
      <DirectoryPicker target="organizations" multiple value={ids} refs={refs} onChange={(v, hit: any) => { if (hit) setRefs(r => ({ ...r, [hit.id]: { title: hit.title ?? hit.name, type: 'organization' } })); setIds(v.filter(x => x !== ctx.id)); }} />
    </ResponsiveDialog>
  </>;
}
function Ranks({ standing }: { standing: Standing }) {
  if (!standing) return <Empty>Add at least one competitor to see ranks. Ranks use only measures recorded in onenasscom.</Empty>;
  const r = standing.ranks, cell = (n: number | null) => n == null ? <span className="text-muted-foreground">No data</span> : <span className="tabular-nums">{ordinal(n)} of {standing.size}</span>;
  return <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
    <Stat label="Overall">{cell(r.overall)}</Stat><Stat label="Size (equity funding)">{cell(r.size)}</Stat><Stat label="Execution (latest revenue)">{cell(r.execution)}</Stat>
    <Stat label="Growth (employees, one year)">{cell(r.growth)}</Stat><Stat label="Team (people with a role)">{cell(r.team)}</Stat>
  </div>;
}
const Competitors: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'competitors', ctx.version, true);
  const [scope, setScope] = useState('active');
  if (!d) return <Skeleton className="h-40 w-full" />;
  const done = () => { reload(); ctx.reloadAll(); };
  const rows = d.rows.filter((c: any) => scope === 'all' || (scope === 'active' ? ['active', 'public'].includes(c.status) : c.status === scope));
  const compareIds = [ctx.id, ...rows.filter((c: any) => c.relevant !== 0).map((c: any) => c.id)].slice(0, 10);
  return (
    <div className="flex flex-col gap-4">
      <Ranks standing={d.standing} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ToggleGroup type="single" size="sm" variant="outline" value={scope} onValueChange={v => v && setScope(v)} aria-label="Status">
          <ToggleGroupItem value="active">Active</ToggleGroupItem><ToggleGroupItem value="deadpooled">Deadpooled</ToggleGroupItem><ToggleGroupItem value="acqui_hired">Acqui-hired</ToggleGroupItem><ToggleGroupItem value="acquired">Acquired</ToggleGroupItem><ToggleGroupItem value="all">All</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex gap-2"><Button size="sm" variant="outline" disabled={compareIds.length < 2} onClick={() => navigate(`/directory/compare?ids=${compareIds.join(',')}`)}>Compare</Button><AddCompetitors ctx={ctx} onDone={done} /></div>
      </div>
      {!rows.length ? <Empty>No competitors in this status.</Empty> : <CompetitorTable ctx={ctx} rows={rows} reload={done} />}
    </div>
  );
};

const Financials: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'financials', ctx.version, true);
  const [entity, setEntity] = useState('');
  const [growth, setGrowth] = useState(false);
  const [shown, setShown] = useState<string[]>(() => JSON.parse(localStorage.getItem('fin:rows') || 'null') ?? ['revenue', 'expenses', 'employee_cost', 'ebitda', 'profit_before_tax', 'net_profit', 'total_assets', 'equity', 'cash']);
  const [custom, setCustom] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-40 w-full" />;
  if (!d.entities.length) return <Empty>Financial statements belong to a legal entity. Add the entity first under About, Legal entities.</Empty>;
  // Open on the entity that has the latest statement, so the section never starts on an empty subsidiary.
  const ent = entity || (d.statements.length ? d.statements[d.statements.length - 1].entity_id : d.entities[0].id), e = d.entities.find((x: any) => x.id === ent);
  const st = d.statements.filter((x: any) => x.entity_id === ent).slice(-8);
  const cur = [...new Set(st.map((x: any) => x.currency))];
  const saveRows = (r: string[]) => { setShown(r); localStorage.setItem('fin:rows', JSON.stringify(r)); };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <Select value={ent} onValueChange={setEntity}><SelectTrigger size="sm" className="w-64" aria-label="Legal entity"><SelectValue /></SelectTrigger><SelectContent>{d.entities.map((x: any) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent></Select>
          <Field orientation="horizontal" className="w-auto"><Switch id="fin-g" checked={growth} onCheckedChange={setGrowth} /><FieldLabel htmlFor="fin-g" className="font-normal">Growth trends</FieldLabel></Field>
        </div>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setCustom(true)}>Customise rows</Button><Button size="sm" variant="outline" onClick={() => setEdit({ entity_id: ent, currency: 'INR' })}><Plus /> Add statement</Button></div>
      </div>
      <p className="text-xs text-muted-foreground">{e.name}{e.registration_no ? `, ${e.registration_no}` : ''}. Figures in {cur.length ? cur.join(' and ') : 'the statement currency'}, shown in the profile's currency and format. Follow the profile to be told when a new statement is filed.</p>
      {!st.length ? <Empty>No statements for this entity.</Empty> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead className="sticky left-0 bg-muted">Line item</TableHead>{st.map((x: any) => <TableHead key={x.id} className="text-right">
            <span className="flex items-center justify-end gap-1">{x.period}{x.estimated ? <span className="font-normal text-muted-foreground"> est.</span> : null}<RowMenu label={x.period} onEdit={() => setEdit(x)} onDelete={() => run(`the ${x.period} statement`, () => items(ctx.id, 'financials').remove(x.id))} /></span>
            <span className="block text-xs font-normal text-muted-foreground">to {date(x.period_end)}, {x.currency}</span></TableHead>)}</TableRow></TableHeader>
          <TableBody>{d.rows.filter((k: string) => shown.includes(k)).map((k: string) => <TableRow key={k}>
            <TableCell className="sticky left-0 bg-background font-medium">{FIN_LABEL[k]}</TableCell>
            {st.map((x: any, i: number) => { const prev = st[i - 1], g = growth && prev && prev[k] && x[k] != null && prev.currency === x.currency ? x[k] / prev[k] - 1 : null; return <TableCell key={x.id} className="text-right">{x[k] == null ? '' : <Amount v={x[k]} currency={x.currency} />}{growth && <span className="block text-xs tabular-nums text-muted-foreground">{g != null ? `${g >= 0 ? '+' : ''}${pct(g)}` : ''}</span>}</TableCell>; })}
          </TableRow>)}
          <TableRow><TableCell className="sticky left-0 bg-background text-muted-foreground">Filing</TableCell>{st.map((x: any) => <TableCell key={x.id} className="text-right text-sm"><Source url={x.source_url} file={x.file_id} fileName={x.file_name} /></TableCell>)}</TableRow>
          </TableBody>
        </Table></div>
      )}
      {custom && <ItemDialog orgId={ctx.id} title="Rows to show" fields={[]} initial={{}} onClose={() => setCustom(false)} onSubmit={async v => saveRows(v.rows ?? shown)}>
        {(v, set) => <div className="grid gap-2 sm:grid-cols-2">{d.rows.map((k: string) => { const c: string[] = v.rows ?? shown; return <Field key={k} orientation="horizontal"><Checkbox id={`fr-${k}`} checked={c.includes(k)} onCheckedChange={x => set('rows', x ? [...c, k] : c.filter(y => y !== k))} /><FieldLabel htmlFor={`fr-${k}`} className="font-normal">{FIN_LABEL[k]}</FieldLabel></Field>; })}</div>}
      </ItemDialog>}
      {edit && <ItemDialog orgId={ctx.id} title={edit.id ? `Edit ${edit.period}` : 'Add a financial statement'} description="Each statement belongs to one legal entity and one reporting period. Enter full amounts in the statement's currency." onClose={() => setEdit(null)} initial={{ ...edit, file_id: edit.file_id ?? '' }}
        fields={[{ k: 'entity_id', label: 'Legal entity', type: 'select', required: true, options: Object.fromEntries(d.entities.map((x: any) => [x.id, x.name])) }, { k: 'period', label: 'Period', required: true, half: true, max: 40, hint: 'For example FY 2024-25' },
          { k: 'period_end', label: 'Period ends on', type: 'date', required: true, half: true }, { k: 'currency', label: 'Currency', type: 'currency', half: true },
          ...d.rows.map((k: string) => ({ k, label: FIN_LABEL[k], type: 'number' as const, half: true })), { k: 'source_url', label: 'Filing link', type: 'url' }, { k: 'file_id', label: 'Filing document', type: 'file' }, { k: 'estimated', label: 'These figures are estimates, not from a filing', type: 'switch' }]}
        onSubmit={async v => { edit.id ? await items(ctx.id, 'financials').save(edit.id, v) : await items(ctx.id, 'financials').add(v); ok('Statement saved'); reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
};

function Donut({ parts }: { parts: { label: string; pct: number }[] }) {
  const size = 160, r = 60, c = 2 * Math.PI * r, gap = 2; let at = 0;
  const shades = [1, 0.72, 0.5, 0.34, 0.22, 0.14, 0.08];
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Shareholding by holder group" className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={22} />
      {parts.filter(p => p.pct > 0).map((p, i) => { const len = Math.max(0, c * p.pct / 100 - gap); const el = <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--foreground)" strokeOpacity={shades[i % shades.length]} strokeWidth={22} strokeDasharray={`${len} ${c}`} strokeDashoffset={-at} />; at += c * p.pct / 100; return el; })}
    </svg>
  );
}
const CapTables: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'cap_tables', ctx.version, true);
  const [sel, setSel] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState<any>(null);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-40 w-full" />;
  const add = <Button size="sm" variant="outline" onClick={() => setEdit({ as_of: today(), holders: [] })}><Plus /> Add cap table</Button>;
  if (!d.tables.length) return <div className="flex flex-col items-start gap-2"><Empty>No cap tables recorded.</Empty>{add}{edit && <CapDialog ctx={ctx} t={edit} onClose={() => setEdit(null)} onDone={() => { reload(); ctx.reloadAll(); }} />}</div>;
  const t = d.tables.find((x: any) => x.id === sel) ?? d.tables[0];
  const groups = Object.keys(GROUPS).map(g => ({ g, rows: t.holders.filter((h: any) => h.holder_group === g) })).filter(x => x.rows.length);
  const sum = (rows: any[], k: string) => rows.reduce((a, h) => a + (h[k] ?? 0), 0);
  const allOpen = groups.every(x => open[x.g]);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select value={t.id} onValueChange={setSel}><SelectTrigger size="sm" className="w-80" aria-label="Cap table"><SelectValue /></SelectTrigger><SelectContent>{d.tables.map((x: any) => <SelectItem key={x.id} value={x.id}>{date(x.as_of)}, {x.event}</SelectItem>)}</SelectContent></Select>
        <div className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setOpen(Object.fromEntries(groups.map(x => [x.g, !allOpen])))}>{allOpen ? 'Collapse all' : 'Expand all'}</Button><RowMenu label="Cap table" onEdit={() => setEdit(t)} onDelete={() => run(`the cap table of ${date(t.as_of)}`, () => items(ctx.id, 'cap-tables').remove(t.id))} />{add}</div>
      </div>
      <p className="text-xs text-muted-foreground">As of {date(t.as_of)}, after {t.event}{t.round_name ? ` (${t.round_name})` : ''}. <Source url={t.source_url} file={t.file_id} fileName={t.file_name} /></p>
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <div className="flex flex-col items-center gap-2"><Donut parts={groups.map(x => ({ label: GROUPS[x.g], pct: sum(x.rows, 'pct') }))} />
          <ul className="text-xs">{groups.map((x, i) => <li key={x.g} className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm bg-foreground" style={{ opacity: [1, 0.72, 0.5, 0.34, 0.22, 0.14, 0.08][i % 7] }} />{GROUPS[x.g]} <span className="tabular-nums text-muted-foreground">{sum(x.rows, 'pct').toFixed(1)}%</span></li>)}</ul></div>
        <div className="min-w-0 flex-1 overflow-x-auto rounded-lg border"><Table>
          <TableHeader className="bg-muted"><TableRow><TableHead>Holder</TableHead><TableHead className="text-right">Shares</TableHead><TableHead className="text-right">Holding</TableHead><TableHead>Rounds</TableHead></TableRow></TableHeader>
          <TableBody>{groups.map(x => <SubTable key={x.g} label={GROUPS[x.g]} rows={x.rows} open={!!open[x.g]} toggle={() => setOpen({ ...open, [x.g]: !open[x.g] })} sum={sum} />)}</TableBody>
          <TableFooter><TableRow><TableCell className="font-medium">Total</TableCell><TableCell className="text-right tabular-nums">{num(sum(t.holders, 'shares'))}</TableCell><TableCell className="text-right tabular-nums">{sum(t.holders, 'pct').toFixed(2)}%</TableCell><TableCell /></TableRow></TableFooter>
        </Table></div>
      </div>
      {edit && <CapDialog ctx={ctx} t={edit} onClose={() => setEdit(null)} onDone={() => { reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
};
function SubTable({ label, rows, open, toggle, sum }: { label: string; rows: any[]; open: boolean; toggle: () => void; sum: (r: any[], k: string) => number }) {
  return <>
    <TableRow className="bg-muted/40"><TableCell><button type="button" className="inline-flex items-center gap-1 font-medium" onClick={toggle} aria-expanded={open}>{open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{label} <span className="font-normal text-muted-foreground">({rows.length})</span></button></TableCell>
      <TableCell className="text-right tabular-nums">{num(sum(rows, 'shares'))}</TableCell><TableCell className="text-right tabular-nums">{sum(rows, 'pct').toFixed(2)}%</TableCell><TableCell /></TableRow>
    {open && rows.map(h => <TableRow key={h.id}><TableCell className="pl-9">{h.holder_org_id ? <EntityLink id={h.holder_org_id} type="organization">{h.holder}</EntityLink> : h.holder}</TableCell><TableCell className="text-right tabular-nums">{h.shares != null ? num(h.shares) : ''}</TableCell><TableCell className="text-right tabular-nums">{h.pct != null ? `${h.pct}%` : ''}</TableCell><TableCell className="whitespace-normal text-sm">{h.rounds}</TableCell></TableRow>)}
  </>;
}
function CapDialog({ ctx, t, onClose, onDone }: { ctx: Ctx; t: any; onClose: () => void; onDone: () => void }) {
  const [holders, setHolders] = useState<any[]>(t.holders?.length ? t.holders.map((h: any) => ({ ...h, shares: h.shares ?? '', pct: h.pct ?? '' })) : [{ holder: '', holder_group: 'founder', shares: '', pct: '', rounds: '' }]);
  const [rounds, setRounds] = useState<Record<string, string>>({});
  useEffect(() => { api<any>(`/api/organizations/${ctx.id}/profile/funding`).then(r => setRounds(Object.fromEntries([['', 'Not tied to a round'], ...r.rounds.map((x: any) => [x.id, `${x.round}${x.announced_on ? `, ${x.announced_on}` : ''}`])]))).catch(() => {}); }, []);
  const total = holders.reduce((a, h) => a + (Number(h.pct) || 0), 0);
  return <ItemDialog orgId={ctx.id} title={t.id ? 'Edit cap table' : 'Add a cap table'} description="Each cap table carries its date and the event behind it, such as an allotment or an annual return." onClose={onClose} initial={{ ...t, round_id: t.round_id ?? '', file_id: t.file_id ?? '' }}
    fields={[{ k: 'as_of', label: 'As of', type: 'date', required: true, half: true }, { k: 'event', label: 'Event', required: true, half: true, max: 200 }, { k: 'round_id', label: 'Round', type: 'select', options: rounds, half: true }, { k: 'source_url', label: 'Source link', type: 'url', half: true }, { k: 'file_id', label: 'Source document', type: 'file' }]}
    onSubmit={async v => { const b = { ...v, round_id: v.round_id || null, holders: holders.filter(h => h.holder.trim()).map(h => ({ ...h, shares: h.shares === '' ? null : Number(h.shares), pct: h.pct === '' ? null : Number(h.pct) })) }; t.id ? await items(ctx.id, 'cap-tables').save(t.id, b) : await items(ctx.id, 'cap-tables').add(b); ok('Cap table saved'); onDone(); }}>
    {() => <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">Holders <span className={`font-normal tabular-nums ${total > 100.5 ? 'text-destructive' : 'text-muted-foreground'}`}>{total.toFixed(2)}% of 100%</span></span>
      {holders.map((h, i) => <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1.5fr_7rem_6rem_5rem_1fr_auto]">
        <Input aria-label="Holder" value={h.holder} placeholder="Holder" onChange={e => setHolders(holders.map((x, j) => j === i ? { ...x, holder: e.target.value } : x))} />
        <Select value={h.holder_group} onValueChange={g => setHolders(holders.map((x, j) => j === i ? { ...x, holder_group: g } : x))}><SelectTrigger aria-label="Group"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(GROUPS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
        <Input aria-label="Shares" type="number" value={h.shares} placeholder="Shares" onChange={e => setHolders(holders.map((x, j) => j === i ? { ...x, shares: e.target.value } : x))} />
        <Input aria-label="Per cent" type="number" step="any" value={h.pct} placeholder="%" onChange={e => setHolders(holders.map((x, j) => j === i ? { ...x, pct: e.target.value } : x))} />
        <Input aria-label="Rounds" value={h.rounds} placeholder="Rounds" onChange={e => setHolders(holders.map((x, j) => j === i ? { ...x, rounds: e.target.value } : x))} />
        <Button variant="ghost" size="icon-sm" aria-label="Remove holder" onClick={() => setHolders(holders.filter((_, j) => j !== i))}><Trash2 /></Button>
      </div>)}
      <Button size="sm" variant="outline" className="self-start" onClick={() => setHolders([...holders, { holder: '', holder_group: 'other', shares: '', pct: '', rounds: '' }])}><Plus /> Add holder</Button>
    </div>}
  </ItemDialog>;
}

const Documents: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'documents', ctx.version, true);
  const { me } = useApp();
  const [busy, setBusy] = useState(false);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-20 w-full" />;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button asChild size="sm" variant="outline" disabled={busy}><label htmlFor="doc-up" className="cursor-pointer"><Upload /> {busy ? 'Uploading' : 'Upload document'}</label></Button>
        <input id="doc-up" type="file" className="sr-only" multiple onChange={async e => {
          const files = [...(e.target.files ?? [])]; if (!files.length) return; setBusy(true);
          try { for (const f of files) await upload(f, 'organization', ctx.id, 'Documents'); ok(`${plural(files.length, 'document')} uploaded`); reload(); ctx.reloadAll(); } catch (er) { fail(er); } finally { setBusy(false); e.target.value = ''; }
        }} />
      </div>
      {!d.rows.length ? <Empty>No documents. Upload pitch decks, filings or reports; files up to 10 MB.</Empty> : <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-muted"><TableRow><TableHead>Document</TableHead><TableHead className="text-right">Size</TableHead><TableHead>Added</TableHead><TableHead>By</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
        <TableBody>{d.rows.map((f: any) => <TableRow key={f.id}><TableCell><a href={`/api/files/${f.id}`} className="inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline"><FileText className="size-4" />{f.name}</a></TableCell>
          <TableCell className="text-right tabular-nums">{(f.size / 1024 / 1024).toFixed(1)} MB</TableCell><TableCell className="tabular-nums">{ago(f.at)}</TableCell><TableCell>{f.uploaded_by_name}</TableCell>
          <TableCell>{(isAdmin(me) || f.uploaded_by_name === me.name) && <RowMenu label={f.name} onDelete={() => run(f.name, () => del(`/api/organizations/${ctx.id}/documents/${f.id}`))} />}</TableCell></TableRow>)}</TableBody>
      </Table></div>}
      {dialog}
    </div>
  );
};

const Investments: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'investments', ctx.version, true);
  const [f, setF] = useState({ country: '', sector: '', status: '' });
  const [edit, setEdit] = useState<any>(null);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-40 w-full" />;
  const rows = [...d.investments.map((x: any) => ({ key: `i${x.round_id}`, kind: x.lead ? 'Investment (lead)' : 'Investment', name: x.name, id: x.org_id, at: x.announced_on, detail: x.round, amount: x.amount, currency: x.currency, sector: x.sector, country: x.country, status: x.status })),
    ...d.acquisitions.map((a: any) => ({ key: `a${a.id}`, kind: a.kind === 'acqui_hire' ? 'Acqui-hire' : a.kind === 'merger' ? 'Merger' : 'Acquisition', name: a.target_name, id: a.target_id, at: a.announced_on, detail: a.status, amount: a.amount, currency: a.currency, sector: a.sector, country: a.country, status: a.status, acq: a }))]
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
  const opts = (k: string) => [...new Set(rows.map((r: any) => r[k]).filter(Boolean))] as string[];
  const shown = rows.filter((r: any) => (!f.country || r.country === f.country) && (!f.sector || r.sector === f.sector) && (!f.status || r.status === f.status));
  const pick = (k: 'country' | 'sector' | 'status', label: string) => opts(k).length > 0 && <Select value={f[k] || 'all'} onValueChange={v => setF({ ...f, [k]: v === 'all' ? '' : v })}><SelectTrigger size="sm" className="w-40" aria-label={label}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All {label.toLowerCase()}</SelectItem>{opts(k).map(o => <SelectItem key={o} value={o}>{STATUS[o] ?? o}</SelectItem>)}</SelectContent></Select>;
  return (
    <div className="flex flex-col gap-3">
      {!!d.acquired_by.length && <p className="text-sm">Acquired by {d.acquired_by.map((a: any, i: number) => <span key={a.id}>{i > 0 && ', '}<EntityLink id={a.acquirer_id} type="organization">{a.acquirer_name}</EntityLink>{a.announced_on ? ` (${date(a.announced_on)})` : ''}</span>)}.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-2">{pick('country', 'Countries')}{pick('sector', 'Sectors')}{pick('status', 'Statuses')}</div><Button size="sm" variant="outline" onClick={() => setEdit({ currency: 'INR', status: 'completed', kind: 'acquisition' })}><Plus /> Add acquisition</Button></div>
      <p className="text-xs text-muted-foreground">Investments come from rounds of other companies that link {ctx.name} as an investor.</p>
      {!shown.length ? <Empty>None on record.</Empty> : <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-muted"><TableRow><TableHead>Date</TableHead><TableHead>Type</TableHead><TableHead>Company</TableHead><TableHead>Detail</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Sector</TableHead><TableHead>Country</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
        <TableBody>{shown.map((r: any) => <TableRow key={r.key}><TableCell className="tabular-nums">{r.at ? date(r.at) : ''}</TableCell><TableCell>{r.kind}</TableCell><TableCell className="font-medium">{r.id ? <EntityLink id={r.id} type="organization">{r.name}</EntityLink> : r.name}</TableCell>
          <TableCell className="capitalize">{r.detail}</TableCell><TableCell className="text-right"><Amount v={r.amount} currency={r.currency} muted /></TableCell><TableCell>{r.sector}</TableCell><TableCell>{r.country}</TableCell>
          <TableCell>{r.acq && <RowMenu label={r.name} onEdit={() => setEdit(r.acq)} onDelete={() => run(`the acquisition of ${r.name}`, () => items(ctx.id, 'acquisitions').remove(r.acq.id))} />}</TableCell></TableRow>)}</TableBody>
      </Table></div>}
      {edit && <ItemDialog orgId={ctx.id} title={edit.id ? 'Edit acquisition' : 'Add an acquisition'} description="Pick the company from the directory, or name it if it is not there." onClose={() => setEdit(null)} initial={{ ...edit, target_id: edit.target_id ?? '' }}
        fields={[{ k: 'target_id', label: 'Acquired company (directory)', type: 'org' }, { k: 'target_name', label: 'Or its name', half: true }, { k: 'kind', label: 'Type', type: 'select', half: true, options: { acquisition: 'Acquisition', acqui_hire: 'Acqui-hire', merger: 'Merger' } },
          { k: 'status', label: 'Status', type: 'select', half: true, options: { announced: 'Announced', completed: 'Completed', cancelled: 'Cancelled' } }, { k: 'announced_on', label: 'Announced on', type: 'date', half: true },
          { k: 'amount', label: 'Amount', type: 'number', half: true }, { k: 'currency', label: 'Currency', type: 'currency', half: true }, { k: 'source_url', label: 'Source link', type: 'url' }]}
        onSubmit={async v => { const b = { ...v, target_id: v.target_id || null }; edit.id ? await items(ctx.id, 'acquisitions').save(edit.id, b) : await items(ctx.id, 'acquisitions').add(b); ok('Acquisition saved'); reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
};

const Comparables: Body = ({ ctx }) => {
  const { d } = useSection<any>(ctx.id, 'comparables', ctx.version, true);
  if (!d) return <Skeleton className="h-32 w-full" />;
  const peers = d.rows.filter((r: any) => !r.self), self = d.rows.find((r: any) => r.self);
  const line = (label: string, r: any, strong?: boolean) => <TableRow key={label} className={strong ? 'font-medium' : ''}>
    <TableCell>{label}</TableCell><TableCell className="text-right"><Amount v={r.market_cap} muted /></TableCell><TableCell className="text-right"><Amount v={r.enterprise_value} muted /></TableCell><TableCell className="text-right"><Amount v={r.revenue} muted /></TableCell>
    <TableCell className="text-right tabular-nums">{ratio(r.ev_revenue)}</TableCell><TableCell className="text-right tabular-nums">{ratio(r.ev_ebitda)}</TableCell><TableCell className="text-right tabular-nums">{ratio(r.pe)}</TableCell></TableRow>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">Listed competitors, with the latest market figures and statements on record. Mean and median are over peers only.</p>
      <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-muted"><TableRow><TableHead>Company</TableHead><TableHead className="text-right">Market cap</TableHead><TableHead className="text-right">Enterprise value</TableHead><TableHead className="text-right">Revenue</TableHead><TableHead className="text-right">EV / revenue</TableHead><TableHead className="text-right">EV / EBITDA</TableHead><TableHead className="text-right">P / E</TableHead></TableRow></TableHeader>
        <TableBody>{self && line(`${self.name} ${self.ticker ? `(${self.ticker})` : ''}`, self, true)}{peers.map((r: any) => line(`${r.name} ${r.ticker ? `(${r.ticker})` : ''}`, r))}</TableBody>
        {peers.length > 0 && <TableFooter>{line('Mean', d.mean)}{line('Median', d.median)}</TableFooter>}
      </Table></div>
    </div>
  );
};

const Reports: Body = ({ ctx }) => {
  const { d } = useSection<any>(ctx.id, 'reports', ctx.version, true);
  if (!d) return <Skeleton className="h-20 w-full" />;
  return !d.rows.length ? <Empty>No shared Insights reports mention {ctx.name} or cover its sector.</Empty> : (
    <ul className="divide-y text-sm">{d.rows.map((r: any) => <li key={r.id} className="flex items-center justify-between gap-2 py-2"><div className="min-w-0"><a href={`/insights/${r.id}`} onClick={e => linkClick(e, `/insights/${r.id}`)} className="font-medium underline-offset-4 hover:underline">{r.name}</a>{r.description && <p className="truncate text-muted-foreground">{r.description}</p>}</div><span className="shrink-0 text-xs text-muted-foreground">{r.owner_name}, {ago(r.updated_at)}</span></li>)}</ul>
  );
};

const News: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'news', ctx.version, true);
  const [tab, setTab] = useState('all');
  const [edit, setEdit] = useState<any>(null);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  if (!d) return <Skeleton className="h-32 w-full" />;
  const rows = d.rows.filter((n: any) => tab === 'all' || n.category === tab);
  const count = (k: string) => k === 'all' ? d.rows.length : d.rows.filter((n: any) => n.category === k).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onValueChange={setTab}><TabsList className="max-w-full justify-start overflow-x-auto">{Object.entries(NEWS).map(([k, l]) => <TabsTrigger key={k} value={k}>{l} <span className="tabular-nums text-muted-foreground">{num(count(k))}</span></TabsTrigger>)}</TabsList></Tabs>
        <Button size="sm" variant="outline" onClick={() => setEdit({ category: tab === 'all' ? 'company_update' : tab, published_on: today() })}><Plus /> Add news</Button>
      </div>
      {!rows.length ? <Empty>No news in this category.</Empty> : <ul className="divide-y">{rows.map((n: any) => <li key={n.id} className="flex items-start justify-between gap-2 py-2 text-sm">
        <div className="min-w-0"><p className="font-medium">{safeUrl(n.url) ? <a href={safeUrl(n.url)!} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{n.title}</a> : n.title}</p><p className="text-xs text-muted-foreground">{[n.publisher, date(n.published_on), NEWS[n.category]].filter(Boolean).join(', ')}</p></div>
        <RowMenu label={n.title} onEdit={() => setEdit(n)} onDelete={() => run('this news item', () => items(ctx.id, 'news').remove(n.id))} />
      </li>)}</ul>}
      {edit && <ItemDialog orgId={ctx.id} title={edit.id ? 'Edit news' : 'Add news'} onClose={() => setEdit(null)} initial={edit}
        fields={[{ k: 'title', label: 'Headline', required: true }, { k: 'url', label: 'Link', type: 'url' }, { k: 'publisher', label: 'Publisher', half: true, max: 120 }, { k: 'published_on', label: 'Published on', type: 'date', required: true, half: true },
          { k: 'category', label: 'Category', type: 'select', options: Object.fromEntries(Object.entries(NEWS).filter(([k]) => k !== 'all')) }]}
        onSubmit={async v => { edit.id ? await items(ctx.id, 'news').save(edit.id, v) : await items(ctx.id, 'news').add(v); ok('News saved'); reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
};

const Similars: Body = ({ ctx }) => {
  const { d, reload } = useSection<any>(ctx.id, 'similars', ctx.version, true);
  if (!d) return <Skeleton className="h-32 w-full" />;
  const add = async (cid: string, name: string) => { try { await post(`/api/organizations/${ctx.id}/competitors`, { ids: [cid] }); ok(`${name} added as a competitor`); reload(); ctx.reloadAll(); } catch (e) { fail(e); } };
  return !d.rows.length ? <Empty>No similar organisations in the same market.</Empty> : (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">Active organisations of the same kind in the same sub-sector, then sector, that are not yet competitors.</p>
      <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader className="bg-muted"><TableRow><TableHead>Company</TableHead><TableHead>Market</TableHead><TableHead>Founded</TableHead><TableHead>Location</TableHead><TableHead>Stage</TableHead><TableHead className="text-right">Funding (INR rounds)</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
        <TableBody>{d.rows.map((o: any) => <TableRow key={o.id}><TableCell className="font-medium"><EntityLink id={o.id} type="organization">{o.name}</EntityLink></TableCell><TableCell>{o.sub_sector || o.sector}</TableCell><TableCell className="tabular-nums">{o.founded_year}</TableCell>
          <TableCell>{[o.city, o.country].filter(Boolean).join(', ')}</TableCell><TableCell>{o.funding_stage}</TableCell><TableCell className="text-right"><Amount v={o.funding_inr} muted /></TableCell>
          <TableCell><Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Add ${o.name} as a competitor`} onClick={() => add(o.id, o.name)}><Plus /></Button></TooltipTrigger><TooltipContent>Add as competitor</TooltipContent></Tooltip></TableCell></TableRow>)}</TableBody>
      </Table></div>
    </div>
  );
};

const BODIES: Record<string, Body> = { key_metrics: KeyMetrics, about: About, structure: Structure, market: Market, coverage: Coverage, ipo: Ipo, funding: Funding, valuation: Valuation, people: People, trademarks: Trademarks,
  competitors: Competitors, financials: Financials, cap_tables: CapTables, documents: Documents, investments: Investments, comparables: Comparables, reports: Reports, news: News, similars: Similars };

// ============================================================================================== further tabs

export function LandscapeTab(p: Omit<Ctx, 'staff'>) {
  const ctx = { ...p, staff: true };
  const { d, reload } = useSection<any>(ctx.id, 'landscape', ctx.version, true);
  if (!d) return <Skeleton className="h-64 w-full" />;
  const done = () => { reload(); ctx.reloadAll(); };
  const total = d.rows.length;
  return (
    <div className="flex flex-col gap-6">
      <Card><CardHeader><CardTitle className="text-lg">Standing</CardTitle><CardDescription>Ranks within the competitor set. Competitors marked not relevant are left out.</CardDescription><CardAction><AddCompetitors ctx={ctx} onDone={done} /></CardAction></CardHeader><CardContent><Ranks standing={d.standing} /></CardContent></Card>
      {total > 0 && <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-lg">Competitors by status</CardTitle></CardHeader><CardContent>
          <ul className="flex flex-col gap-2 text-sm">{Object.entries(d.distribution).map(([k, n]: any) => <li key={k} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-2"><span>{STATUS[k]}</span><span className="h-2 rounded-sm bg-foreground" style={{ width: `${Math.max(4, 100 * n / total)}%` }} /><span className="text-right tabular-nums">{num(n)}</span></li>)}</ul>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-lg">Markets of competitors</CardTitle></CardHeader><CardContent>
          <ul className="flex flex-col gap-2 text-sm">{d.markets.slice(0, 10).map((m: any) => <li key={m.name} className="grid grid-cols-[10rem_1fr_3rem] items-center gap-2"><span className="truncate">{m.name}</span><span className="h-2 rounded-sm bg-foreground" style={{ width: `${Math.max(4, 100 * m.n / total)}%` }} /><span className="text-right tabular-nums">{num(m.n)}</span></li>)}</ul>
        </CardContent></Card>
      </div>}
      <Card><CardHeader><CardTitle className="text-lg">All competitors</CardTitle><CardDescription>{plural(total, 'competitor')}, every status.</CardDescription></CardHeader><CardContent>{total ? <CompetitorTable ctx={ctx} rows={d.rows} reload={done} /> : <Empty>No competitors yet.</Empty>}</CardContent></Card>
      <Card><CardHeader><CardTitle className="text-lg">Competitor news</CardTitle></CardHeader><CardContent>{!d.news.length ? <Empty>No news recorded for competitors.</Empty> : <ul className="divide-y text-sm">{d.news.map((n: any) => <li key={n.id} className="py-2"><p className="font-medium">{safeUrl(n.url) ? <a href={safeUrl(n.url)!} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{n.title}</a> : n.title}</p><p className="text-xs text-muted-foreground"><EntityLink id={n.org_id} type="organization">{n.org_name}</EntityLink>, {[n.publisher, date(n.published_on), NEWS[n.category]].filter(Boolean).join(', ')}</p></li>)}</ul>}</CardContent></Card>
    </div>
  );
}

const SHARE = ['market_share', 'share_rank', 'dau_mau', 'wau_mau', 'd30', 'd60'];
export function ShareTab(p: Omit<Ctx, 'staff'>) {
  const ctx = { ...p, staff: true };
  const { d, reload } = useSection<any>(ctx.id, 'share', ctx.version, true);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [metric, setMetric] = useState('market_share');
  const [adding, setAdding] = useState(false);
  if (!d) return <Skeleton className="h-64 w-full" />;
  const cat = ctx.s.metric_catalogue, l = d.latest;
  const fmt = (k: string, v: number) => cat[k]?.pct ? pct(v) : num(v);
  const series = d.points.filter((x: any) => x.metric === metric).map((x: any) => ({ at: x.as_of, v: x.value }));
  return (
    <div className="flex flex-col gap-6">
      <Card><CardHeader><CardTitle className="text-lg">Engagement and retention</CardTitle><CardDescription>Latest figures with their date and source. Staff enter these from app analytics, surveys or filings.</CardDescription><CardAction><Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Add figure</Button></CardAction></CardHeader>
        <CardContent><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{SHARE.map(k => <Stat key={k} label={cat[k].label} note={l[k] ? `${date(l[k].as_of)}, ${SOURCES[l[k].source]}` : undefined}>{l[k] ? <span className="tabular-nums">{fmt(k, l[k].value)}{l[k].estimated ? <span className="text-xs font-normal text-muted-foreground"> est.</span> : null}</span> : <span className="font-normal text-muted-foreground">Not recorded</span>}</Stat>)}</div></CardContent></Card>
      <Card><CardHeader><CardTitle className="text-lg">Over time</CardTitle>
        <CardAction className="flex gap-2"><Select value={metric} onValueChange={setMetric}><SelectTrigger size="sm" className="w-48" aria-label="Measure"><SelectValue /></SelectTrigger><SelectContent>{SHARE.map(k => <SelectItem key={k} value={k}>{cat[k].label}</SelectItem>)}</SelectContent></Select>
          <ToggleGroup type="single" size="sm" variant="outline" value={view} onValueChange={v => v && setView(v as any)} aria-label="View"><ToggleGroupItem value="chart">Chart</ToggleGroupItem><ToggleGroupItem value="table">Table</ToggleGroupItem></ToggleGroup></CardAction></CardHeader>
        <CardContent>{!series.length ? <Empty>No {cat[metric].label.toLowerCase()} figures yet.</Empty> : view === 'chart' ? (
          <ResponsiveContainer width="100%" height={240}><LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}><CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="at" tickLine={false} axisLine={false} fontSize={11} /><YAxis tickLine={false} axisLine={false} fontSize={11} width={52} tickFormatter={(v: number) => fmt(metric, v)} /><RTooltip formatter={(v: any) => fmt(metric, Number(v))} /><Line dataKey="v" name={cat[metric].label} stroke="var(--foreground)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} /></LineChart></ResponsiveContainer>
        ) : <div className="overflow-x-auto rounded-lg border"><Table><TableHeader className="bg-muted"><TableRow><TableHead>Date</TableHead><TableHead className="text-right">{cat[metric].label}</TableHead><TableHead>Source</TableHead></TableRow></TableHeader>
          <TableBody>{d.points.filter((x: any) => x.metric === metric).reverse().map((x: any) => <TableRow key={x.id}><TableCell className="tabular-nums">{date(x.as_of)}</TableCell><TableCell className="text-right tabular-nums">{fmt(metric, x.value)}{x.estimated ? ' est.' : ''}</TableCell><TableCell>{SOURCES[x.source]}</TableCell></TableRow>)}</TableBody></Table></div>}</CardContent></Card>
      {adding && <MetricDialog ctx={ctx} metrics={SHARE} onClose={() => setAdding(false)} onDone={() => { reload(); ctx.reloadAll(); }} />}
    </div>
  );
}

export function ReportsTab(p: Omit<Ctx, 'staff'>) {
  const ctx = { ...p, staff: true };
  return <Card><CardHeader><CardTitle className="text-lg">All reports</CardTitle><CardDescription>Shared Insights reports that mention {ctx.name} or cover its sector.</CardDescription></CardHeader><CardContent><Reports ctx={ctx} /></CardContent></Card>;
}

export function MetricsTab(p: Omit<Ctx, 'staff'>) {
  const ctx = { ...p, staff: true };
  const { d, reload } = useSection<any>(ctx.id, 'metrics', ctx.version, true);
  const { fromInr } = useMoney();
  const [measure, setMeasure] = useState('revenue');
  const [mile, setMile] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const [run, dialog] = useDelete(() => { reload(); ctx.reloadAll(); });
  const cat = ctx.s.metric_catalogue;
  const options = useMemo(() => ({ revenue: 'Revenue', ebitda: 'EBITDA', net_profit: 'Net profit', ...Object.fromEntries(Object.entries(cat).map(([k, v]) => [k, v.label])) }), [cat]);
  if (!d) return <Skeleton className="h-64 w-full" />;
  const fin = ['revenue', 'ebitda', 'net_profit'].includes(measure);
  const series = fin ? d.financials.map((x: any) => ({ at: x.period_end, v: x[`${measure}_inr`] })) : d.metrics.filter((x: any) => x.metric === measure).map((x: any) => ({ at: x.as_of, v: x.value }));
  const money = fin || cat[measure]?.money, ispct = cat[measure]?.pct;
  const show = (v: number) => money ? fromInr(v) : ispct ? pct(v) : num(v);
  const span = series.length ? [series[0].at, series[series.length - 1].at] : null;
  const marks = span ? d.milestones.filter((m: any) => m.on_date >= span[0] && m.on_date <= span[1]) : [];
  return (
    <div className="flex flex-col gap-6">
      <Card><CardHeader><CardTitle className="text-lg">Metrics with milestones</CardTitle><CardDescription>One measure over time, with milestones marked on the same timeline.</CardDescription>
        <CardAction className="flex gap-2"><Select value={measure} onValueChange={setMeasure}><SelectTrigger size="sm" className="w-52" aria-label="Measure"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(options).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select><Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Add figure</Button></CardAction></CardHeader>
        <CardContent>{series.filter((x: any) => x.v != null).length < 1 ? <Empty>No figures for this measure yet.</Empty> : (
          <ResponsiveContainer width="100%" height={260}>
            {fin ? <BarChart data={series} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}><CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="at" tickLine={false} axisLine={false} fontSize={11} /><YAxis tickLine={false} axisLine={false} fontSize={11} width={64} tickFormatter={show} /><RTooltip formatter={(v: any) => show(Number(v))} />
              <Bar dataKey="v" name={options[measure as keyof typeof options]} fill="var(--foreground)" radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} />{marks.map((m: any) => <ReferenceLine key={m.id} x={m.on_date} stroke="var(--primary)" strokeDasharray="3 3" label={{ value: m.title, position: 'top', fontSize: 11 }} />)}</BarChart>
              : <LineChart data={series} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}><CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="at" tickLine={false} axisLine={false} fontSize={11} /><YAxis tickLine={false} axisLine={false} fontSize={11} width={64} tickFormatter={show} /><RTooltip formatter={(v: any) => show(Number(v))} />
              <Line dataKey="v" name={options[measure as keyof typeof options]} stroke="var(--foreground)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />{marks.map((m: any) => <ReferenceLine key={m.id} x={m.on_date} stroke="var(--primary)" strokeDasharray="3 3" label={{ value: m.title, position: 'top', fontSize: 11 }} />)}</LineChart>}
          </ResponsiveContainer>
        )}</CardContent></Card>
      <Card><CardHeader><CardTitle className="text-lg">Milestones</CardTitle><CardAction><Button size="sm" variant="outline" onClick={() => setMile({ on_date: today() })}><Plus /> Add milestone</Button></CardAction></CardHeader>
        <CardContent>{!d.milestones.length ? <Empty>No milestones. Record launches, expansions and awards with their dates.</Empty> : (
          <ol className="relative flex flex-col gap-4 border-l pl-5">{d.milestones.map((m: any) => <li key={m.id} className="relative">
            <span className="absolute -left-[1.6rem] top-1 size-2.5 rounded-full bg-foreground" />
            <div className="flex items-start justify-between gap-2"><div><p className="text-xs tabular-nums text-muted-foreground">{date(m.on_date)}</p><p className="font-medium">{m.title}</p>{m.detail && <p className="text-sm text-muted-foreground">{m.detail}</p>}</div>
              <RowMenu label={m.title} onEdit={() => setMile(m)} onDelete={() => run(m.title, () => items(ctx.id, 'milestones').remove(m.id))} /></div>
          </li>)}</ol>
        )}</CardContent></Card>
      <Card><CardHeader><CardTitle className="text-lg">All figures</CardTitle><CardDescription>Every dated figure on the profile, with its source.</CardDescription></CardHeader>
        <CardContent>{!d.metrics.length ? <Empty>No figures yet.</Empty> : <div className="overflow-x-auto rounded-lg border"><Table><TableHeader className="bg-muted"><TableRow><TableHead>Measure</TableHead><TableHead>As of</TableHead><TableHead className="text-right">Value</TableHead><TableHead>Source</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
          <TableBody>{[...d.metrics].reverse().map((x: any) => <TableRow key={x.id}><TableCell>{cat[x.metric]?.label ?? x.metric}</TableCell><TableCell className="tabular-nums">{date(x.as_of)}</TableCell>
            <TableCell className="text-right">{x.currency ? <Amount v={x.value} currency={x.currency} est={x.estimated} /> : <span className="tabular-nums">{cat[x.metric]?.pct ? pct(x.value) : num(x.value)}{x.estimated ? ' est.' : ''}</span>}</TableCell>
            <TableCell>{SOURCES[x.source]} <Source url={x.source_url} /></TableCell><TableCell><RowMenu label="Figure" onDelete={() => run('this figure', () => items(ctx.id, 'metrics').remove(x.id))} /></TableCell></TableRow>)}</TableBody></Table></div>}</CardContent></Card>
      {mile && <ItemDialog orgId={ctx.id} title={mile.id ? 'Edit milestone' : 'Add a milestone'} onClose={() => setMile(null)} initial={mile}
        fields={[{ k: 'on_date', label: 'Date', type: 'date', required: true, half: true }, { k: 'title', label: 'Milestone', required: true, half: true, max: 200 }, { k: 'detail', label: 'Detail', type: 'textarea' }]}
        onSubmit={async v => { mile.id ? await items(ctx.id, 'milestones').save(mile.id, v) : await items(ctx.id, 'milestones').add(v); ok('Milestone saved'); reload(); }} />}
      {adding && <MetricDialog ctx={ctx} metrics={Object.keys(cat)} onClose={() => setAdding(false)} onDone={() => { reload(); ctx.reloadAll(); }} />}
      {dialog}
    </div>
  );
}

/** Claims, section requests and feedback for the My activity tab. */
export function ProfileActivity({ id, version }: { id: string; version: number }) {
  const { d, reload } = useSection<any>(id, 'activity', version, true);
  const [rejecting, setRejecting] = useState<any>(null);
  const [note, setNote] = useState('');
  if (!d) return <Skeleton className="h-40 w-full" />;
  const review = async (c: any, status: string, review_note = '') => { try { await patch(`/api/org-claims/${c.id}`, { status, review_note }); ok(status === 'approved' ? 'Claim approved' : 'Claim rejected'); setRejecting(null); setNote(''); reload(); } catch (e) { fail(e); } };
  return (
    <>
      <Card><CardHeader><CardTitle className="text-lg">Profile claims</CardTitle><CardDescription>Founders who asked to manage this profile. An approved claimant can suggest corrections, which join Directory requests.</CardDescription></CardHeader>
        <CardContent>{!d.claims.length ? <Empty>No claims.</Empty> : <ul className="divide-y text-sm">{d.claims.map((c: any) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div><p className="font-medium">{c.user_name} <span className="font-normal text-muted-foreground">{c.role_title}</span></p><p className="text-xs text-muted-foreground">{c.work_email}, {ago(c.created_at)}{c.evidence ? `. ${c.evidence}` : ''}</p>{c.review_note && <p className="text-xs">Note: {c.review_note}</p>}</div>
          {c.status === 'pending' ? <span className="flex gap-2"><Button size="sm" onClick={() => review(c, 'approved')}>Approve</Button><Button size="sm" variant="outline" onClick={() => setRejecting(c)}>Reject</Button></span> : <Badge variant="outline" className="font-normal capitalize">{c.status}{c.reviewed_by_name ? ` by ${c.reviewed_by_name}` : ''}</Badge>}
        </li>)}</ul>}</CardContent></Card>
      <Card><CardHeader><CardTitle className="text-lg">Requests on this profile</CardTitle></CardHeader>
        <CardContent>{!d.requests.length ? <Empty>No requests.</Empty> : <ul className="divide-y text-sm">{d.requests.map((r: any) => <li key={r.id} className="flex items-center justify-between gap-2 py-2"><div className="min-w-0"><a href={`/directory/requests?open=${r.id}`} onClick={e => linkClick(e, `/directory/requests?open=${r.id}`)} className="font-medium underline-offset-4 hover:underline">{r.section ? `Update ${SECTION_TITLE[r.section] ?? r.section}` : r.kind === 'edit' ? `Edit ${r.field.replace(/_/g, ' ')}` : r.kind}</a><p className="truncate text-xs text-muted-foreground">{r.requested_by_name}, {ago(r.created_at)}. {r.message}</p></div><Badge variant="outline" className="font-normal">{r.status.replace('_', ' ')}</Badge></li>)}</ul>}</CardContent></Card>
      <Card><CardHeader><CardTitle className="text-lg">Section feedback</CardTitle></CardHeader>
        <CardContent>{!d.feedback.length ? <Empty>No feedback yet.</Empty> : <ul className="flex flex-col gap-1 text-sm">{d.feedback.map((f: any) => <li key={f.section} className="flex justify-between gap-2"><span>{SECTION_TITLE[f.section] ?? f.section}</span><span className="tabular-nums text-muted-foreground">{num(f.yes)} helpful, {num(f.no)} not helpful</span></li>)}</ul>}</CardContent></Card>
      <ResponsiveDialog open={!!rejecting} onOpenChange={o => !o && setRejecting(null)} title="Reject the claim" description="The founder sees this note."
        footer={<><Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button><Button variant="destructive" disabled={!note.trim()} onClick={() => review(rejecting, 'rejected', note)}>Reject claim</Button></>}>
        <Field><FieldLabel htmlFor="cl-note">Reason</FieldLabel><Textarea id="cl-note" value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></Field>
      </ResponsiveDialog>
    </>
  );
}

/** Printable key metrics and facts, appended to the downloaded profile. */
export function PrintSummary({ s }: { s: Summary | null }) {
  const { fmt } = useMoney();
  const fromInr = (v: number | null, c = 'INR') => v == null ? '' : fmt(v, c).text;
  if (!s) return null;
  const rows = s.key_metrics.filter(m => m.value != null || m.text);
  return (
    <div className="print-sheet hidden text-[11pt] text-black print:block">
      <h2 className="mb-1 mt-4 text-[14pt] font-semibold">Key metrics</h2>
      <table className="mb-4 w-full"><tbody>{rows.map(m => <tr key={m.key}><th className="w-56 py-1 pr-4 text-left font-medium">{m.label}</th><td className="py-1">{m.value == null ? m.text : m.money ? fromInr(m.value, m.currency) : m.ratio ? ratio(m.value) : num(m.value)}{m.value != null && m.text ? ` (${m.text})` : ''}{m.estimated ? ' (estimate)' : ''}</td></tr>)}</tbody></table>
      {s.standing && <p>Rank in competitor set: {ordinal(s.standing.ranks.overall!)} of {s.standing.size} (score {s.standing.score}).</p>}
      <p>Sections with data: {s.sections.map(k => SECTION_TITLE[k]).join(', ')}.</p>
    </div>
  );
}
