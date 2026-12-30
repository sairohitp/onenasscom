import { useEffect, useState, type ReactNode } from 'react';
import { CircleAlert, RotateCw, SearchX } from 'lucide-react';
import { toast } from 'sonner';
import { linkClick, navigate } from '@/lib/router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Page } from './shell';

/**
 * A page this person may not open: instead of a dead end, open the first page they may open (Home, or the portal for applicants)
 * and say why in a notice, naming who can grant access.
 */
export function NoAccess({ what, need = 'administrator', to = '/' }: { what: string; need?: string; to?: string }) {
  useEffect(() => {
    toast.info(`${what} needs ${need} access`, { id: 'no-access', duration: 8000, description: 'You were taken to a page you can open. Ask an administrator under Setup, Access if you need it.' });
    navigate(to, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function NotFound({ what = 'page' }: { what?: string }) {
  return (
    <Page>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><SearchX /></EmptyMedia>
          <EmptyTitle>This {what} is not here</EmptyTitle>
          <EmptyDescription>It may have been archived or merged, or you may not have access.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent><Button variant="outline" asChild><a href="/" onClick={e => linkClick(e, '/')}>Go to Home</a></Button></EmptyContent>
      </Empty>
    </Page>
  );
}

export function LoadError({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>Could not load this</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-3">{message}{retry && <Button variant="outline" size="sm" onClick={retry}><RotateCw /> Retry</Button>}</AlertDescription>
    </Alert>
  );
}

export function BlockSkeleton({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-2">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>;
}

/**
 * Every destructive action asks first (docs/DESIGN.md 6): the title says what happens, the button names the action, Cancel is the default.
 * Usage: const [confirm, dialog] = useConfirm(); ... confirm({...}).then(ok => ...); render {dialog}.
 */
export function useConfirm(): [(o: { title: string; description?: ReactNode; action: string; destructive?: boolean }) => Promise<boolean>, ReactNode] {
  const [state, setState] = useState<null | { title: string; description?: ReactNode; action: string; destructive?: boolean; resolve: (v: boolean) => void }>(null);
  const [busy, setBusy] = useState(false);
  const ask = (o: { title: string; description?: ReactNode; action: string; destructive?: boolean }) => new Promise<boolean>(resolve => setState({ ...o, resolve }));
  const close = (v: boolean) => { state?.resolve(v); setState(null); setBusy(false); };
  const dialog = (
    <AlertDialog open={!!state} onOpenChange={o => { if (!o) close(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{state?.title}</AlertDialogTitle>
          {state?.description && <AlertDialogDescription>{state.description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
          <AlertDialogAction className={state?.destructive ? buttonVariants({ variant: 'destructive' }) : undefined} disabled={busy}
            onClick={e => { e.preventDefault(); setBusy(true); close(true); }}>{busy && <Spinner />}{state?.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return [ask, dialog];
}
