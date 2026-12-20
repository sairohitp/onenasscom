import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CircleDot, History, Merge, Plus } from 'lucide-react';
import { api, ApiError, patch } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { ago, dateTime, initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker';
import { Message, MessageAvatar, MessageContent, MessageHeader } from '@/components/ui/message';
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from '@/components/ui/message-scroller';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Textarea } from '@/components/ui/textarea';

/** Load one directory record and save partial changes with an optimistic lock (If-Match: docs/ENGINEERING.md D9). */
export function useRecord<T>(url: string, version: (d: T) => number) {
  const [d, setD] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<T>(url).then(x => { setD(x); setErr(null); }).catch(e => setErr((e as Error).message)), [url]);
  useEffect(() => { load(); }, [load]);
  const save = useCallback(async (body: Record<string, unknown>, done?: string) => {
    if (!d) return false;
    try {
      await patch(url, body, version(d));
      await load();
      if (done) ok(done);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 412) { fail(e); await load(); }
      else fail(e);
      return false;
    }
  }, [d, url, load, version]);
  return { d, err, load, save, setD };
}

/** A labelled property that edits in place and saves when the person leaves it. */
export function Prop({ label, value, onSave, type = 'text', placeholder, long, disabled, children, id }: {
  label: string; value?: string | number | null; onSave?: (v: string) => void; type?: string; placeholder?: string; long?: boolean; disabled?: boolean; children?: ReactNode; id?: string;
}) {
  const fid = id ?? `p-${label.toLowerCase().replace(/\W+/g, '-')}`;
  const [v, setV] = useState(value == null ? '' : String(value));
  useEffect(() => setV(value == null ? '' : String(value)), [value]);
  const commit = () => { if (onSave && v.trim() !== (value == null ? '' : String(value))) onSave(v.trim()); };
  return (
    <Field className={cn('gap-1.5', long && 'sm:col-span-2')}>
      <FieldLabel htmlFor={fid} className="text-xs text-muted-foreground">{label}</FieldLabel>
      {children ?? (long
        ? <Textarea id={fid} value={v} disabled={disabled || !onSave} onChange={e => setV(e.target.value)} onBlur={commit} placeholder={placeholder} rows={4} />
        : <Input id={fid} type={type} value={v} disabled={disabled || !onSave} onChange={e => setV(e.target.value)} onBlur={commit} placeholder={placeholder}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={type === 'number' ? 'tabular-nums' : undefined} />)}
    </Field>
  );
}

export type HistoryRow = { id: number; user_name: string | null; at: number; field: string; before: string | null; after: string | null };

/** Activity thread: system events as markers, notes and changes as messages, newest kept in view (Message Scroller). */
export function Activity({ rows, label = (k: string) => k, show = (_k: string, v: string | null) => v ?? 'empty' }: {
  rows: HistoryRow[]; label?: (k: string) => string; show?: (k: string, raw: string | null) => string;
}) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  const ordered = [...rows].reverse();
  const val = (k: string, raw: string | null) => { let x: any = raw; try { x = raw == null ? null : JSON.parse(raw); } catch { /* plain */ } return x == null || x === '' ? 'empty' : show(k, typeof x === 'string' ? x : JSON.stringify(x)); };
  return (
    <MessageScrollerProvider defaultScrollPosition="end">
      <MessageScroller className="h-[28rem] rounded-lg border">
        <MessageScrollerViewport>
          <MessageScrollerContent className="gap-3 p-4">
            {ordered.map(h => {
              const who = h.user_name || 'Someone';
              if (['created', 'imported', 'applied', 'merged'].includes(h.field)) return (
                <MessageScrollerItem key={h.id}>
                  <Marker>
                    <MarkerIcon>{h.field === 'merged' ? <Merge /> : h.field === 'imported' ? <History /> : h.field === 'applied' ? <Plus /> : <CircleDot />}</MarkerIcon>
                    <MarkerContent>{who} {h.field === 'created' ? 'added this record' : h.field === 'imported' ? 'imported this record' : h.field === 'applied' ? 'submitted this application' : `merged ${val(h.field, h.after)} into this record`} · {ago(h.at)}</MarkerContent>
                  </Marker>
                </MessageScrollerItem>
              );
              if (h.field === 'note') return (
                <MessageScrollerItem key={h.id}>
                  <Message>
                    <MessageAvatar><Avatar className="size-7"><AvatarFallback className="text-[11px]">{initials(who)}</AvatarFallback></Avatar></MessageAvatar>
                    <MessageContent>
                      <MessageHeader>{who} · {dateTime(h.at)}</MessageHeader>
                      <Bubble><BubbleContent className="bg-muted">{val('note', h.after)}</BubbleContent></Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              );
              return (
                <MessageScrollerItem key={h.id}>
                  <Marker>
                    <MarkerIcon><History /></MarkerIcon>
                    <MarkerContent><span className="font-medium text-foreground">{who}</span> changed {label(h.field)} from “{val(h.field, h.before).slice(0, 80)}” to “{val(h.field, h.after).slice(0, 80)}” · {ago(h.at)}</MarkerContent>
                  </Marker>
                </MessageScrollerItem>
              );
            })}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

