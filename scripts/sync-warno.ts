// Adds icons that are new in DotSpy/warno-icons to the bundled WARNO data. Run with `npm run sync:warno` (Node 24+).
import { readFileSync, writeFileSync } from 'node:fs';
import { syncTexts } from '../src/warno/sync.ts';

const TREE_URL = 'https://api.github.com/repos/DotSpy/warno-icons/git/trees/master?recursive=1';
const file = (name: string) => new URL(`../src/warno/data/${name}.json`, import.meta.url);

const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const response = await fetch(TREE_URL, { headers });
if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
const body = (await response.json()) as { truncated?: boolean; tree: { path: string; type: string }[] };
if (body.truncated) throw new Error('GitHub truncated the icon tree');
const paths = body.tree.filter((e) => e.type === 'blob').map((e) => e.path);
if (!paths.some((p) => p.startsWith('divisions/'))) throw new Error('The icon tree has no divisions');

const texts = { divisions: readFileSync(file('divisions'), 'utf8'), maps: readFileSync(file('maps'), 'utf8') };
const out = syncTexts(paths, texts);
if (out.divisions !== texts.divisions) writeFileSync(file('divisions'), out.divisions);
if (out.maps !== texts.maps) writeFileSync(file('maps'), out.maps);
console.log(out.added.length ? `Added: ${out.added.join(', ')}` : 'No new icons.');
