import type { ZodObject } from 'zod';
import { examplePresets } from './examples';
import type { Preset } from './model';
import { itemSchema, poolSchema, presetSchema, stepSchema, taggingSchema } from './schema';
import type { WarnoCatalog } from './warno/catalog';
import { builtinPresets as warnoPresets } from './warno/preset';

/** The smallest valid preset: one shared pool, one ban and one pick, no tags. */
export const minimalExample: Preset = {
  version: 1,
  name: 'Minimal draft',
  tagging: { assignment: 'none' },
  pools: { items: { items: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Bravo' }, { id: 'c', name: 'Charlie' }] } },
  steps: [
    { team: 'A', action: 'ban', pool: 'items', count: 1 },
    { team: 'B', action: 'pick', pool: 'items', count: 1 },
  ],
  pauses: { between: false },
};

/** The full example in the brief is a shipped preset, so it is always valid. */
export const fullExample = () => examplePresets.find((p) => p.id === 'moba-draft')!.preset;

/** Plain-language meaning of each field. A test asserts every schema field is described, so this cannot drift unnoticed. */
export const fieldNotes: Record<string, Record<string, string>> = {
  preset: {
    version: 'always 1',
    name: 'preset title, 1-80 characters',
    tagging: 'required; groups items (for example by side), see Tagging. Use `{ "assignment": "none" }` when items are not grouped',
    pools: 'object: pool name -> pool; steps refer to pools by name',
    steps: 'ordered list of 1-200 steps; each step expands to `count` turns',
    pauses: '`{ "between": true }` waits for both captains to confirm after each pick, before the next turn; default `{ "between": false }`',
  },
  tagging: {
    assignment: '`none` = no tags; `fixed` = each team always has a given tag value (needs `seats`); `chosen` = a team picks a value in a `choose` step',
    tag: 'name of the tag on items (for example "side"); required unless assignment is `none`',
    values: 'allowed tag values, 2-20 unique strings; required unless assignment is `none`',
    images: 'optional https image URL per tag value; keys must be in `values`',
    sameTag: '`forbid` = both teams must hold different values; `allow` = they may share one',
    seats: 'for `fixed`: `{ "A": value, "B": value }`, both in `values`',
  },
  pool: {
    items: 'the choices, 1-500 items',
    scope: '`global` = any pick or ban removes the item for everyone (default); `shared` = each team has its own copy, a pick removes it for that team only; `exclusive` = a pick removes it for both teams. A ban always removes the item for both teams',
    iconSize: 'size of item images everywhere (default medium)',
  },
  item: {
    id: 'unique within the pool, 1-60 characters',
    name: 'shown name, 1-80 characters',
    image: 'optional https:// image URL; without one only the name is shown, and a link that fails to load shows the first letter',
    tags: 'optional `{ tagName: value }`; the value under the `tagging.tag` key must be in `tagging.values`, other keys (for example `nation`) may hold any value',
  },
  step: {
    team: '`A` or `B`, the acting captain; required except on `pause`',
    action: '`pick`, `ban`, `choose` (a team chooses a tag value, no pool) or `pause` (waits before the next step)',
    pool: 'pool name; required for pick and ban, not allowed for choose',
    tag: 'for choose only: must equal `tagging.tag`',
    count: 'how many consecutive turns this step expands to (1-50, default 1); must be 1 for choose and not exceed the pool size',
    timer: 'seconds per turn (1-3600); when it runs out a turn is resolved automatically; omit for no timer. On a `pause` step: the pause length in seconds; omit it to wait until both captains confirm',
    pause: 'before each turn: `"ready"` waits for both captains, or a number of seconds (1-3600); prefer a separate `pause` step',
    restrict: '`"tag"` limits the choices to items whose tag matches the tag value of the team the turn belongs to (the opponent for a ban on a shared or exclusive pool, but the banning team itself on a global pool); needs tagging assignment `fixed` or `chosen`',
    blind: 'pick only: the choice stays secret from the opponent until `reveal`; while hidden it does not stop the opponent picking the same item, in any pool scope',
    reveal: 'only with blind: `"end"` (default) or the index of a later step after which the choice is shown',
    random: 'pick and ban only: the acting captain gets a Random tile that resolves the turn with a random available item',
  },
};

const rules = [
  'Return exactly one JSON object inside a single ```json code block, with no comments in the JSON.',
  '`version`, `name`, `tagging`, `pools` and `steps` are required; `version` must be 1. Every step needs `action`; pick, ban and choose steps also need `team`.',
  'A `pause` step has only `action` and an optional `timer`; it may not be the last step or follow another `pause`.',
  '`pick` and `ban` steps need a `pool` that exists in `pools`; `count` may not exceed that pool\'s item count.',
  '`choose` steps are only valid when `tagging.assignment` is `chosen`, must use `tag` equal to `tagging.tag`, and may not have `pool`, `restrict`, `blind`, `random` or a `count` other than 1.',
  'Item ids are unique inside a pool. Image URLs (items and `tagging.images`) must be https://.',
  'When `tagging.assignment` is not `none`, `tag` and `values` are required; values are unique. For `fixed`, `seats` is required and both seats must be in `values` (different values if `sameTag` is `forbid`).',
  '`restrict: "tag"` is not allowed when assignment is `none`; with `chosen` an earlier `choose` step must already have set the tag.',
  '`blind` is only for `pick`; `reveal` is only allowed with `blind` and a numeric `reveal` must point to a later step.',
  'On items, the value under the `tagging.tag` key must be listed in `tagging.values`; other tag keys are free. Keys of `tagging.images` must be listed in `tagging.values`.',
];

const keysOf = (s: ZodObject): string[] => Object.keys(s.shape);

const fieldTable = (section: string, schema: ZodObject) =>
  keysOf(schema).map((k) => `- \`${k}\`: ${fieldNotes[section][k] ?? ''}`).join('\n');

const json = (p: unknown) => '```json\n' + JSON.stringify(p, null, 2) + '\n```';

const line = (o: unknown) => JSON.stringify(o);

const warnoExample = () => {
  const { tagging, steps } = warnoPresets.find((p) => p.id === '1v1')!.preset;
  return { tagging, steps };
};

export function warnoSection(c: WarnoCatalog): string {
  const modes = [...new Set(c.maps.map((m) => m.mode))];
  const sides = Object.keys(c.sides);
  return [
    '## WARNO',
    'This draft is for WARNO, a real-time tactics game about a 1989 war between NATO and the Warsaw Pact. Use the knowledge below together with my rules.',
    '### The game',
    '- Two sides: NATO (`nato`) and the Warsaw Pact (`pact`). Teams may play opposite sides or the same side (for example Pact vs Pact), as my rules say.',
    '- Every division (the army a player brings) belongs to one side and one nation. A player can only play a division of their own side.',
    '- A usual competitive draft: the teams ban maps in turns until one map is picked, the sides are chosen, then the teams ban divisions and finally pick divisions. Follow my rules where they differ.',
    '### How to express it',
    `- Sides: \`tagging\` = ${line({ ...warnoExample().tagging, images: c.sides })} with \`choose\` steps (\`"tag": "side"\`) before any division step.`,
    '  - Opposite sides required: keep `sameTag: "forbid"`; one team\'s `choose` step is enough, the opponent gets the other side.',
    '  - Same side allowed: use `sameTag: "allow"` and give each team its own `choose` step.',
    '  - Sides fixed by my rules: use `assignment: "fixed"` with `seats` and no `choose` step.',
    '- Divisions: one pool `divisions` with `scope: "shared"` holding every division below unless my rules limit them (by nation, side or name). Put `restrict: "tag"` on every division pick and ban, so a team picks from its own side and bans from the opponent\'s side. Keep the scope `shared` or `exclusive`: in a global pool a restricted ban would hit the banning team\'s own side. Keep each division\'s `tags`.',
    '- Maps: one pool `maps` with `iconSize: "large"` holding the maps my rules allow. The lists below are grouped by the mode a map was made for, but any map can be played in any mode, so take the maps my rules name from any group. Leave the scope global, so a banned or picked map is gone for both teams.',
    '- Name the pools exactly `maps` and `divisions`, one pool each: the results page pairs every picked map with the divisions played on it only for these two pool names.',
    '- Copy `id`, `name` and `image` exactly from the lists below and never invent an image URL. A map or division my rules name that is not listed gets no `image`.',
    '- Steps of a 1v1 draft as an example (pools left out):',
    json(warnoExample()),
    ...modes.flatMap((mode) => {
      const maps = c.maps.filter((m) => m.mode === mode);
      return [`### Maps made for ${mode} (${maps.length})`,...maps.map(({ id, name, image }) => line({ id, name, image }))];
    }),
    ...sides.flatMap((side) => {
      const divisions = c.divisions.filter((d) => d.side === side);
      return [
        `### Divisions ${side.toUpperCase()} (${divisions.length})`,
        ...divisions.map(({ id, name, image, side: s, nation }) => line({ id, name, image, tags: { side: s, nation } })),
      ];
    }),
  ].join('\n');
}

/** Markdown brief for an AI assistant. Field lists come from the real schema. */
export function buildAiBrief(warno?: WarnoCatalog, example: Preset = fullExample()): string {
  return [
    '# Task: write a BanPick draft preset',
    'You write a custom pick/ban draft preset as JSON for BanPick. I will give you my documents and rules. Read them, then produce one preset that follows the format below exactly.',
    '## Format',
    '### Preset',
    fieldTable('preset', presetSchema),
    '### Tagging (optional grouping, for example sides)',
    fieldTable('tagging', taggingSchema),
    '### Pool',
    fieldTable('pool', poolSchema),
    '### Item',
    fieldTable('item', itemSchema),
    '### Step',
    fieldTable('step', stepSchema),
    '### Display notes',
    '- Banned items stay visible in the pool, greyed out with a red cross, and cannot be chosen again. Picked items leave the pool.',
    '- Pools with few items are shown as large tiles. Set `iconSize` to `small`, `medium` or `large` to size the images.',
    '- A step with `random: true` adds a Random tile as the last tile of the pool.',
    ...(warno ? [warnoSection(warno)] : []),
    '## Validation rules',
    rules.map((r) => `- ${r}`).join('\n'),
    '## Minimal valid example',
    json(minimalExample),
    `## Full example: ${example.name}`,
    json(example),
    '## Output',
    'Return one JSON object only, wrapped in ```json ```. If my rules cannot be expressed in this format, pick the closest valid preset and put nothing else in the reply.',
    '',
  ].join('\n');
}
