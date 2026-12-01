import { describe, expect, it } from 'vitest';
import { bundledCatalog, catalogFromPaths, loadCatalog } from '../src/warno/catalog';
import { ICONS_BASE } from '../src/warno/preset';

const RAW = ICONS_BASE;
const tree = (paths: string[]) => ({ tree: paths.map((path) => ({ path, type: 'blob' })) });
const respond = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('WARNO catalog', () => {
  it('keeps bundled names and ids for known icons', () => {
    const c = catalogFromPaths(['1v1/alquizar-duel.png', 'divisions/nato/bel/16de-pantserdivision.png']);

    expect([c.maps, c.divisions]).toEqual([
      [{ id: '1v1-alquizar', name: 'Alquizar', mode: '1v1', image: `${RAW}1v1/alquizar-duel.png` }],
      [{ id: 'nato-bel-16de', name: '16de Pantserdivision', side: 'nato', nation: 'BEL', image: `${RAW}divisions/nato/bel/16de-pantserdivision.png` }],
    ]);
  });

  it('derives names and ids for icons added to the repo later', () => {
    const c = catalogFromPaths(['3v3/red-valley-3v3.png', 'divisions/pact/hun/8-gepesitett-loveszhadosztaly.png', 'sides/nato.png', 'README.md']);

    expect([c.maps, c.divisions, c.sides]).toEqual([
      [{ id: '3v3-red-valley', name: 'Red Valley', mode: '3v3', image: `${RAW}3v3/red-valley-3v3.png` }],
      [{ id: 'pact-hun-8-gepesitett-loveszhadosztaly', name: '8 Gepesitett Loveszhadosztaly', side: 'pact', nation: 'HUN', image: `${RAW}divisions/pact/hun/8-gepesitett-loveszhadosztaly.png` }],
      { nato: `${RAW}sides/nato.png` },
    ]);
  });

  it('percent-encodes spaces in icon paths', () => {
    expect(catalogFromPaths(['2v2/two lakes.png']).maps[0].image).toBe(`${RAW}2v2/two%20lakes.png`);
  });

  it('reads the live repo tree', async () => {
    const c = await loadCatalog(respond(200, tree(['1v1/new.png', 'divisions/nato/us/new.png', 'sides/nato.png', 'sides/pact.png'])));

    expect([c.source, c.maps.length, c.divisions.length]).toEqual(['github', 1, 1]);
  });

  it.each([
    ['rate limited', respond(403, { message: 'API rate limit exceeded' })],
    ['an empty tree', respond(200, tree([]))],
    ['offline', (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch],
  ])('falls back to the bundled list when %s', async (_, fetchFn) => {
    expect(await loadCatalog(fetchFn)).toEqual(bundledCatalog());
  });
});
