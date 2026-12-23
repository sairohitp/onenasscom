import { useState } from 'react';
import { post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const SHORTCUTS: [string[], string][] = [
  [[mac ? '⌘' : 'Ctrl', 'K'], 'Search everything and jump to any page'],
  [['/'], 'Search the table on this page'],
  [[mac ? '⌘' : 'Ctrl', 'B'], 'Show or hide the sidebar'],
  [['Enter'], 'Open the focused row'],
  [['Esc'], 'Close a panel or dialog'],
  [['?'], 'Show these shortcuts'],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Keyboard shortcuts">
      <ul className="divide-y rounded-lg border">
        {SHORTCUTS.map(([keys, what]) => (
          <li key={what} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">{what}<KbdGroup>{keys.map(k => <Kbd key={k}>{k}</Kbd>)}</KbdGroup></li>
        ))}
      </ul>
    </ResponsiveDialog>
  );
}

/** How likely are you to recommend onenasscom, 0 to 10, with an optional comment; once a week at most. */
export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const [score, setScore] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await post('/api/feedback', { score: Number(score), comment, page: location.pathname }); ok('Thanks for the feedback'); onClose(); } catch (e) { fail(e); }
    setBusy(false);
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title="Rate onenasscom" description="It goes to the onenasscom administrators and helps decide what to improve next.">
      <div className="flex flex-col gap-4">
        <Field>
          <FieldLabel id="nps-l">How likely are you to recommend onenasscom to a colleague?</FieldLabel>
          <ToggleGroup type="single" variant="outline" size="sm" value={score} onValueChange={setScore} aria-labelledby="nps-l" className="flex-wrap">
            {Array.from({ length: 11 }, (_, i) => <ToggleGroupItem key={i} value={String(i)} className="w-9 tabular-nums">{i}</ToggleGroupItem>)}
          </ToggleGroup>
          <FieldDescription className="flex justify-between"><span>0 not at all likely</span><span>10 extremely likely</span></FieldDescription>
        </Field>
        <Field><FieldLabel htmlFor="nps-c">What would make it better? (optional)</FieldLabel><Textarea id="nps-c" rows={4} maxLength={2000} value={comment} onChange={e => setComment(e.target.value)} /></Field>
        <div className="flex gap-2"><Button onClick={send} disabled={busy || score === ''}>{busy && <Spinner />} Send</Button><Button variant="ghost" onClick={onClose}>Not now</Button></div>
      </div>
    </ResponsiveDialog>
  );
}
