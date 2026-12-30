// Badges (Sched S:8): a template gallery, an editor with the badge at the right that follows every change, front and back,
// and a print sheet. Sizes are real millimetres, so the screen preview is the printed size.
import { useEffect, useMemo, useState } from 'react';
import { IdCard, LayoutTemplate, Pencil, Printer, Users } from 'lucide-react';
import { api, patch } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { plural } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Barcode } from '@/components/app/barcode';
import { QrCode } from '@/components/app/qr';

export type Design = {
  template: string; size: string; medium: string; theme: string; roles: string[];
  front: { org: boolean; ticket: boolean; event: boolean; qr: boolean; barcode: boolean; banner: boolean };
  back: { on: boolean; heading: string; text: string; qr_event: boolean; name: boolean };
};
type Person = { id: string; name: string; organization: string; ticket: string; code: string; ticket_type_id?: string; speaker?: boolean };
type Data = { attendees: (Person & { status: string })[]; people: { id: string; name: string; organization: string; kind: string }[]; layout: Design; has_banner: boolean };

const TEMPLATES: [string, string, string][] = [
  ['classic', 'Classic', 'Name centred, event above, ticket below.'], ['banner', 'Banner', 'The event in a coloured band across the top.'],
  ['stripe', 'Footer band', 'The ticket type in a coloured band at the foot.'], ['minimal', 'Minimal', 'Left-aligned name with a coloured rule.'],
];
const SIZES: [string, string, number, number][] = [['3x4', '3" x 4" portrait', 76, 102], ['4x3', '4" x 3" landscape', 102, 76], ['4x6', '4" x 6" portrait', 102, 152], ['a6', 'A6 portrait', 105, 148]];
const MEDIA: [string, string][] = [['sheet', 'Plain A4 sheet, cut by hand'], ['perforated', 'Perforated edges'], ['card', 'Badge printer, one card each']];
const THEMES: [string, string, string][] = [['black', 'Black', '#111111'], ['red', 'Nasscom red', '#C93733'], ['grey', 'Grey', '#5f6368']];
const KIND: Record<string, string> = { speaker: 'Speaker', moderator: 'Moderator', artist: 'Artist' };
const mm = (size: string) => { const s = SIZES.find(x => x[0] === size) ?? SIZES[0]!; return { w: s[2], h: s[3] }; };

function Face({ d, side, p, event, banner }: { d: Design; side: 'front' | 'back'; p: Person; event: { id: string; title: string }; banner: boolean }) {
  const { w, h } = mm(d.size), colour = (THEMES.find(t => t[0] === d.theme) ?? THEMES[0]!)[2], f = d.front;
  const box = 'relative flex shrink-0 flex-col overflow-hidden bg-white text-black break-inside-avoid border border-neutral-300 print:border-neutral-400';
  const style = { width: `${w}mm`, height: `${h}mm` };
  if (side === 'back') return (
    <div className={`${box} items-center justify-center gap-2 p-[5mm] text-center`} style={style}>
      {d.back.name && <p className="text-lg font-semibold leading-tight">{p.name}</p>}
      {d.back.heading && <p className="font-medium" style={{ color: colour }}>{d.back.heading}</p>}
      {d.back.text && <p className="whitespace-pre-line text-xs leading-snug">{d.back.text}</p>}
      {d.back.qr_event && <QrCode text={`${location.origin}/e/${event.id}`} label="Code that opens the event page" className="size-[24mm]" />}
    </div>
  );
  const code = p.code && (f.qr ? <QrCode text={p.code} label={`Check-in code for ${p.name}`} className="size-[22mm]" /> : f.barcode ? <Barcode value={p.code} className="h-[10mm] w-[56mm] max-w-full" /> : null);
  const ticket = f.ticket && p.ticket;
  const img = f.banner && banner && <img src={`/api/public/event/${event.id}/banner`} alt="" className="h-[14mm] w-full object-cover" />;
  if (d.template === 'minimal') return (
    <div className={`${box} justify-between p-[6mm]`} style={style}>
      <div className="flex flex-col gap-1">{img}{f.event && <p className="text-xs text-neutral-600">{event.title}</p>}</div>
      <div className="flex flex-col gap-1"><p className="text-2xl font-semibold leading-tight">{p.name}</p><span className="h-[1mm] w-[16mm]" style={{ background: colour }} />
        {f.org && p.organization && <p className="text-sm">{p.organization}</p>}{ticket && <p className="text-xs text-neutral-600">{p.ticket}</p>}</div>
      <div>{code}</div>
    </div>
  );
  return (
    <div className={`${box} items-center text-center`} style={style}>
      {d.template === 'banner' ? <div className="w-full px-[4mm] py-[3mm] text-xs font-medium text-white" style={{ background: colour }}>{f.event ? event.title : '\u00a0'}</div> : img}
      {d.template === 'banner' && img}
      <div className="flex flex-1 flex-col items-center justify-center gap-1 px-[5mm]">
        {f.event && d.template !== 'banner' && <p className="text-xs text-neutral-600">{event.title}</p>}
        <p className="text-2xl font-semibold leading-tight">{p.name}</p>
        {f.org && p.organization && <p className="text-sm">{p.organization}</p>}
        {ticket && d.template === 'classic' && <span className="rounded-full border px-2 text-xs" style={{ borderColor: colour, color: colour }}>{p.ticket}</span>}
        {code && <div className="mt-1">{code}</div>}
      </div>
      {d.template === 'stripe' && <div className="w-full py-[2.5mm] text-sm font-medium text-white" style={{ background: colour }}>{ticket ? p.ticket : '\u00a0'}</div>}
    </div>
  );
}

const SAMPLE: Person = { id: 'sample', name: 'Aditi Rao', organization: 'Acme Robotics', ticket: 'Delegate', code: 'SAMPLE-0001' };

export function EventBadges({ e, admin, onChanged, tickets }: { e: { id: string; title: string }; admin: boolean; onChanged: () => void; tickets: { id: string; name: string }[] }) {
  const [d, setD] = useState<Data | null>(null);
  const [mode, setMode] = useState<'sheet' | 'gallery' | 'editor'>('sheet');
  const [draft, setDraft] = useState<Design | null>(null);
  const load = () => api<Data>(`/api/events/${e.id}/badges`).then(setD).catch(fail);
  useEffect(() => { load(); }, [e.id]);
  const design = d?.layout;
  const all = useMemo(() => {
    if (!d || !design) return [];
    const r = design.roles, every = !r.length;
    const people: Person[] = every || r.includes('speakers') ? d.people.map(p => ({ id: p.id, name: p.name, organization: p.organization, ticket: KIND[p.kind] ?? '', code: '', speaker: true })) : [];
    const att = d.attendees.filter(a => every || r.includes('attendees') || r.includes(`ticket:${a.ticket_type_id}`));
    return [...people, ...att];
  }, [d, design]);
  if (!d || !design) return <Skeleton className="h-64" />;
  const save = (x: Design) => patch(`/api/events/${e.id}/agenda-settings`, { badge_layout: x }).then(() => { ok('Badge saved'); setMode('sheet'); setDraft(null); load(); onChanged(); }).catch(fail);

  if (mode === 'gallery') return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2"><Button variant="outline" size="sm" onClick={() => setMode('sheet')}>Back</Button><p className="text-sm text-muted-foreground">Choose a template to open it in the editor.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{TEMPLATES.map(([k, l, about]) => (
        <button key={k} type="button" className="flex flex-col items-center gap-2 rounded-lg border p-3 text-start transition-colors hover:bg-muted/50" onClick={() => { setDraft({ ...design, template: k }); setMode('editor'); }}>
          <div className="pointer-events-none h-[250px] origin-top scale-[0.62]" aria-hidden><Face d={{ ...design, template: k }} side="front" p={SAMPLE} event={e} banner={d.has_banner} /></div>
          <span className="w-full"><span className="block font-medium">{l}{design.template === k && <Badge variant="outline" className="ms-2 font-normal">In use</Badge>}</span><span className="block text-sm text-muted-foreground">{about}</span></span>
        </button>
      ))}</div>
    </div>
  );

  if (mode === 'editor' && draft) return <Editor e={e} start={draft} tickets={tickets} hasBanner={d.has_banner} sample={all[0] ?? SAMPLE} onCancel={() => { setMode('sheet'); setDraft(null); }} onSave={save} />;

  const { w } = mm(design.size), cols = design.medium === 'card' ? 1 : Math.max(1, Math.floor(194 / (w + (design.medium === 'sheet' ? 2 : 0))));
  // Backs print after the fronts; each row runs right to left so a long-edge double-sided print lines up with its front.
  const backs = design.back.on ? Array.from({ length: Math.ceil(all.length / cols) }, (_, i) => { const row = all.slice(i * cols, i * cols + cols); return [...row, ...Array(cols - row.length).fill(null)].reverse(); }).flat() : [];
  const { h } = mm(design.size);
  return (
    <div className="flex flex-col gap-3">
      <style>{`@media print { @page { size: ${design.medium === 'card' ? `${w}mm ${h}mm` : 'A4'}; margin: ${design.medium === 'card' ? '0' : '8mm'}; } }`}</style>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {admin && <><Button variant="outline" onClick={() => setMode('gallery')}><LayoutTemplate /> Badge templates</Button><Button variant="outline" onClick={() => { setDraft(design); setMode('editor'); }}><Pencil /> Edit badge</Button></>}
        <Button className="ms-auto" onClick={() => print()} disabled={!all.length}><Printer /> Print {plural(all.length, 'badge')}{design.back.on ? ' with backs' : ''}</Button>
      </div>
      <p className="text-sm text-muted-foreground print:hidden">
        {TEMPLATES.find(t => t[0] === design.template)?.[1]}, {SIZES.find(s => s[0] === design.size)?.[1]}, {MEDIA.find(m => m[0] === design.medium)?.[1].toLowerCase()}.
        {' '}{design.roles.length ? 'For the roles and tickets chosen in the editor.' : 'For confirmed attendees and speakers.'} {design.front.qr ? 'The QR code' : 'The barcode'} is the ticket code; a scanner at Check-in reads it.
        {design.back.on ? ' Print double-sided, flipping on the long edge.' : ''}
      </p>
      {!all.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Users /></EmptyMedia><EmptyTitle>No badges yet</EmptyTitle><EmptyDescription>Badges appear for confirmed attendees and speakers{design.roles.length ? ' in the roles and tickets chosen' : ''}.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="badge-sheet flex flex-col gap-6 print:gap-0">
          <div className={`flex flex-wrap ${design.medium === 'sheet' ? 'gap-[2mm]' : 'gap-0'}`}>{all.map(p => <Face key={p.id} d={design} side="front" p={p} event={e} banner={d.has_banner} />)}</div>
          {design.back.on && <div className={`flex flex-wrap break-before-page ${design.medium === 'sheet' ? 'gap-[2mm]' : 'gap-0'}`} aria-label="Backs of the badges">
            {backs.map((p, i) => p ? <Face key={`b${p.id}`} d={design} side="back" p={p} event={e} banner={d.has_banner} /> : <div key={`gap${i}`} aria-hidden style={{ width: `${w}mm`, height: `${h}mm` }} className="shrink-0" />)}</div>}
        </div>
      )}
    </div>
  );
}

function Editor({ e, start, tickets, hasBanner, sample, onCancel, onSave }: { e: { id: string; title: string }; start: Design; tickets: { id: string; name: string }[]; hasBanner: boolean; sample: Person; onCancel: () => void; onSave: (d: Design) => void }) {
  const [v, setV] = useState<Design>(start);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const front = (k: keyof Design['front'], on: boolean) => setV({ ...v, front: { ...v.front, [k]: on, ...(k === 'qr' && on ? { barcode: false } : k === 'barcode' && on ? { qr: false } : {}) } });
  const back = (x: Partial<Design['back']>) => setV({ ...v, back: { ...v.back, ...x } });
  const role = (r: string, on: boolean) => setV({ ...v, roles: on ? [...v.roles, r] : v.roles.filter(x => x !== r) });
  const sel = (id: string, label: string, value: string, list: [string, string, ...unknown[]][], set: (x: string) => void) => (
    <Field><FieldLabel htmlFor={id}>{label}</FieldLabel><Select value={value} onValueChange={set}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{list.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
  );
  const sw = (id: string, label: string, checked: boolean, set: (c: boolean) => void, about?: string, disabled?: boolean) => (
    <Field orientation="horizontal"><Switch id={id} checked={checked} onCheckedChange={set} disabled={disabled} /><FieldContent><FieldLabel htmlFor={id} className="font-normal">{label}</FieldLabel>{about && <FieldDescription>{about}</FieldDescription>}</FieldContent></Field>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2"><Button variant="outline" size="sm" onClick={onCancel}>Back</Button><p className="font-medium">Badge editor</p>
        <div className="ms-auto flex gap-2"><Button variant="outline" onClick={onCancel}>Cancel</Button><Button onClick={() => onSave(v)}>Save</Button></div></div>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <FieldGroup className="lg:w-80 lg:shrink-0">
          {sel('bd-size', 'Badge size', v.size, SIZES, size => setV({ ...v, size }))}
          {sel('bd-medium', 'Print medium', v.medium, MEDIA, medium => setV({ ...v, medium }))}
          {sel('bd-design', 'Design', v.template, TEMPLATES, template => setV({ ...v, template }))}
          {sel('bd-theme', 'Base colour theme', v.theme, THEMES, theme => setV({ ...v, theme }))}
          <FieldSet><FieldLegend variant="label">Roles and tickets</FieldLegend><FieldDescription>Who gets this badge. None ticked means every confirmed attendee and speaker.</FieldDescription>
            <FieldGroup data-slot="checkbox-group" className="gap-2">
              {([['attendees', 'All attendees'], ['speakers', 'Speakers, moderators and artists'], ...tickets.map(t => [`ticket:${t.id}`, `Ticket: ${t.name}`])] as [string, string][]).map(([k, l]) => (
                <Field key={k} orientation="horizontal"><Checkbox id={`bd-r-${k}`} checked={v.roles.includes(k)} onCheckedChange={c => role(k, !!c)} /><FieldLabel htmlFor={`bd-r-${k}`} className="font-normal">{l}</FieldLabel></Field>))}
            </FieldGroup></FieldSet>
          {side === 'front' ? <>
            <FieldSet><FieldLegend variant="label">Text fields</FieldLegend><FieldGroup className="gap-3">
              {sw('bd-ev', 'Event name', v.front.event, c => front('event', c))}{sw('bd-org', 'Organisation', v.front.org, c => front('org', c))}{sw('bd-tk', 'Ticket type or role', v.front.ticket, c => front('ticket', c))}
            </FieldGroup></FieldSet>
            <FieldSet><FieldLegend variant="label">Images</FieldLegend>{sw('bd-img', 'Event banner', v.front.banner && hasBanner, c => front('banner', c), hasBanner ? 'The banner from Details.' : 'Upload a banner under Details first.', !hasBanner)}</FieldSet>
            <FieldSet><FieldLegend variant="label">QR code</FieldLegend><FieldGroup className="gap-3">
              {sw('bd-qr', 'QR code', v.front.qr, c => front('qr', c), 'Carries the ticket code, so the Check-in scanner identifies the person.')}
              {sw('bd-bc', 'Barcode instead', v.front.barcode, c => front('barcode', c))}
            </FieldGroup></FieldSet>
          </> : <FieldSet><FieldLegend variant="label">Back of the badge</FieldLegend><FieldGroup className="gap-3">
            {sw('bd-back', 'Print a back', v.back.on, on => back({ on }), 'Prints after the fronts, ready for double-sided printing.')}
            {sw('bd-bn', 'Name on the back too', v.back.name, name => back({ name }), 'Badges often turn round on a lanyard.', !v.back.on)}
            <Field><FieldLabel htmlFor="bd-bh">Heading</FieldLabel><Input id="bd-bh" maxLength={80} disabled={!v.back.on} placeholder="Wi-Fi and help" value={v.back.heading} onChange={x => back({ heading: x.target.value })} /></Field>
            <Field><FieldLabel htmlFor="bd-bt">Text</FieldLabel><Textarea id="bd-bt" rows={5} maxLength={600} disabled={!v.back.on} placeholder={'Network: Summit-Guest\nHelp desk: Hall A entrance'} value={v.back.text} onChange={x => back({ text: x.target.value })} />
              <FieldDescription>{v.back.text.length} of 600 characters.</FieldDescription></Field>
            {sw('bd-bq', 'QR code to the event page', v.back.qr_event, qr_event => back({ qr_event }), 'Opens the schedule on a phone.', !v.back.on)}
          </FieldGroup></FieldSet>}
        </FieldGroup>
        <div className="flex flex-1 flex-col items-center gap-3 rounded-lg bg-muted/40 p-4">
          <ToggleGroup type="single" variant="outline" size="sm" value={side} onValueChange={x => x && setSide(x as 'front' | 'back')} aria-label="Side of the badge">
            <ToggleGroupItem value="front">Front</ToggleGroupItem><ToggleGroupItem value="back">Back</ToggleGroupItem></ToggleGroup>
          {side === 'back' && !v.back.on ? <Empty className="border bg-background"><EmptyHeader><EmptyMedia variant="icon"><IdCard /></EmptyMedia><EmptyTitle>No back</EmptyTitle><EmptyDescription>Turn on Print a back to design it.</EmptyDescription></EmptyHeader></Empty>
            : <Face d={v} side={side} p={sample} event={e} banner={hasBanner} />}
          <p className="text-xs text-muted-foreground">Shown at printed size{sample.id === 'sample' ? ', with a sample attendee' : `, with ${sample.name}`}.</p>
        </div>
      </div>
    </div>
  );
}
