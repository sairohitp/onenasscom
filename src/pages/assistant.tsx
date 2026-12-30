import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Download, FileSpreadsheet, MessageSquarePlus, Paperclip, Search, Trash2, X } from 'lucide-react';
import { api, del, post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { download, downloadXlsx, readSheet, toCsv } from '@/lib/csv';
import { ago, num } from '@/lib/format';
import { linkClick, navigate, useLocation } from '@/lib/router';
import { useDebounced } from '@/hooks/use-debounced';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Message, MessageContent } from '@/components/ui/message';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ReportChart, ReportTable, type ReportResult, type ReportSpec } from '@/components/app/report-chart';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, NotFound, useConfirm } from '@/components/app/states';

// The assistant (feature wave 5): questions answered from the platform's records, with how each was read and the
// records behind it. Routes: /assistant (new chat, ?q= asks at once), /assistant/:id (a saved chat), /assistant/files.

type Info = { provider: 'records' | 'claude'; model: string | null; web: boolean; skills: { key: string; label: string; hint: string }[]; usage: { questions: number; claude: number; tin: number; tout: number } };
type Data = {
  understood?: string[]; sources?: { label: string; detail?: string; link?: string }[]; table?: { columns: string[]; rows: (string | number)[][] };
  report?: { spec: ReportSpec; result: ReportResult }; records?: { id: string; title: string; type: 'organization' | 'person'; detail: string }[];
  suggestions?: string[]; note?: string; attachment?: { name: string; rows: number };
};
type Msg = { id: string; role: 'user' | 'assistant'; text: string; data: Data | null; provider?: string; created_at: number };
type Chat = { id: string; title: string; updated_at: number };
type Attachment = { name: string; columns: string[]; rows: Record<string, string>[] };
type Hit = { id: string; title: string; type: 'organization' | 'person'; kind?: string; sector?: string; designation?: string; organization_name?: string };

const MAX_FILE = 100 * 1024;
const draftKey = (chat: string) => `assistant-draft:${chat || 'new'}`;

export default function Assistant({ path }: { path: string }) {
  if (path === '/assistant') return <Workspace key="new" />;
  if (path === '/assistant/files') return <Files />;
  const m = path.match(/^\/assistant\/([0-9a-f-]{36})$/);
  return m ? <Workspace key={m[1]} chatId={m[1]} /> : <NotFound />;
}

// ================================================================================================ workspace

function Workspace({ chatId }: { chatId?: string }) {
  useCrumbs([{ label: 'Assistant', to: '/assistant' }, ...(chatId ? [{ label: 'Chat' }] : [])]);
  const { query } = useLocation();
  const [info, setInfo] = useState<Info | null>(null);
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [search, setSearch] = useState('');
  const dsearch = useDebounced(search, 250);
  const [msgs, setMsgs] = useState<Msg[] | null>(chatId ? null : []);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [web, setWeb] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const end = useRef<HTMLDivElement>(null);
  const asked = useRef(false);

  const loadChats = () => api<{ rows: Chat[] }>(`/api/assistant/chats${dsearch ? `?q=${encodeURIComponent(dsearch)}` : ''}`).then(r => setChats(r.rows)).catch(() => setChats([]));
  useEffect(() => { api<Info>('/api/assistant/info').then(setInfo).catch(e => setErr(e.message)); }, []);
  useEffect(() => { loadChats(); }, [dsearch]);
  useEffect(() => {
    if (!chatId) return;
    api<{ messages: Msg[] }>(`/api/assistant/chats/${chatId}`).then(r => setMsgs(r.messages)).catch(e => setErr(e.message));
  }, [chatId]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs?.length, busy]);

  const ask = async (text: string, attachment?: Attachment) => {
    if (busy || !text.trim()) return false;
    setBusy(true);
    const temp: Msg = { id: 'pending', role: 'user', text, data: attachment ? { attachment: { name: attachment.name, rows: attachment.rows.length } } : null, created_at: Date.now() };
    setMsgs(m => [...(m ?? []), temp]);
    try {
      const r = await post<{ chat_id: string; question: Msg; message: Msg }>('/api/assistant/ask', { text, chat_id: chatId, attachment, web });
      setMsgs(m => [...(m ?? []).filter(x => x.id !== 'pending'), r.question, r.message]);
      setInfo(i => i && { ...i, usage: { ...i.usage, questions: i.usage.questions + 1 } });
      if (!chatId) { localStorage.removeItem(draftKey('')); navigate(`/assistant/${r.chat_id}`, true); }
      else loadChats();
      return true;
    } catch (e) {
      setMsgs(m => (m ?? []).filter(x => x.id !== 'pending'));
      fail(e);
      return false;
    } finally { setBusy(false); }
  };
  // Home's Ask box opens /assistant?q=...: ask it once.
  useEffect(() => { const q = query.get('q'); if (!chatId && q && !asked.current) { asked.current = true; ask(q); } }, []);

  const removeChat = async (c: Chat) => {
    if (!(await confirm({ title: 'Delete this chat?', description: `"${c.title}" and its answers are removed. Files you kept from it stay under Files.`, action: 'Delete chat', destructive: true }))) return;
    try { await del(`/api/assistant/chats/${c.id}`); setChats(x => x?.filter(y => y.id !== c.id) ?? null); if (c.id === chatId) navigate('/assistant'); } catch (e) { fail(e); }
  };

  const usage = info && `${plural(info.usage.questions, 'question')} this month${info.provider === 'claude' ? `, ${num(info.usage.tin + info.usage.tout)} Claude tokens` : ''}`;
  return (
    <Page>
      <PageHeader title="Assistant" description="Ask about the records in onenasscom. Each answer shows how the question was read and the records it used."
        actions={<><Button variant="outline" onClick={() => navigate('/assistant/files')}><FileSpreadsheet /> Files</Button><Button onClick={() => navigate('/assistant')}><MessageSquarePlus /> New chat</Button></>} />
      {err && <LoadError message={err} />}
      <div className="grid min-h-[calc(100dvh-14rem)] gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col gap-2" aria-label="Chats">
          <div className="relative"><Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search chats" className="pl-8" aria-label="Search chats" /></div>
          {!chats ? <Skeleton className="h-24" /> : !chats.length ? <p className="px-1 text-sm text-muted-foreground">{dsearch ? 'No chat matches.' : 'Your chats appear here.'}</p> : (
            <ul className="flex flex-col">{chats.map(c => (
              <li key={c.id} className={`group flex items-center gap-1 rounded-md pr-1 ${c.id === chatId ? 'bg-muted' : 'hover:bg-muted/50'}`}>
                <a href={`/assistant/${c.id}`} onClick={e => linkClick(e, `/assistant/${c.id}`)} className="min-w-0 flex-1 px-2 py-1.5">
                  <span className="block truncate text-sm">{c.title}</span><span className="text-xs text-muted-foreground">{ago(c.updated_at)}</span></a>
                <Button variant="ghost" size="icon" className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Delete ${c.title}`} onClick={() => removeChat(c)}><Trash2 /></Button>
              </li>
            ))}</ul>
          )}
          {usage && <p className="mt-auto px-1 pt-4 text-xs text-muted-foreground">{usage}. Answers by {info!.provider === 'claude' ? 'Claude, from the records engine\'s facts' : 'the records engine'}.</p>}
        </aside>

        <section className="flex min-h-0 min-w-0 flex-col gap-4" aria-label="Conversation">
          <div className="flex min-h-0 flex-1 flex-col gap-6" aria-live="polite">
            {!msgs ? <Skeleton className="h-40" /> : !msgs.length ? <Starter info={info} onPick={t => ask(t)} /> : msgs.map(m => m.role === 'user'
              ? <Message key={m.id} align="end"><MessageContent><Bubble variant="muted" align="end"><BubbleContent className="whitespace-pre-wrap">{m.text.replace(/@\[([^\]]+)\]\((?:organization|person):[0-9a-f-]{36}\)/g, '@$1')}</BubbleContent></Bubble>
                  {m.data?.attachment && <span className="self-end text-xs text-muted-foreground">Attached {m.data.attachment.name}, {plural(m.data.attachment.rows, 'row')}</span>}</MessageContent></Message>
              : <AnswerView key={m.id} msg={m} chatId={chatId} onAsk={t => ask(t)} />)}
            {busy && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Reading the records</div>}
            <div ref={end} />
          </div>
          <Composer chatId={chatId ?? ''} info={info} busy={busy} web={web} setWeb={setWeb} onSend={ask} />
        </section>
      </div>
      {confirmDialog}
    </Page>
  );
}
const plural = (n: number, w: string) => `${num(n)} ${n === 1 ? w : w + 's'}`;

function Starter({ info, onPick }: { info: Info | null; onPick: (t: string) => void }) {
  const examples = ['How many startups are in the directory by sector?', 'Fintech startups in Bengaluru', 'Applications by round in each campaign', 'Event order value by month this year'];
  return (
    <Empty className="flex-1 border">
      <EmptyHeader><EmptyTitle>Ask about the records</EmptyTitle>
        <EmptyDescription>Counts, breakdowns and lists across organisations, people, applications, events, orders, funding, meetings and tickets. Type @ to ask about one record, or / for prepared tasks. Answers come only from what is recorded here.</EmptyDescription></EmptyHeader>
      <div className="flex max-w-xl flex-wrap justify-center gap-2">
        {examples.map(e => <Button key={e} variant="outline" size="sm" onClick={() => onPick(e)}>{e}</Button>)}
        {info?.skills.slice(0, 3).map(s => <Button key={s.key} variant="outline" size="sm" onClick={() => onPick(`/${s.key}`)}>{s.label}</Button>)}
      </div>
    </Empty>
  );
}

// ================================================================================================ one answer

function AnswerView({ msg, chatId, onAsk }: { msg: Msg; chatId?: string; onAsk: (t: string) => void }) {
  const d = msg.data ?? {};
  const table = d.table;
  const title = (msg.text.split(/[.:]/)[0] || 'Answer').slice(0, 80);
  const exportRows = (): unknown[][] => table ? [table.columns, ...table.rows] : d.records ? [['Name', 'Type', 'Details'], ...d.records.map(r => [r.title, r.type === 'organization' ? 'Organization' : 'Person', r.detail])] : [];
  const keep = async () => {
    const rows = exportRows();
    try { await post('/api/assistant/files', { name: title, columns: rows[0], rows: rows.slice(1), chat_id: chatId }); ok('Kept under Files'); } catch (e) { fail(e); }
  };
  return (
    <Message>
      <MessageContent>
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
        {d.note && <p className="text-xs text-muted-foreground">{d.note}</p>}
        {d.report && d.report.spec.dims.length > 0 && d.report.spec.chart !== 'table' && <div className="max-w-3xl rounded-lg border p-3"><ReportChart result={d.report.result} spec={d.report.spec} height={240} compactView /></div>}
        {table && (d.report ? d.report.spec.dims.length > 0 && <div className="max-w-3xl"><ReportTable result={d.report.result} max={50} /></div> : <SimpleTable table={table} />)}
        {d.records && d.records.length > 0 && (
          <ul className="flex max-w-3xl flex-col divide-y rounded-lg border">{d.records.map(r => {
            const to = r.type === 'organization' ? `/organizations/${r.id}` : `/people/${r.id}`;
            return <li key={r.id}><a href={to} onClick={e => linkClick(e, to)} className="flex gap-3 px-3 py-2 text-sm hover:bg-muted/50"><span className="min-w-0 flex-1 truncate font-medium">{r.title}</span><span className="shrink-0 truncate text-xs text-muted-foreground">{r.detail}</span></a></li>;
          })}</ul>
        )}
        {d.suggestions && d.suggestions.length > 0 && <div className="flex flex-wrap gap-2">{d.suggestions.map(s => <Button key={s} variant="outline" size="sm" onClick={() => onAsk(s)}>{s}</Button>)}</div>}
        {((d.understood?.length ?? 0) > 0 || (d.sources?.length ?? 0) > 0) && (
          <div className="flex max-w-3xl flex-col gap-1 border-t pt-2 text-xs text-muted-foreground">
            {d.understood && d.understood.length > 0 && <p><span className="font-medium text-foreground">Read as</span> {d.understood.join('; ')}</p>}
            {d.sources && d.sources.length > 0 && <p><span className="font-medium text-foreground">Sources</span> {d.sources.map((s, i) => <span key={i}>{i > 0 && ' · '}{s.link ? <a href={s.link} onClick={e => linkClick(e, s.link!)} className="underline">{s.label}</a> : s.label}{s.detail && ` (${s.detail})`}</span>)}</p>}
            <p>{msg.provider === 'claude' ? 'Worded by Claude from the facts above.' : 'Computed by the records engine.'} {ago(msg.created_at)}</p>
          </div>
        )}
        {exportRows().length > 1 && (
          <div className="flex gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Download /> Download</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => downloadXlsx(`${safe(title)}.xlsx`, exportRows()).catch(fail)}>Excel (.xlsx)</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => download(`${safe(title)}.csv`, toCsv(exportRows()))}>CSV</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => download(`${safe(title)}.json`, toJson(exportRows()), 'application/json')}>JSON</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => download(`${safe(title)}.rtf`, toRtf(title, msg.text, exportRows()), 'application/rtf')}>Word (.rtf)</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => printTable(title, msg.text, exportRows())}>Print or save as PDF</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" onClick={keep}><FileSpreadsheet /> Keep in Files</Button>
          </div>
        )}
      </MessageContent>
    </Message>
  );
}

function SimpleTable({ table }: { table: { columns: string[]; rows: (string | number)[][] } }) {
  const [n, setN] = useState(50);
  return (
    <div className="max-w-3xl overflow-x-auto rounded-lg border">
      <table className="w-full text-sm"><thead className="bg-muted"><tr>{table.columns.map(c => <th key={c} className="px-3 py-2 text-left font-medium">{c}</th>)}</tr></thead>
        <tbody>{table.rows.slice(0, n).map((r, i) => <tr key={i} className="border-t">{r.map((v, j) => <td key={j} className={`px-3 py-1.5 ${typeof v === 'number' ? 'text-right tabular-nums' : ''}`}>{typeof v === 'number' ? num(v) : v}</td>)}</tr>)}</tbody></table>
      {table.rows.length > n && <button className="w-full border-t py-2 text-sm text-muted-foreground hover:bg-muted/50" onClick={() => setN(x => x + 100)}>Show {num(Math.min(100, table.rows.length - n))} more of {num(table.rows.length - n)}</button>}
    </div>
  );
}

const safe = (s: string) => s.replace(/[^\w -]+/g, '').trim().slice(0, 60) || 'answer';
const toJson = (rows: unknown[][]) => JSON.stringify(rows.slice(1).map(r => Object.fromEntries((rows[0] as string[]).map((c, i) => [c, r[i]]))), null, 2);
const rtfEsc = (s: unknown) => String(s ?? '').replace(/[\\{}]/g, m => '\\' + m).replace(/[^\x00-\x7f]/g, c => `\\u${c.charCodeAt(0) > 32767 ? c.charCodeAt(0) - 65536 : c.charCodeAt(0)}?`);
/** A Word-readable document: RTF opens in Word with the heading, the answer and the table. */
function toRtf(title: string, text: string, rows: unknown[][]) {
  const cols = (rows[0] ?? []).length || 1, w = Math.floor(9000 / cols);
  const cells = (r: unknown[], bold: boolean) => `\\trowd\\trgaph80${Array.from({ length: cols }, (_, i) => `\\clbrdrt\\brdrs\\clbrdrb\\brdrs\\clbrdrl\\brdrs\\clbrdrr\\brdrs\\cellx${w * (i + 1)}`).join('')}${r.map(v => `\\pard\\intbl${bold ? '\\b ' : ' '}${rtfEsc(v)}${bold ? '\\b0' : ''}\\cell`).join('')}\\row`;
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\fs20{\\pard\\b\\fs28 ${rtfEsc(title)}\\b0\\fs20\\par}{\\pard ${rtfEsc(text)}\\par}\\par ${rows.map((r, i) => cells(r, i === 0)).join('')}\\pard\\par}`;
}
function printTable(title: string, text: string, rows: unknown[][]) {
  const w = window.open('', '_blank'); if (!w) { fail(new Error('Allow pop-ups for this site to print.')); return; }
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  w.document.write(`<!doctype html><title>${esc(title)}</title><style>body{font:12px Inter,Arial,sans-serif;margin:24px}h1{font-size:16px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#f4f4f5}</style><h1>${esc(title)}</h1><p>${esc(text)}</p><table><thead><tr>${(rows[0] ?? []).map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
  w.document.close(); w.focus(); w.print();
}

// ================================================================================================ composer

function Composer({ chatId, info, busy, web, setWeb, onSend }: { chatId: string; info: Info | null; busy: boolean; web: boolean; setWeb: (v: boolean) => void; onSend: (t: string, a?: Attachment) => Promise<boolean> }) {
  const [text, setText] = useState(() => localStorage.getItem(draftKey(chatId)) ?? '');
  const [att, setAtt] = useState<Attachment | null>(null);
  const [mentions, setMentions] = useState<Record<string, Hit>>({});
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (text) localStorage.setItem(draftKey(chatId), text); else localStorage.removeItem(draftKey(chatId)); }, [text, chatId]);

  // The word being typed decides the menu: "/skill" lists tasks, "@name" looks names up.
  const caret = box.current?.selectionStart ?? text.length;
  const word = text.slice(0, caret).match(/(^|\s)([/@])([^\s/@]{0,40})$/);
  const slash = word?.[2] === '/' && word[1] === '' && text.slice(0, caret) === word[0] ? word[3].toLowerCase() : null;
  const at = word?.[2] === '@' ? word[3] : null;
  const datt = useDebounced(at, 200);
  useEffect(() => {
    if (!datt || datt.length < 2) { setHits([]); return; }
    api<{ results: Hit[] }>(`/api/directory/search?q=${encodeURIComponent(datt)}&target=all`).then(r => { setHits(r.results.slice(0, 8)); setActive(0); }).catch(() => setHits([]));
  }, [datt]);
  const skills = slash !== null ? (info?.skills ?? []).filter(s => s.key.includes(slash) || s.label.toLowerCase().includes(slash)) : [];
  const menu: { key: string; label: string; hint: string; pick: () => void }[] = slash !== null
    ? skills.map(s => ({ key: s.key, label: `/${s.key}`, hint: s.hint, pick: () => { setText(`/${s.key} `); box.current?.focus(); } }))
    : at !== null ? hits.map(h => ({ key: h.id, label: h.title, hint: h.type === 'organization' ? [h.kind, h.sector].filter(Boolean).join(' · ') : [h.designation, h.organization_name].filter(Boolean).join(' · '), pick: () => {
      const before = text.slice(0, caret).replace(/@[^\s/@]*$/, `@${h.title} `);
      setText(before + text.slice(caret)); setMentions(m => ({ ...m, [h.title]: h })); setHits([]); box.current?.focus();
    } })) : [];

  // Mentions travel as @[Name](type:id) so the server knows exactly which record is meant.
  const encode = (t: string) => Object.values(mentions).reduce((s, h) => s.split(`@${h.title}`).join(`@[${h.title}](${h.type}:${h.id})`), t);
  const send = async () => {
    const t = text.trim(); if (!t || busy) return;
    if (await onSend(encode(t), att ?? undefined)) { setText(''); setAtt(null); setMentions({}); }
  };
  const attach = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_FILE) { fail(new Error(`${f.name} is ${num(Math.round(f.size / 1024))} KB. Attach files up to 100 KB.`)); return; }
    try {
      if (/\.txt$/i.test(f.name)) { const lines = (await f.text()).split(/\r?\n/).map(l => l.trim()).filter(Boolean); setAtt({ name: f.name, columns: ['Name'], rows: lines.map(l => ({ Name: l })) }); }
      else { const s = await readSheet(f); if (!s.columns.length) throw new Error(`${f.name} has no header row.`); setAtt({ name: f.name, ...s }); }
      if (!text.trim()) setText('/match-list ');
    } catch (e) { fail(e); }
    if (file.current) file.current.value = '';
  };

  return (
    <div className="relative">
      {menu.length > 0 && (
        <ul role="listbox" aria-label={slash !== null ? 'Prepared tasks' : 'Directory records'} className="absolute bottom-full left-0 z-20 mb-2 max-h-72 w-full max-w-lg overflow-y-auto rounded-lg border bg-popover p-1 shadow-md">
          {menu.map((o, i) => <li key={o.key} role="option" aria-selected={i === active}>
            <button type="button" onMouseDown={e => { e.preventDefault(); o.pick(); }} className={`flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left text-sm ${i === active ? 'bg-muted' : 'hover:bg-muted/50'}`}>
              <span className="font-medium">{o.label}</span>{o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}</button></li>)}
        </ul>
      )}
      <div className="rounded-lg border bg-background focus-within:ring-2 focus-within:ring-ring/50">
        {att && <div className="flex items-center gap-2 border-b px-3 py-2 text-sm"><Paperclip className="size-4 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{att.name}, {plural(att.rows.length, 'row')}, {plural(att.columns.length, 'column')}</span>
          <Button variant="ghost" size="icon" className="size-7" aria-label="Remove attachment" onClick={() => setAtt(null)}><X /></Button></div>}
        <Textarea ref={box} value={text} onChange={e => setText(e.target.value)} rows={2} maxLength={2000} aria-label="Question" placeholder="Ask about the records. @ mentions a record, / lists prepared tasks."
          className="min-h-16 resize-none border-0 shadow-none focus-visible:ring-0"
          onKeyDown={e => {
            if (menu.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setActive(a => (a + (e.key === 'ArrowDown' ? 1 : menu.length - 1)) % menu.length); return; }
            if (menu.length && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) { e.preventDefault(); menu[Math.min(active, menu.length - 1)].pick(); return; }
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
          }} />
        <div className="flex items-center gap-2 px-2 pb-2">
          <input ref={file} type="file" accept=".csv,.xlsx,.txt" className="hidden" onChange={e => attach(e.target.files?.[0])} />
          <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label="Attach a file" onClick={() => file.current?.click()}><Paperclip /></Button></TooltipTrigger>
            <TooltipContent>Attach a .csv, .xlsx or .txt list, up to 100 KB. It is read in your browser and sent with this question only.</TooltipContent></Tooltip>
          <Tooltip><TooltipTrigger asChild><div className="flex items-center gap-2">
            <Switch id="as-web" checked={web && !!info?.web} onCheckedChange={setWeb} disabled={!info?.web} /><Label htmlFor="as-web" className={`text-xs font-normal ${info?.web ? '' : 'text-muted-foreground'}`}>Web search</Label></div></TooltipTrigger>
            <TooltipContent>{info?.web ? 'Lets Claude add web results, marked as from the web, next to the records.' : 'Web search needs the Claude provider, which an owner turns on by adding an Anthropic API key. Answers now come from the records only.'}</TooltipContent></Tooltip>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{text.length > 1500 ? `${num(2000 - text.length)} left` : ''}</span>
          <Button size="icon" className="size-8" aria-label="Ask" disabled={busy || !text.trim()} onClick={send}><ArrowUp /></Button>
        </div>
      </div>
    </div>
  );
}

// ================================================================================================ files

type FileRow = { id: string; name: string; chat_id: string | null; chat_title: string | null; created_at: number; row_count: number };

function Files() {
  useCrumbs([{ label: 'Assistant', to: '/assistant' }, { label: 'Files' }]);
  const [rows, setRows] = useState<FileRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fmt, setFmt] = useState('xlsx');
  const [confirm, confirmDialog] = useConfirm();
  const load = () => api<{ rows: FileRow[] }>('/api/assistant/files').then(r => setRows(r.rows)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const get = async (f: FileRow) => {
    try {
      const d = await api<{ name: string; columns: string[]; rows: unknown[][] }>(`/api/assistant/files/${f.id}`);
      const all = [d.columns, ...d.rows], n = safe(d.name);
      if (fmt === 'xlsx') await downloadXlsx(`${n}.xlsx`, all);
      else if (fmt === 'csv') download(`${n}.csv`, toCsv(all));
      else if (fmt === 'json') download(`${n}.json`, toJson(all), 'application/json');
      else if (fmt === 'rtf') download(`${n}.rtf`, toRtf(d.name, '', all), 'application/rtf');
      else printTable(d.name, '', all);
    } catch (e) { fail(e); }
  };
  const remove = async (f: FileRow) => {
    if (!(await confirm({ title: `Delete ${f.name}?`, description: 'The kept table is removed. The chat it came from stays.', action: 'Delete file', destructive: true }))) return;
    try { await del(`/api/assistant/files/${f.id}`); setRows(r => r?.filter(x => x.id !== f.id) ?? null); } catch (e) { fail(e); }
  };
  const formats = useMemo(() => [['xlsx', 'Excel'], ['csv', 'CSV'], ['json', 'JSON'], ['rtf', 'Word'], ['pdf', 'PDF']], []);
  return (
    <Page>
      <PageHeader title="Files" description="Tables you kept from answers. Download each in the format you need; Word files are .rtf, which Word opens, and PDF goes through the print dialog."
        actions={<Button variant="outline" onClick={() => navigate('/assistant')}>Back to the assistant</Button>} />
      <Tabs value={fmt} onValueChange={setFmt}><TabsList>{formats.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}</TabsList></Tabs>
      {err ? <LoadError message={err} retry={load} /> : !rows ? <Skeleton className="h-24" /> : !rows.length ? (
        <Empty className="border"><EmptyHeader><EmptyTitle>No files yet</EmptyTitle><EmptyDescription>Use Keep in Files under an answer with a table to keep it here.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm"><thead className="bg-muted"><tr><th className="px-3 py-2 text-left font-medium">File</th><th className="px-3 py-2 text-left font-medium">From chat</th><th className="px-3 py-2 text-right font-medium">Rows</th><th className="px-3 py-2 text-left font-medium">Kept</th><th className="w-24" /></tr></thead>
            <tbody>{rows.map(f => <tr key={f.id} className="border-t">
              <td className="px-3 py-2 font-medium">{f.name}</td>
              <td className="px-3 py-2 text-muted-foreground">{f.chat_id ? <a href={`/assistant/${f.chat_id}`} onClick={e => linkClick(e, `/assistant/${f.chat_id}`)} className="hover:underline">{f.chat_title}</a> : 'Chat deleted'}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num(f.row_count)}</td>
              <td className="px-3 py-2 text-muted-foreground">{ago(f.created_at)}</td>
              <td className="px-3 py-2"><div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Download ${f.name}`} onClick={() => get(f)}><Download /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Delete ${f.name}`} onClick={() => remove(f)}><Trash2 /></Button></div></td>
            </tr>)}</tbody></table>
        </div>
      )}
      {confirmDialog}
    </Page>
  );
}

