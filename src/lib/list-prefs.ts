import { put } from '@/lib/api';
import type { Prefs } from '@/lib/app';

// List preferences that follow the person between devices: the last view chosen on any list, and column presets per table.
// Kept in memory and this browser, seeded from the account at sign-in, and saved to the account in one write when changed.

export type ListView = 'table' | 'cards' | 'grid';
export type Preset = { name: string; columns: string[] };
const KEY = 'onenasscom.lists';
type Store = { view: ListView; presets: Record<string, Preset[]> };
let store: Store = (() => { try { return { view: 'table', presets: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { view: 'table', presets: {} }; } })();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage blocked */ } };

/** Called once the account is known, so another device's choices apply here. */
export function seedListPrefs(p?: Prefs) {
  if (!p) return;
  store = { view: p.list_view ?? store.view, presets: p.presets ?? store.presets };
  keep();
}
export const listView = () => store.view;
export function setListView(v: ListView) {
  if (store.view === v) return;
  store = { ...store, view: v }; keep();
  put('/api/me/prefs', { list_view: v }).catch(() => {});
}
export const presetsFor = (table: string) => store.presets[table] ?? [];
export function savePresets(table: string, list: Preset[]) {
  store = { ...store, presets: { ...store.presets, [table]: list } }; keep();
  return put('/api/me/prefs', { presets: { [table]: list } });
}
