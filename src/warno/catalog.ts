import divisionsJson from './data/divisions.json';
import mapsJson from './data/maps.json';
import { iconUrl, SIDES } from './preset';

const TREE_URL = 'https://api.github.com/repos/DotSpy/warno-icons/git/trees/master?recursive=1';
const TIMEOUT_MS = 10_000;

export interface WarnoMap { id: string; name: string; mode: string; image: string }
export interface WarnoDivision { id: string; name: string; side: string; nation: string; image: string }

export interface WarnoCatalog {
  source: 'github' | 'bundled';
  maps: WarnoMap[];
  divisions: WarnoDivision[];
  sides: Record<string, string>;
}

const slugOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.png$/i, '');
const titleCase = (slug: string) => slug.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

const bundledMaps = new Map(mapsJson.maps.flatMap((m) => ('icon' in m && m.icon ? [[m.icon, m] as const] : [])));
const bundledDivisions = new Map(divisionsJson.divisions.map((d) => [d.icon, d]));

const MAP_PATH = /^(\dv\d)\/[^/]+\.png$/i;
const DIVISION_PATH = /^divisions\/(nato|pact)\/([^/]+)\/[^/]+\.png$/i;
const SIDE_PATH = /^sides\/([^/]+)\.png$/i;

/**
 * Builds the catalog from icon paths in the warno-icons repo. Bundled names and ids win where a path matches,
 * so a new icon only needs a sensible file name to be offered to the AI.
 */
export function catalogFromPaths(paths: string[], source: WarnoCatalog['source'] = 'github'): WarnoCatalog {
  const catalog: WarnoCatalog = { source, maps: [], divisions: [], sides: {} };
  for (const path of [...paths].sort()) {
    const map = MAP_PATH.exec(path);
    const division = DIVISION_PATH.exec(path);
    const side = SIDE_PATH.exec(path);
    if (map) {
      const mode = map[1].toLowerCase();
      const known = bundledMaps.get(path);
      const slug = slugOf(path).replace(/-(duel|\dv\d)$/i, '');
      catalog.maps.push({ id: known?.id ?? `${mode}-${slug}`, name: known?.name ?? titleCase(slug), mode, image: iconUrl(path) });
    } else if (division) {
      const [, s, nation] = division;
      const known = bundledDivisions.get(path);
      catalog.divisions.push({
        id: known?.id ?? `${s}-${nation}-${slugOf(path)}`.toLowerCase(),
        name: known?.name ?? titleCase(slugOf(path)),
        side: s.toLowerCase(),
        nation: known?.nation ?? nation.toUpperCase(),
        image: iconUrl(path),
      });
    } else if (side) {
      catalog.sides[side[1].toLowerCase()] = iconUrl(path);
    }
  }
  return catalog;
}

export const bundledCatalog = (): WarnoCatalog =>
  catalogFromPaths([...bundledMaps.keys(), ...bundledDivisions.keys(), ...SIDES.map((s) => `sides/${s}.png`)], 'bundled');

/** Lists the live warno-icons repo; falls back to the bundled copy when GitHub is unreachable, slow or rate limited. */
export function loadCatalog(fetchFn: typeof fetch = fetch): Promise<WarnoCatalog> {
  return fetchFn(TREE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((body: { tree: { path: string; type: string }[] }) => {
      const catalog = catalogFromPaths(body.tree.filter((e) => e.type === 'blob').map((e) => e.path));
      if (catalog.divisions.length === 0 || catalog.maps.length === 0) throw new Error('empty icon tree');
      return catalog;
    })
    .catch(() => bundledCatalog());
}
