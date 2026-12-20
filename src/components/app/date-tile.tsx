import { CalendarDays } from 'lucide-react';
import { toDate } from '@/lib/format';
import { AspectRatio } from '@/components/ui/aspect-ratio';

/** A calendar leaf: month over day, always square. */
export function DateTile({ iso, className = 'w-16' }: { iso: string | null; className?: string }) {
  const d = iso ? toDate(iso) : null;
  return (
    <div className={className}>
      <AspectRatio ratio={1} className="flex flex-col items-center justify-center rounded-lg border bg-muted/40">
        {d ? <><span className="text-xs text-muted-foreground uppercase">{d.toLocaleString('en-IN', { month: 'short' })}</span><span className="text-xl font-semibold tabular-nums">{d.getDate()}</span></>
          : <CalendarDays className="size-5 text-muted-foreground" />}
      </AspectRatio>
    </div>
  );
}
