import type { ReactNode } from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';

/**
 * A dialog on wide screens and a bottom drawer on phones (docs/DESIGN.md 3.2): a title, a middle that scrolls when it is taller
 * than the screen, and a button row that stays in view. `description` carries facts (a date, a count, who sent it), never advice.
 */
export function ResponsiveDialog({ open, onOpenChange, title, description, children, footer, className }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string;
}) {
  const mobile = useIsMobile();
  // Without a description the dialog must not point at one, or screen readers announce nothing.
  const described = description ? {} : { 'aria-describedby': undefined };
  if (mobile) return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]" {...described}>
        <DrawerHeader className="pb-2 text-start group-data-[vaul-drawer-direction=bottom]/drawer-content:text-start"><DrawerTitle className="text-lg">{title}</DrawerTitle>{description && <DrawerDescription>{description}</DrawerDescription>}</DrawerHeader>
        <div data-slot="dialog-body" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-4">{children}</div>
        {footer && <DrawerFooter>{footer}</DrawerFooter>}
      </DrawerContent>
    </Drawer>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={className ?? 'sm:max-w-xl'} {...described}>
        <DialogHeader><DialogTitle>{title}</DialogTitle>{description && <DialogDescription>{description}</DialogDescription>}</DialogHeader>
        <DialogBody>{children}</DialogBody>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The button row of a dialog whose body is a form. It looks like the dialog's own footer and stays in view while the fields
 * scroll. A sticky element stops at the scroller's padding, so -bottom-4 takes it past the body's pb-4 to the dialog's edge.
 */
export function DialogActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div data-slot="dialog-actions" className={cn('sticky -bottom-4 z-10 -mx-4 mt-1 -mb-4 flex flex-col-reverse gap-2 border-t bg-background px-4 py-3 sm:flex-row sm:items-center sm:justify-end', className)}>{children}</div>;
}
