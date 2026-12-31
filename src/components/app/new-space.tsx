import { useState } from 'react';
import { post } from '@/lib/api';
import { fail, ok, ROLE_TAB } from '@/lib/app';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { ProgramField } from '@/components/app/picker';
import { DialogActions, ResponsiveDialog } from '@/components/app/responsive-dialog';

const KINDS: Record<string, string> = { ...ROLE_TAB, tracker: 'Blank tracker' };
const TEXT = {
  cohort: { title: 'New startup pipeline', done: 'Startup pipeline created', example: 'NIPP cohort 2027' },
  tracker: { title: 'New tracker', done: 'Tracker created', example: 'Startup engagements' },
};

/** A new tracker or startup pipeline. Away from a program's own page, the program is chosen here. */
export function NewSpace({ programId, role, onClose, onCreated }: { programId?: string; role: 'tracker' | 'cohort'; onClose: () => void; onCreated: (id: string) => void }) {
  const [program, setProgram] = useState<string | null>(programId ?? null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState(role === 'tracker' ? 'engagements' : role);
  const [busy, setBusy] = useState(false);
  const t = TEXT[role];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post<{ id: string }>(`/api/programs/${program}/spaces`, { name: name.trim(), role: kind }); ok(t.done); onCreated(r.id); }
    catch (err) { fail(err); setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => { if (!o) onClose(); }} title={t.title} className="sm:max-w-md">
      <form onSubmit={submit}>
        <FieldGroup>
          {!programId && <Field><FieldLabel htmlFor="ns-program">Program</FieldLabel><ProgramField id="ns-program" required value={program} onChange={setProgram} /></Field>}
          <Field><FieldLabel htmlFor="ns-name">Name</FieldLabel><Input id="ns-name" autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={t.example} /></Field>
          {role === 'tracker' && <Field><FieldLabel htmlFor="ns-kind">Kind</FieldLabel>
            <Select value={kind} onValueChange={setKind}><SelectTrigger id="ns-kind" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(KINDS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>}
          <DialogActions>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim() || !program}>{busy && <Spinner over />} {t.title.replace('New', 'Create')}</Button>
          </DialogActions>
        </FieldGroup>
      </form>
    </ResponsiveDialog>
  );
}
