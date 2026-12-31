import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** A choice inside a table cell: plain text until pointed at, and saved as soon as it is changed. Read-only shows the text alone. */
export function CellSelect({ value, names, onChange, label, disabled, className }: {
  value: string; names: Record<string, string>; onChange: (v: string) => void; label: string; disabled?: boolean; className?: string;
}) {
  if (disabled) return <>{names[value] ?? value}</>;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label} onClick={e => e.stopPropagation()}
        className={cn('-ms-1.5 h-6 w-[calc(100%+0.375rem)] max-w-40 min-w-fit border-transparent bg-transparent px-1.5 shadow-none hover:border-input dark:bg-transparent [&>svg]:opacity-40 hover:[&>svg]:opacity-100', className)}><SelectValue>{names[value] ?? value}</SelectValue></SelectTrigger>
      <SelectContent onClick={e => e.stopPropagation()}>{Object.entries(names).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}
