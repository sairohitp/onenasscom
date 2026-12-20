import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Braces, Eye, Monitor, Moon, Pencil, Plus, Redo2, Smartphone, Trash2, Undo2 } from 'lucide-react';
import { escapeHtml, safeUrl } from '@/lib/sanitize';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Toggle } from '@/components/ui/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export type Block = { id: string; type: 'heading' | 'text' | 'button' | 'image' | 'divider' | 'spacer'; text?: string; url?: string; align?: 'left' | 'center' | 'right' };
export type Design = { blocks: Block[]; style: { backdrop: string; canvas: string; border: string; radius: number; width: number; text: string; accent: string } };

const BLOCKS: [Block['type'], string][] = [['heading', 'Heading'], ['text', 'Text'], ['button', 'Button'], ['image', 'Image'], ['divider', 'Divider'], ['spacer', 'Space']];
export const blankDesign = (): Design => ({
  blocks: [{ id: crypto.randomUUID(), type: 'text', text: 'Dear {{name}},\n\n' }],
  style: { backdrop: '#f4f4f5', canvas: '#ffffff', border: '#e4e4e7', radius: 8, width: 600, text: '#18181b', accent: '#c93733' },
});
export const isDesign = (d: unknown): d is Design => !!d && Array.isArray((d as Design).blocks) && !!(d as Design).style;

/** Escapes text, keeps {{fields}}, turns [label](https://...) into links and line breaks into <br>. */
function inline(text: string, accent: string) {
  return escapeHtml(text).replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => `<a href="${url}" style="color:${accent}">${label}</a>`).replace(/\n/g, '<br>');
}

/** Email-safe HTML (tables and inline styles) for every client; the server only fills {{fields}} and adds the unsubscribe link. */
export function renderEmail(d: Design) {
  const s = d.style, font = 'font-family:Arial,Helvetica,sans-serif;';
  const rows = d.blocks.map(b => {
    const align = `text-align:${b.align || 'left'};`;
    switch (b.type) {
      case 'heading': return `<tr><td style="${font}${align}padding:8px 32px;font-size:22px;line-height:1.3;font-weight:bold;color:${s.text}">${inline(b.text || '', s.accent)}</td></tr>`;
      case 'text': return `<tr><td style="${font}${align}padding:8px 32px;font-size:15px;line-height:1.6;color:${s.text}">${inline(b.text || '', s.accent)}</td></tr>`;
      case 'button': {
        const url = safeUrl(b.url) || '#';
        return `<tr><td style="${align}padding:12px 32px"><a href="${escapeHtml(url)}" style="${font}display:inline-block;background:${s.accent};color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 22px;border-radius:${Math.min(s.radius, 8)}px">${escapeHtml(b.text || 'Open')}</a></td></tr>`;
      }
      case 'image': {
        const url = safeUrl(b.url);
        return url ? `<tr><td style="${align}padding:8px 32px"><img src="${escapeHtml(url)}" alt="${escapeHtml(b.text || '')}" style="max-width:100%;height:auto;border:0;display:inline-block"></td></tr>` : '';
      }
      case 'divider': return `<tr><td style="padding:12px 32px"><hr style="border:0;border-top:1px solid ${s.border};margin:0"></td></tr>`;
      case 'spacer': return '<tr><td style="height:24px;line-height:24px">&nbsp;</td></tr>';
    }
  }).join('');
  return `<div style="background:${s.backdrop};padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${s.width}px;margin:0 auto;background:${s.canvas};border:1px solid ${s.border};border-radius:${s.radius}px;border-collapse:separate"><tr><td style="height:16px"></td></tr>${rows}<tr><td style="height:16px"></td></tr></table></div>`;
}

/** Drag-free block designer (FR-ANN-04): undo, redo, edit, preview, dark preview, device layout, and global styles. */
export function EmailDesigner({ value, onChange, fields = [] }: { value: Design; onChange: (d: Design) => void; fields?: string[] }) {
  const past = useRef<Design[]>([]), future = useRef<Design[]>([]);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [dark, setDark] = useState(false);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [sel, setSel] = useState<string | null>(value.blocks[0]?.id ?? null);
  const [, bump] = useState(0);
  const typing = useRef<number>(0);

  const set = (d: Design, coalesce = false) => {
    // Keystrokes within a second are one undo step.
    if (!coalesce || Date.now() - typing.current > 1000) { past.current.push(value); if (past.current.length > 100) past.current.shift(); future.current = []; }
    if (coalesce) typing.current = Date.now();
    onChange(d); bump(n => n + 1);
  };
  const undo = () => { const d = past.current.pop(); if (d) { future.current.push(value); onChange(d); bump(n => n + 1); } };
  const redo = () => { const d = future.current.pop(); if (d) { past.current.push(value); onChange(d); bump(n => n + 1); } };
  const patchBlock = (id: string, p: Partial<Block>, coalesce = true) => set({ ...value, blocks: value.blocks.map(b => b.id === id ? { ...b, ...p } : b) }, coalesce);
  const add = (type: Block['type']) => {
    const b: Block = { id: crypto.randomUUID(), type, text: type === 'heading' ? 'Heading' : type === 'button' ? 'Open' : type === 'text' ? '' : undefined, url: type === 'button' ? 'https://' : undefined };
    const i = value.blocks.findIndex(x => x.id === sel);
    const blocks = [...value.blocks]; blocks.splice(i < 0 ? blocks.length : i + 1, 0, b);
    set({ ...value, blocks }); setSel(b.id); setMode('edit');
  };
  const move = (id: string, by: number) => {
    const blocks = [...value.blocks], i = blocks.findIndex(b => b.id === id), j = i + by;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; set({ ...value, blocks });
  };
  const remove = (id: string) => set({ ...value, blocks: value.blocks.filter(b => b.id !== id) });
  const insertField = (k: string) => {
    const b = value.blocks.find(x => x.id === sel && (x.type === 'text' || x.type === 'heading'));
    if (b) patchBlock(b.id, { text: `${b.text || ''}{{${k}}}` }, false);
  };
  const html = useMemo(() => renderEmail(value), [value]);
  const current = value.blocks.find(b => b.id === sel);
  const style = (k: keyof Design['style'], v: string | number) => set({ ...value, style: { ...value.style, [k]: v } }, true);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || (e.target as HTMLElement).closest('input,textarea')) return;
      e.preventDefault(); e.shiftKey ? redo() : undo();
    };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  });

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 p-2">
        <ButtonGroup>
          <Tooltip><TooltipTrigger asChild><Button variant="outline" size="icon-sm" aria-label="Undo" onClick={undo} disabled={!past.current.length}><Undo2 /></Button></TooltipTrigger><TooltipContent>Undo</TooltipContent></Tooltip>
          <Tooltip><TooltipTrigger asChild><Button variant="outline" size="icon-sm" aria-label="Redo" onClick={redo} disabled={!future.current.length}><Redo2 /></Button></TooltipTrigger><TooltipContent>Redo</TooltipContent></Tooltip>
        </ButtonGroup>
        <ToggleGroup type="single" variant="outline" size="sm" value={mode} onValueChange={v => v && setMode(v as typeof mode)}>
          <ToggleGroupItem value="edit" aria-label="Edit"><Pencil /> Edit</ToggleGroupItem>
          <ToggleGroupItem value="preview" aria-label="Preview"><Eye /> Preview</ToggleGroupItem>
        </ToggleGroup>
        <Toggle variant="outline" size="sm" pressed={dark} onPressedChange={setDark} aria-label="Dark preview"><Moon /> Dark</Toggle>
        <ToggleGroup type="single" variant="outline" size="sm" value={device} onValueChange={v => v && setDevice(v as typeof device)}>
          <ToggleGroupItem value="desktop" aria-label="Desktop layout"><Monitor /></ToggleGroupItem>
          <ToggleGroupItem value="mobile" aria-label="Phone layout"><Smartphone /></ToggleGroupItem>
        </ToggleGroup>
        <div className="ms-auto flex gap-2">
          {fields.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={!current || !['text', 'heading'].includes(current.type)}><Braces /> Insert field</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
                <DropdownMenuLabel>Fills in for each person</DropdownMenuLabel><DropdownMenuSeparator />
                {fields.map(f => <DropdownMenuItem key={f} onSelect={() => insertField(f)}>{`{{${f}}}`}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm"><Plus /> Add block</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">{BLOCKS.map(([t, l]) => <DropdownMenuItem key={t} onSelect={() => add(t)}>{l}</DropdownMenuItem>)}</DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="grid md:grid-cols-[1fr_240px]">
        <div className="min-h-80 p-3" style={{ background: dark && mode === 'preview' ? '#111' : undefined }}>
          {mode === 'preview' ? (
            <iframe title="Email preview" sandbox="" srcDoc={`<!doctype html><meta charset="utf-8"><body style="margin:0">${html}</body>`}
              className={cn('mx-auto block h-[520px] rounded border bg-white', device === 'mobile' ? 'w-[375px]' : 'w-full', dark && 'invert hue-rotate-180')} />
          ) : (
            <div className="mx-auto flex flex-col gap-2" style={{ maxWidth: device === 'mobile' ? 375 : value.style.width }}>
              {!value.blocks.length && <p className="py-12 text-center text-sm text-muted-foreground">Add a block to start the message.</p>}
              {value.blocks.map(b => (
                <div key={b.id} onClick={() => setSel(b.id)} className={cn('group rounded-md border p-2', sel === b.id ? 'border-ring ring-2 ring-ring/30' : 'border-dashed')}>
                  <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <span className="me-auto">{BLOCKS.find(x => x[0] === b.type)?.[1]}</span>
                    <Button variant="ghost" size="icon-sm" aria-label="Move up" onClick={() => move(b.id, -1)}><ArrowUp /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Move down" onClick={() => move(b.id, 1)}><ArrowDown /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Remove block" onClick={() => remove(b.id)}><Trash2 /></Button>
                  </div>
                  {(b.type === 'text' || b.type === 'heading') && (
                    <Textarea aria-label={b.type === 'text' ? 'Text' : 'Heading'} rows={b.type === 'text' ? 4 : 1} value={b.text || ''} onFocus={() => setSel(b.id)}
                      className={b.type === 'heading' ? 'text-lg font-semibold' : ''} onChange={e => patchBlock(b.id, { text: e.target.value })}
                      placeholder={b.type === 'text' ? 'Write here. [Link text](https://...) makes a link.' : 'Heading'} />
                  )}
                  {(b.type === 'button' || b.type === 'image') && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input aria-label={b.type === 'button' ? 'Button text' : 'Image description'} placeholder={b.type === 'button' ? 'Button text' : 'Describe the image'} value={b.text || ''} onChange={e => patchBlock(b.id, { text: e.target.value })} />
                      <Input aria-label="Link" type="url" placeholder="https://" value={b.url || ''} onChange={e => patchBlock(b.id, { url: e.target.value })} />
                    </div>
                  )}
                  {(b.type === 'divider' || b.type === 'spacer') && <div className={b.type === 'divider' ? 'my-2 border-t' : 'h-4'} />}
                </div>
              ))}
            </div>
          )}
        </div>
        <aside className="flex flex-col gap-4 border-t p-3 md:border-s md:border-t-0">
          {current && ['heading', 'text', 'button', 'image'].includes(current.type) && (
            <Field><FieldLabel>Align</FieldLabel>
              <ToggleGroup type="single" variant="outline" size="sm" value={current.align || 'left'} onValueChange={v => v && patchBlock(current.id, { align: v as Block['align'] }, false)}>
                <ToggleGroupItem value="left">Left</ToggleGroupItem><ToggleGroupItem value="center">Centre</ToggleGroupItem><ToggleGroupItem value="right">Right</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          )}
          <p className="text-sm font-medium">Global styles</p>
          <FieldGroup className="gap-3">
            {([['backdrop', 'Backdrop colour'], ['canvas', 'Canvas colour'], ['border', 'Canvas border colour'], ['text', 'Text colour'], ['accent', 'Button and link colour']] as const).map(([k, l]) => (
              <div key={k} className="flex items-center justify-between gap-2">
                <Label htmlFor={`st-${k}`} className="font-normal">{l}</Label>
                <input id={`st-${k}`} type="color" value={value.style[k]} onChange={e => style(k, e.target.value)} className="size-8 cursor-pointer rounded border bg-transparent p-0.5" />
              </div>
            ))}
            <Field><FieldLabel>Canvas border radius <span className="ms-auto tabular-nums text-muted-foreground">{value.style.radius}px</span></FieldLabel>
              <Slider min={0} max={24} step={1} value={[value.style.radius]} onValueChange={([v]) => style('radius', v)} /></Field>
            <Field><FieldLabel>Desktop canvas width <span className="ms-auto tabular-nums text-muted-foreground">{value.style.width}px</span></FieldLabel>
              <Slider min={480} max={760} step={10} value={[value.style.width]} onValueChange={([v]) => style('width', v)} /></Field>
          </FieldGroup>
        </aside>
      </div>
    </div>
  );
}
