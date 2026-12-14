import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { syncTexts } from '../src/warno/sync';

const read = (name: string) => readFileSync(new URL(`../src/warno/data/${name}.json`, import.meta.url), 'utf8');
const texts = { divisions: read('divisions'), maps: read('maps') };
const bundledPaths = [
  ...JSON.parse(texts.divisions).divisions.map((d: { icon: string }) => d.icon),
  ...JSON.parse(texts.maps).maps.flatMap((m: { icon?: string }) => (m.icon ? [m.icon] : [])),
];
const lines = (text: string) => text.split(/\r?\n/);

describe('syncTexts', () => {
  it('leaves the bundled files byte-identical when no icon is new', () => {
    expect(syncTexts([...bundledPaths, 'README.md', 'sides/nato.png'], texts)).toEqual({ ...texts, added: [] });
  });

  it('inserts a new division after the last one from the same nation folder', () => {
    const out = syncTexts([...bundledPaths, 'divisions/nato/us/zz-test.png'], texts);

    const entry = '{ "id": "nato-us-zz-test", "name": "Zz Test", "side": "nato", "nation": "US", "icon": "divisions/nato/us/zz-test.png" }';
    const before = lines(texts.divisions);
    const lastUs = before.map((l) => l.includes('"icon": "divisions/nato/us/')).lastIndexOf(true);
    expect(lines(out.divisions)).toEqual([...before.slice(0, lastUs + 1), `    ${entry},`, ...before.slice(lastUs + 1)]);
    expect(out.maps).toBe(texts.maps);
    expect(out.added).toEqual(['nato-us-zz-test']);
  });

  it('names a new map from its file name without the mode suffix', () => {
    const out = syncTexts([...bundledPaths, '2v2/new-place-2v2.png'], texts);

    expect(JSON.parse(out.maps).maps).toContainEqual({ id: '2v2-new-place', name: 'New Place', icon: '2v2/new-place-2v2.png' });
    expect(JSON.parse(out.maps).pools).toEqual(JSON.parse(texts.maps).pools);
  });

  it('appends an icon from a new folder as the last element and keeps the JSON valid', () => {
    const out = syncTexts([...bundledPaths, 'divisions/pact/xx/a-b.png', '4v4/big-one.png'], texts);

    expect(JSON.parse(out.divisions).divisions.at(-1)).toEqual({ id: 'pact-xx-a-b', name: 'A B', side: 'pact', nation: 'XX', icon: 'divisions/pact/xx/a-b.png' });
    expect(JSON.parse(out.maps).maps.at(-1)).toEqual({ id: '4v4-big-one', name: 'Big One', icon: '4v4/big-one.png' });
    expect(out.added).toEqual(['4v4-big-one', 'pact-xx-a-b']);
  });

  it('gives a renamed icon a fresh id when its derived id is taken', () => {
    const out = syncTexts([...bundledPaths, '1v1/airport-duel.png'], texts);

    const airports = JSON.parse(out.maps).maps.filter((m: { icon?: string }) => m.icon?.startsWith('1v1/airport'));
    expect(airports.map((m: { id: string }) => m.id)).toEqual(['1v1-airport', '1v1-airport-2']);
    expect(out.added).toEqual(['1v1-airport-2']);
  });

  it('does not add an icon that is already bundled under a hand-picked id', () => {
    expect(syncTexts(['divisions/nato/bel/16de-pantserdivision.png'], texts).added).toEqual([]);
  });
});
