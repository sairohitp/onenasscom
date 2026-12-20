import { useState } from 'react';
import { Check, CirclePlus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Toggle } from '@/components/ui/toggle';

export type Option = { value: string; label: string; count?: number };

/** A filter chip (Popover + Command), as in the shadcn data-table layout. Single choice: the API filters by one value. */
export function FacetFilter({ title, options, value, onChange }: { title: string; options: Option[]; value: string | null; onChange: (v: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const picked = options.find(o => o.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="border-dashed">
          <CirclePlus /> {title}
          {picked && <><Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" /><Badge variant="secondary" className="rounded-sm px-1 font-normal">{picked.label}</Badge></>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={title} />
          <CommandList>
            <CommandEmpty>No match.</CommandEmpty>
            <CommandGroup>
              {options.map(o => (
                <CommandItem key={o.value} value={o.label} onSelect={() => { onChange(o.value === value ? null : o.value); setOpen(false); }}>
                  <span className={cn('flex size-4 items-center justify-center rounded-sm border', o.value === value ? 'border-primary bg-primary text-primary-foreground' : 'opacity-50')}>
                    {o.value === value && <Check className="size-3 text-current" />}
                  </span>
                  <span className="truncate">{o.label}</span>
                  {o.count != null && <span className="ms-auto text-xs tabular-nums text-muted-foreground">{o.count.toLocaleString('en-IN')}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
            {value && <><CommandSeparator /><CommandGroup><CommandItem onSelect={() => { onChange(null); setOpen(false); }} className="justify-center">Clear filter</CommandItem></CommandGroup></>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** On/off filter such as "Only mine" or "Archived". */
export function ToggleFilter({ label, pressed, onChange, icon }: { label: string; pressed: boolean; onChange: (v: boolean) => void; icon?: React.ReactNode }) {
  return <Toggle variant="outline" size="sm" pressed={pressed} onPressedChange={onChange} aria-label={label}>{icon}{label}</Toggle>;
}

export function ResetFilters({ show, onClick }: { show: boolean; onClick: () => void }) {
  return show ? <Button variant="ghost" size="sm" onClick={onClick}>Reset <X /></Button> : null;
}
