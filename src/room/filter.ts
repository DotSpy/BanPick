import type { Preset, Turn } from '../model';

/** The viewer's narrowing of a long option list: free text and one chosen value per tag key (absent = all). */
export interface OptionFilter {
  query: string;
  tags: Record<string, string>;
}

/** One row of filter buttons: a tag key, all its values, those with items under the rows above, and the chosen one still open. */
export interface FilterRow {
  key: string;
  values: string[];
  open: string[];
  active: string | null;
}

/** With more options than this the grid gets a search box. */
export const SEARCH_FROM = 12;

const itemsOf = (preset: Preset, turn: Turn) => (turn.action === 'choose' ? [] : preset.pools[turn.target].items);

/**
 * One row per tag key the listed items carry with at least two values, the preset's own tag first, then in the order the
 * keys first appear. Every value stays in pool order, so buttons never move; a row's open values are those left by the active choices of the rows above it, and a row with none is left out.
 */
export function filterRows(preset: Preset, turn: Turn, ids: string[], tags: Record<string, string>): FilterRow[] {
  const shown = new Set(ids);
  const listed = itemsOf(preset, turn).filter((i) => shown.has(i.id));
  const keys = [...new Set([...(preset.tagging.tag ? [preset.tagging.tag] : []), ...listed.flatMap((i) => Object.keys(i.tags ?? {}))])];
  const rows: FilterRow[] = [];
  let left = listed;
  const valuesOf = (items: typeof listed, key: string) => [...new Set(items.flatMap((i) => (i.tags?.[key] ? [i.tags[key]] : [])))];
  for (const key of keys) {
    const values = valuesOf(listed, key);
    if (values.length < 2) continue;
    const open = left === listed ? values : valuesOf(left, key);
    if (!open.length) continue;
    const active = open.includes(tags[key]) ? tags[key] : null;
    rows.push({ key, values, open, active });
    if (active !== null) left = left.filter((i) => i.tags?.[key] === active);
  }
  return rows;
}

/** The ids matching every row's active choice and the search text, in their order. Rows default to those of `ids` themselves. */
export function filterIds(preset: Preset, turn: Turn, ids: string[], { query, tags }: OptionFilter, rows = filterRows(preset, turn, ids, tags)): string[] {
  const active = rows.filter((r) => r.active !== null);
  const needle = query.trim().toLowerCase();
  const byId = new Map(itemsOf(preset, turn).map((i) => [i.id, i]));
  return ids.filter((id) => {
    const item = byId.get(id);
    if (!item) return true;
    if (active.some((r) => item.tags?.[r.key] !== r.active)) return false;
    return !needle || item.name.toLowerCase().includes(needle);
  });
}
