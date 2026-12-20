import { useApp } from '@/lib/app';
import { NotFound } from '@/components/app/states';
import { Page, useCrumbs } from '@/components/app/shell';
import { SpaceView } from '@/components/app/space-view';

const BY_PATH: Record<string, string> = { '/mail': 'mailing', '/grants': 'grants', '/usecases': 'usecases' };
const SECTION: Record<string, string> = { mailing: 'Directory', grants: 'Public', usecases: 'Public' };

/** Stand-alone spaces: the mailing list, the grant and use case repositories, and any tracker opened at /s/:id. */
export default function SpacePage({ path }: { path: string }) {
  const { boot } = useApp();
  const role = BY_PATH[path];
  const id = path.match(/^\/s\/([^/]+)/)?.[1];
  const space = role ? boot.spaces.find(s => s.role === role) : boot.spaces.find(s => s.id === id || s.key === id);
  useCrumbs(space ? [{ label: SECTION[space.role] ?? 'Work' }, { label: space.name }] : [{ label: 'Not found' }]);
  if (!space) return <NotFound what="space" />;
  return <Page><SpaceView key={space.id} space={space} /></Page>;
}
