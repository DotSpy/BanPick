/** Naming rules for warno-icons paths, shared by the live catalog and the bundled-data sync. No JSON imports, so Node can run it directly. */

export const MAP_PATH = /^(\dv\d)\/[^/]+\.png$/i;
export const DIVISION_PATH = /^divisions\/(nato|pact)\/([^/]+)\/[^/]+\.png$/i;
export const SIDE_PATH = /^sides\/([^/]+)\.png$/i;

export const slugOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.png$/i, '');
export const titleCase = (slug: string) => slug.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

export interface MapEntry { id: string; name: string; icon: string }
export interface DivisionEntry { id: string; name: string; side: string; nation: string; icon: string }

export function mapEntry(path: string): MapEntry | undefined {
  const match = MAP_PATH.exec(path);
  if (!match) return undefined;
  const slug = slugOf(path).replace(/-(duel|\dv\d)$/i, '');
  return { id: `${match[1].toLowerCase()}-${slug}`, name: titleCase(slug), icon: path };
}

export function divisionEntry(path: string): DivisionEntry | undefined {
  const match = DIVISION_PATH.exec(path);
  if (!match) return undefined;
  const [, side, nation] = match;
  return {
    id: `${side}-${nation}-${slugOf(path)}`.toLowerCase(),
    name: titleCase(slugOf(path)),
    side: side.toLowerCase(),
    nation: nation.toUpperCase(),
    icon: path,
  };
}

const oneLine = (entry: object) => `{ ${Object.entries(entry).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')} }`;

/**
 * Adds one entry line to the `key` array of a hand-formatted data file, leaving every other line as it is:
 * after the last entry from the same icon folder, or at the end of the array for a new folder.
 */
function insertEntry(text: string, key: string, entry: MapEntry | DivisionEntry): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(nl);
  const folder = entry.icon.slice(0, entry.icon.lastIndexOf('/') + 1);
  const start = lines.findIndex((l) => l.trimStart().startsWith(`"${key}": [`));
  const end = lines.findIndex((l, i) => i > start && /^\s*\],?$/.test(l));
  let after = lines.map((l, i) => i > start && i < end && l.includes(`"icon": "${folder}`)).lastIndexOf(true);
  if (after < 0) after = end - 1;
  const line = `    ${oneLine(entry)}`;
  if (lines[after].trimEnd().endsWith(',')) lines.splice(after + 1, 0, `${line},`);
  else lines.splice(after, 1, `${lines[after]},`, line);
  return lines.join(nl);
}

/** Adds every icon in `paths` that the bundled files do not list yet; existing entries are never changed or removed. */
export function syncTexts(paths: string[], texts: { divisions: string; maps: string }) {
  const entries: { id: string; icon?: string }[] = [...JSON.parse(texts.divisions).divisions, ...JSON.parse(texts.maps).maps];
  const known = new Set(entries.map((e) => e.icon));
  const ids = new Set(entries.map((e) => e.id));
  // A renamed icon arrives as a new path whose derived id may already belong to the old entry.
  const freshId = (id: string) => {
    let n = 2;
    while (ids.has(`${id}-${n}`)) n++;
    return ids.has(id) ? `${id}-${n}` : id;
  };
  let { divisions, maps } = texts;
  const added: string[] = [];
  for (const path of [...paths].sort()) {
    if (known.has(path)) continue;
    const division = divisionEntry(path);
    const map = division ? undefined : mapEntry(path);
    const entry = division ?? map;
    if (!entry) continue;
    entry.id = freshId(entry.id);
    ids.add(entry.id);
    if (division) divisions = insertEntry(divisions, 'divisions', division);
    if (map) maps = insertEntry(maps, 'maps', map);
    added.push(entry.id);
  }
  return { divisions, maps, added };
}
