import { useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { del, patch, post, put } from '@/lib/api';
import { fail, isAdmin, ok, useApp, type Field as F, type Space, type Stage } from '@/lib/app';
import { navigate } from '@/lib/router';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useConfirm } from '@/components/app/states';
import type { Meta } from '@/components/app/space-view';

const TYPE_LABEL: Record<string, string> = {
  text: 'Short text', longtext: 'Long text', number: 'Number', date: 'Date', select: 'One choice', multiselect: 'Several choices', email: 'Email',
  phone: 'Phone', url: 'Web link', user: 'Team member', link: 'Directory link', checkbox: 'Yes or no',
};
const LINK_TARGET: Record<string, string> = { 'organizations:': 'Any organisation', 'organizations:startup': 'Startup', 'organizations:corporate': 'Corporate', 'people:': 'Person', 'people:staff': 'Nasscom team member' };
const move = <T,>(a: T[], i: number, d: number) => { const b = [...a], j = i + d; if (j < 0 || j >= b.length) return b; [b[i], b[j]] = [b[j], b[i]]; return b; };
const targetKey = (o: any) => `${o?.target ?? 'organizations'}:${o?.target === 'people' ? (o?.staff ? 'staff' : '') : (o?.kind ?? '')}`;

/** Space settings (managers only): general details, stages (the board's columns) and fields (the table's columns). */
export function SpaceSettings({ space, meta, onClose }: { space: Space; meta: Meta; onClose: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-w-0 items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label={`Back to ${space.name}`} onClick={onClose}><ArrowLeft /></Button>
        <h1 className="min-w-0 truncate text-lg font-semibold">{space.name}<span className="font-normal text-muted-foreground"> · Advanced settings</span></h1>
      </div>
      <Tabs defaultValue="fields" className="w-full">
        <TabsList><TabsTrigger value="fields">Fields</TabsTrigger>{!space.settings.hideStages && <TabsTrigger value="stages">Stages</TabsTrigger>}<TabsTrigger value="general">General</TabsTrigger></TabsList>
        <TabsContent value="fields" className="pt-4"><Fields space={space} initial={meta.fields} onSaved={onClose} /></TabsContent>
        <TabsContent value="stages" className="pt-4"><Stages space={space} initial={meta.stages} onSaved={onClose} /></TabsContent>
        <TabsContent value="general" className="pt-4"><General space={space} /></TabsContent>
      </Tabs>
    </div>
  );
}

function General({ space }: { space: Space }) {
  const { reload, me } = useApp();
  const [s, setS] = useState({ name: space.name, description: space.description, settings: { ...space.settings } });
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const setting = (k: string, v: unknown) => setS({ ...s, settings: { ...s.settings, [k]: v } });
  const criteria: { key: string; label: string; max: number }[] = s.settings.criteria || [];
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await patch(`/api/spaces/${space.id}`, s); await reload(); ok('Settings saved'); } catch (err) { fail(err); } finally { setBusy(false); }
  };
  const duplicate = async () => {
    const name = space.name.replace(/20\d\d/, y => String(+y + 1));
    try { const r = await post<{ id: string }>(`/api/spaces/${space.id}/duplicate`, { name: name === space.name ? `${name} (copy)` : name }); await reload(); ok('Copy created. It starts closed and unpublished.'); navigate(`/s/${r.id}?panel=settings`); } catch (err) { fail(err); }
  };
  const archive = async () => {
    if (!await confirm({ title: `Archive ${space.name}?`, description: 'It disappears for everyone. The records are kept and can be restored from the database.', action: 'Archive space', destructive: true })) return;
    try { await del(`/api/spaces/${space.id}`); await reload(); navigate('/'); } catch (err) { fail(err); }
  };
  return (
    <form onSubmit={save} className="max-w-2xl">
      <FieldGroup>
        <Field><FieldLabel htmlFor="g-name">Name</FieldLabel><Input id="g-name" value={s.name} maxLength={80} required onChange={e => setS({ ...s, name: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="g-desc">Description <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id="g-desc" rows={2} value={s.description} maxLength={500} onChange={e => setS({ ...s, description: e.target.value })} /></Field>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="g-title">What one record is called</FieldLabel>
            <Input id="g-title" value={s.settings.titleLabel || ''} maxLength={40} placeholder="For example: Use case, Connect" onChange={e => setting('titleLabel', e.target.value)} />
          </Field>
          {!s.settings.listOnly && <Field>
            <FieldLabel htmlFor="g-view">Opens as</FieldLabel>
            <Select value={s.settings.defaultView || 'list'} onValueChange={v => setting('defaultView', v)}>
              <SelectTrigger id="g-view" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="list">Table</SelectItem><SelectItem value="kanban">Board</SelectItem></SelectContent>
            </Select>
          </Field>}
        </div>

        <Accordion type="multiple" className="rounded-lg border px-4">
          {space.kind === 'directory' && me.role === 'owner' && (
            <AccordionItem value="public">
              <AccordionTrigger>Public page</AccordionTrigger>
              <AccordionContent className="space-y-2">
                <Field orientation="horizontal"><Switch id="g-pub" checked={!!s.settings.publish} onCheckedChange={v => setting('publish', v)} /><FieldLabel htmlFor="g-pub" className="font-normal">Publish on the public site</FieldLabel></Field>
                <FieldDescription>Anyone with the link can read it at {location.origin}/r/{space.key}. Only fields marked public, and records in a stage with a public label, are shown.</FieldDescription>
              </AccordionContent>
            </AccordionItem>
          )}
          {space.kind === 'crm' && (
            <AccordionItem value="mail">
              <AccordionTrigger>Email</AccordionTrigger>
              <AccordionContent><Field><FieldLabel htmlFor="g-email">Field that holds the email address</FieldLabel><Input id="g-email" value={s.settings.emailField || 'email'} onChange={e => setting('emailField', e.target.value)} /></Field></AccordionContent>
            </AccordionItem>
          )}
          {space.kind === 'program' && <>
            <AccordionItem value="apply">
              <AccordionTrigger>Applications</AccordionTrigger>
              <AccordionContent className="space-y-3">
                <Field orientation="horizontal"><Switch id="g-open" checked={!!s.settings.open} onCheckedChange={v => setting('open', v)} /><FieldLabel htmlFor="g-open" className="font-normal">Accepting applications</FieldLabel></Field>
                <Field><FieldLabel htmlFor="g-intro">Introduction above the form <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id="g-intro" rows={3} maxLength={2000} value={s.settings.intro || ''} onChange={e => setting('intro', e.target.value)} /></Field>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="criteria">
              <AccordionTrigger>Evaluation criteria</AccordionTrigger>
              <AccordionContent className="space-y-2">
                {criteria.map((c, i) => (
                  <div key={c.key} className="flex items-center gap-2">
                    <Input aria-label="Criterion" value={c.label} onChange={e => setting('criteria', criteria.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
                    <span className="shrink-0 text-sm text-muted-foreground">out of</span>
                    <Input aria-label="Maximum score" type="number" min={1} max={100} className="w-20" value={c.max} onChange={e => setting('criteria', criteria.map((x, j) => j === i ? { ...x, max: Number(e.target.value) || 10 } : x))} />
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${c.label}`} onClick={() => setting('criteria', criteria.filter((_, j) => j !== i))}><Trash2 /></Button>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={() => setting('criteria', [...criteria, { key: `c${Date.now().toString(36)}`, label: 'New criterion', max: 10 }])}><Plus /> Add criterion</Button>
              </AccordionContent>
            </AccordionItem>
          </>}
          <AccordionItem value="copy">
            <AccordionTrigger>Copy or archive</AccordionTrigger>
            <AccordionContent className="flex flex-wrap gap-2">
              {isAdmin(me) && <Button type="button" variant="outline" size="sm" onClick={duplicate}><Copy /> Duplicate with stages and fields</Button>}
              {me.role === 'owner' && <Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={archive}><Trash2 /> Archive space</Button>}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <div><Button type="submit" disabled={busy}>Save settings</Button></div>
      </FieldGroup>
      {dialog}
    </form>
  );
}

function Stages({ space, initial, onSaved }: { space: Space; initial: Stage[]; onSaved: () => void }) {
  const { reload } = useApp();
  const [rows, setRows] = useState(initial.map(s => ({ ...s })));
  const set = (i: number, k: keyof Stage, v: string) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const shows = space.kind === 'program' || space.settings.publish;
  const save = async () => { try { await put(`/api/spaces/${space.id}/stages`, { stages: rows }); await reload(); ok('Stages saved'); onSaved(); } catch (e) { fail(e); } };
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">Stages are the board's columns, in order. Open and Active count as in progress; Done and Closed as finished. Records in a removed stage move to the first one.</p>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead className="w-20">Order</TableHead><TableHead>Name</TableHead><TableHead className="w-36">Type</TableHead>{shows && <TableHead>{space.kind === 'program' ? 'Applicant sees' : 'Public sees'}</TableHead>}<TableHead className="w-12"><span className="sr-only">Remove</span></TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((r, i) => (
            <TableRow key={r.id || `n${i}`}>
              <TableCell><div className="flex"><Button variant="ghost" size="icon-xs" aria-label="Move up" onClick={() => setRows(move(rows, i, -1))}><ArrowUp /></Button><Button variant="ghost" size="icon-xs" aria-label="Move down" onClick={() => setRows(move(rows, i, 1))}><ArrowDown /></Button></div></TableCell>
              <TableCell><Input aria-label="Stage name" value={r.name} maxLength={60} onChange={e => set(i, 'name', e.target.value)} /></TableCell>
              <TableCell>
                <Select value={r.kind} onValueChange={v => set(i, 'kind', v)}>
                  <SelectTrigger aria-label="Stage type" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="open">Open</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="done">Done</SelectItem><SelectItem value="closed">Closed</SelectItem></SelectContent>
                </Select>
              </TableCell>
              {shows && <TableCell><Input aria-label="Label shown outside" placeholder="Hidden" value={r.public_label} maxLength={60} onChange={e => set(i, 'public_label', e.target.value)} /></TableCell>}
              <TableCell><Button variant="ghost" size="icon-sm" aria-label={`Remove ${r.name}`} disabled={rows.length < 2} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 /></Button></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setRows([...rows, { id: '', name: 'New stage', color: 'gray', kind: 'active', public_label: '', position: rows.length }])}><Plus /> Add stage</Button>
        <Button className="ms-auto" onClick={save}>Save stages</Button>
      </div>
    </div>
  );
}

function Fields({ space, initial, onSaved }: { space: Space; initial: F[]; onSaved: () => void }) {
  const { boot } = useApp();
  const [rows, setRows] = useState(initial.map(f => ({ ...f })));
  const [confirm, dialog] = useConfirm();
  const set = (i: number, k: keyof F, v: unknown) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const shows = space.kind === 'program' || space.settings.publish;
  const save = async () => { try { await put(`/api/spaces/${space.id}/fields`, { fields: rows }); ok('Fields saved'); onSaved(); } catch (e) { fail(e); } };
  const remove = async (i: number) => {
    if (rows[i].id && !await confirm({ title: `Remove "${rows[i].label}"?`, description: 'Its values stay in each record\'s history but disappear from the records once you save.', action: 'Remove field', destructive: true })) return;
    setRows(rows.filter((_, j) => j !== i));
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">Every record has a title{space.settings.hideStages ? '' : ' and a stage'}. Add the other details your team keeps here. "In table" shows a field as a column. A field's type cannot change once saved.</p>
      <div className="overflow-x-auto rounded-lg border">
        <Table className="min-w-[56rem]">
          <TableHeader><TableRow>
            <TableHead className="w-20">Order</TableHead><TableHead className="w-56">Label</TableHead><TableHead className="w-44">Type</TableHead><TableHead>Choices or link</TableHead>
            <TableHead className="w-20 text-center">In table</TableHead><TableHead className="w-20 text-center">Required</TableHead>{shows && <TableHead className="w-20 text-center">{space.kind === 'program' ? 'On form' : 'Public'}</TableHead>}
            <TableHead className="w-12"><span className="sr-only">Remove</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map((r, i) => (
            <TableRow key={r.id || `n${i}`} className="align-top">
              <TableCell><div className="flex"><Button variant="ghost" size="icon-xs" aria-label="Move up" onClick={() => setRows(move(rows, i, -1))}><ArrowUp /></Button><Button variant="ghost" size="icon-xs" aria-label="Move down" onClick={() => setRows(move(rows, i, 1))}><ArrowDown /></Button></div></TableCell>
              <TableCell><Input aria-label="Field label" value={r.label} maxLength={60} onChange={e => set(i, 'label', e.target.value)} /></TableCell>
              <TableCell>{r.id ? <span className="text-sm text-muted-foreground">{TYPE_LABEL[r.type] ?? r.type}</span> : (
                <Select value={r.type} onValueChange={v => setRows(rows.map((x, j) => j === i ? { ...x, type: v, options: v === 'link' ? { target: 'organizations', multiple: false } : {} } : x))}>
                  <SelectTrigger aria-label="Field type" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{boot.fieldTypes.map(t => <SelectItem key={t} value={t}>{TYPE_LABEL[t] ?? t}</SelectItem>)}</SelectContent>
                </Select>
              )}</TableCell>
              <TableCell className="whitespace-normal">
                {(r.type === 'select' || r.type === 'multiselect') && <Textarea aria-label="Choices, one per line" rows={2} placeholder="One choice per line" value={(r.options?.choices || []).join('\n')} onChange={e => set(i, 'options', { choices: e.target.value.split('\n') })} />}
                {r.type === 'link' && (
                  <div className="flex flex-wrap items-center gap-3">
                    {r.id ? <span className="text-sm">{LINK_TARGET[targetKey(r.options)] ?? 'Record'}</span> : (
                      <Select value={targetKey(r.options)} onValueChange={v => { const [target, sub] = v.split(':'); set(i, 'options', { target, multiple: !!r.options?.multiple, ...(target === 'people' ? { staff: sub === 'staff' } : sub ? { kind: sub } : {}) }); }}>
                        <SelectTrigger aria-label="Links to" className="w-48"><SelectValue /></SelectTrigger>
                        <SelectContent>{Object.entries(LINK_TARGET).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                      </Select>
                    )}
                    <Field orientation="horizontal" className="w-auto"><Checkbox id={`m-${i}`} checked={!!r.options?.multiple} onCheckedChange={v => set(i, 'options', { ...r.options, multiple: !!v })} /><FieldLabel htmlFor={`m-${i}`} className="font-normal">Several</FieldLabel></Field>
                  </div>
                )}
              </TableCell>
              <TableCell className="text-center"><Checkbox aria-label="Show in table" checked={!!r.on_card} onCheckedChange={v => set(i, 'on_card', v ? 1 : 0)} /></TableCell>
              <TableCell className="text-center"><Checkbox aria-label="Required" checked={!!r.required} onCheckedChange={v => set(i, 'required', v ? 1 : 0)} /></TableCell>
              {shows && <TableCell className="text-center"><Checkbox aria-label="Public" checked={!!r.public} onCheckedChange={v => set(i, 'public', v ? 1 : 0)} /></TableCell>}
              <TableCell><Button variant="ghost" size="icon-sm" aria-label={`Remove ${r.label}`} onClick={() => remove(i)}><Trash2 /></Button></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setRows([...rows, { id: '', key: '', label: 'New field', type: 'text', options: {}, on_card: 0, required: 0, public: 0, position: rows.length }])}><Plus /> Add field</Button>
        <Button className="ms-auto" onClick={save}>Save fields</Button>
      </div>
      {dialog}
    </div>
  );
}

