import { useEffect, useState } from 'react';
import { MoreHorizontal, Plus, UsersRound } from 'lucide-react';
import { api, del, patch, post } from '@/lib/api';
import { fail, isAdmin, ok, useApp } from '@/lib/app';
import { loadTeams, type Team } from '@/lib/directory';
import { initials, num } from '@/lib/format';
import { linkClick } from '@/lib/router';
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { EntityLink } from '@/components/app/fields';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';
import { Page, PageHeader, useCrumbs } from '@/components/app/shell';
import { LoadError, useConfirm } from '@/components/app/states';

type Member = { id: string; full_name: string; designation: string };

/** Nasscom teams (NIPP, Membership, GTM...): who is on each, and how many organisations and contacts each looks after. */
export default function Teams() {
  const { me } = useApp();
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [members, setMembers] = useState<Record<string, Member[]>>({});
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<Team> | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  useCrumbs([{ label: 'Directory' }, { label: 'Teams' }]);
  const load = () => loadTeams(true).then(async t => {
    setTeams(t);
    const all = await api('/api/people?staff=1&limit=200');
    const by: Record<string, Member[]> = {};
    for (const p of all.rows) (by[p.team_id ?? ''] ||= []).push(p);
    setMembers(by);
  }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!edit?.name?.trim()) return;
    try {
      if (edit.id) await patch(`/api/teams/${edit.id}`, { name: edit.name, description: edit.description ?? '' });
      else await post('/api/teams', { name: edit.name, description: edit.description ?? '' });
      ok(edit.id ? 'Team saved' : `${edit.name} added`); setEdit(null); load();
    } catch (e) { fail(e); }
  };
  const remove = async (t: Team) => {
    if (!await confirm({ title: `Delete the ${t.name} team?`, description: `${num(t.organizations ?? 0)} organisations and ${num(t.contacts ?? 0)} people lose their team. Nothing else is deleted.`, action: 'Delete team', destructive: true })) return;
    try { await del(`/api/teams/${t.id}`); ok(`${t.name} deleted`); load(); } catch (e) { fail(e); }
  };

  return (
    <Page>
      <PageHeader title="Teams" description="The whole Nasscom team sees the directory. A team and a SPOC say who looks after an organisation or contact."
        actions={isAdmin(me) && <Button onClick={() => setEdit({ name: '', description: '' })}><Plus /> New team</Button>} />
      {err ? <LoadError message={err} retry={load} /> : !teams ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-44" />)}</div>
        : !teams.length ? <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><UsersRound /></EmptyMedia><EmptyTitle>No teams yet</EmptyTitle><EmptyDescription>Add NIPP, Membership, GTM and the others.</EmptyDescription></EmptyHeader></Empty>
        : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {teams.map(t => {
              const list = members[t.id] ?? [];
              return (
                <Card key={t.id}>
                  <CardHeader>
                    <CardTitle className="text-[15px]">{t.name}</CardTitle>
                    {t.description && <CardDescription>{t.description}</CardDescription>}
                    {isAdmin(me) && <CardAction>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`${t.name} actions`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setEdit(t)}>Rename</DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={() => remove(t)}>Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </CardAction>}
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    {list.length ? <>
                      <AvatarGroup>
                        {list.slice(0, 6).map(m => <Avatar key={m.id} className="size-8"><AvatarFallback className="text-xs">{initials(m.full_name)}</AvatarFallback></Avatar>)}
                        {list.length > 6 && <AvatarGroupCount className="size-8 text-xs">+{list.length - 6}</AvatarGroupCount>}
                      </AvatarGroup>
                      <p className="text-sm leading-6">{list.map((m, i) => <span key={m.id}>{i > 0 && ', '}<EntityLink id={m.id} type="person" className="font-normal">{m.full_name}</EntityLink></span>)}</p>
                    </> : <p className="text-sm text-muted-foreground">No Nasscom staff on this team yet. Set the team on a person's profile.</p>}
                  </CardContent>
                  <CardFooter className="gap-4 border-t text-sm text-muted-foreground tabular-nums">
                    <a className="hover:text-foreground hover:underline" href={`/organizations?tab=all&team=${t.id}`} onClick={e => linkClick(e, `/organizations?tab=all&team=${t.id}`)}>{num(t.organizations ?? 0)} organisations</a>
                    <a className="hover:text-foreground hover:underline" href={`/people?team=${t.id}`} onClick={e => linkClick(e, `/people?team=${t.id}`)}>{num(t.contacts ?? 0)} people</a>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}
      {edit && (
        <ResponsiveDialog open onOpenChange={o => !o && setEdit(null)} title={edit.id ? `Rename ${teams?.find(t => t.id === edit.id)?.name}` : 'New team'} className="sm:max-w-md"
          footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} disabled={!edit.name?.trim()}>{edit.id ? 'Save team' : 'Add team'}</Button></>}>
          <FieldGroup className="gap-4">
            <Field><FieldLabel htmlFor="t-name">Name</FieldLabel><Input id="t-name" autoFocus value={edit.name ?? ''} maxLength={80} onChange={e => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="t-desc">What the team does <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id="t-desc" rows={2} maxLength={300} value={edit.description ?? ''} onChange={e => setEdit({ ...edit, description: e.target.value })} /></Field>
          </FieldGroup>
        </ResponsiveDialog>
      )}
      {confirmDialog}
    </Page>
  );
}
