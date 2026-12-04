// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { aiPanel } from '../src/ai-panel';
import { buildAiBrief, fieldNotes, fullExample, minimalExample, warnoSection } from '../src/ai-brief';
import { bundledCatalog, catalogFromPaths, type WarnoCatalog } from '../src/warno/catalog';
import { itemSchema, poolSchema, presetSchema, stepSchema, taggingSchema, validatePreset } from '../src/schema';
import type { Preset } from '../src/model';

const sections = { preset: presetSchema, tagging: taggingSchema, pool: poolSchema, item: itemSchema, step: stepSchema };

describe('AI brief', () => {
  it.each(Object.entries(sections))('names every %s field of the schema', (section, schema) => {
    const brief = buildAiBrief();

    const missing = Object.keys(schema.shape).filter((k) => !brief.includes(`\`${k}\``));

    expect(missing).toEqual([]);
  });

  it.each(Object.entries(sections))('describes every %s field in plain words', (section, schema) => {
    const undescribed = Object.keys(schema.shape).filter((k) => !fieldNotes[section][k]);

    expect(undescribed).toEqual([]);
  });

  it('asks for one JSON object only', () => {
    expect(buildAiBrief()).toContain('Return one JSON object only');
  });

  it('embeds the minimal and the full example as JSON', () => {
    const brief = buildAiBrief();

    expect([brief.includes(JSON.stringify(minimalExample, null, 2)), brief.includes(JSON.stringify(fullExample(), null, 2))]).toEqual([true, true]);
  });

  it('mentions banned display, iconSize and random', () => {
    const brief = buildAiBrief();

    expect(['red cross', 'iconSize', 'random']).toSatisfy((words: string[]) => words.every((w) => brief.includes(w)));
  });

  it('leaves WARNO out unless a catalog is given', () => {
    expect([buildAiBrief().includes('## WARNO'), buildAiBrief(bundledCatalog()).includes('## WARNO')]).toEqual([false, true]);
  });

  it('lists WARNO items as valid items with real icon URLs and side tags', () => {
    const items = warnoSection(bundledCatalog()).split('\n').filter((l) => l.startsWith('{"id"')).map((l) => JSON.parse(l));

    expect([items.every((i) => itemSchema.safeParse(i).success), items]).toEqual([true, expect.arrayContaining([
      { id: '1v1-airport', name: 'Airport', image: 'https://raw.githubusercontent.com/DotSpy/warno-icons/master/1v1/airport.png' },
      expect.objectContaining({ id: 'nato-bel-16de', tags: { side: 'nato', nation: 'BEL' } }),
    ])]);
  });

  it('gives the side tagging with both side icons', () => {
    expect(warnoSection(bundledCatalog())).toContain('"images":{"nato":"https://raw.githubusercontent.com/DotSpy/warno-icons/master/sides/nato.png","pact":"https://raw.githubusercontent.com/DotSpy/warno-icons/master/sides/pact.png"}');
  });

  it('explains WARNO sides and how to express them', () => {
    const section = warnoSection(bundledCatalog());

    expect(['NATO (`nato`)', 'Warsaw Pact (`pact`)', 'Pact vs Pact', '`sameTag: "allow"`', '`restrict: "tag"`', '`assignment: "fixed"`']).toSatisfy((words: string[]) => words.every((w) => section.includes(w)));
  });

  it('asks for a fenced JSON reply without contradicting itself', () => {
    const brief = buildAiBrief();

    expect([brief.includes('```json code block'), brief.includes('no Markdown fences')]).toEqual([true, false]);
  });

  it('says tagging is required and only the tagging.tag value is checked on items', () => {
    const brief = buildAiBrief();

    expect(['required; groups items', '{ "assignment": "none" }', 'other tag keys are free', 'only the name is shown']).toSatisfy((words: string[]) => words.every((w) => brief.includes(w)));
  });

  it('tells the AI the WARNO pool names and scope the engine relies on', () => {
    const section = warnoSection(bundledCatalog());

    expect(['Name the pools exactly `maps` and `divisions`', 'in a global pool a restricted ban would hit the banning team']).toSatisfy((words: string[]) => words.every((w) => section.includes(w)));
  });

  it('does not tie maps to one game mode', () => {
    expect(warnoSection(bundledCatalog())).toContain('any map can be played in any mode');
  });

  it('uses examples that validate', () => {
    expect([validatePreset(minimalExample).ok, validatePreset(fullExample()).ok]).toEqual([true, true]);
  });
});

describe('Build with AI panel', () => {
  const mount = (onOpen = (_p: Preset) => {}, load = async () => bundledCatalog()) => aiPanel(onOpen, load);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const choose = (el: HTMLElement, label: string) =>
    ([...el.querySelectorAll('.brief-kind button')].find((b) => b.textContent === label) as HTMLButtonElement).click();
  const paste = (el: HTMLElement, text: string) => {
    const box = el.querySelector('textarea') as HTMLTextAreaElement;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Validate & preview')!.click();
  };

  it('keeps the paste field, upload, validate and result in step 3', () => {
    const el = mount();
    paste(el, JSON.stringify(minimalExample));

    const step3 = el.querySelectorAll('.ai-step')[2];
    expect(step3.querySelector('textarea[aria-label="Paste preset JSON to validate"]')).not.toBeNull();
    const labels = [...step3.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Upload .json', 'Validate & preview', 'Open in builder']));
  });

  it('copies the brief to the clipboard', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => void copied.push(s) }, configurable: true });
    const el = mount();

    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Copy AI brief')!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect([copied, [...el.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Copied'))!.textContent]).toEqual([[buildAiBrief()], 'Copied \u2713']);
  });

  it('offers a brief for any draft, chosen by default, and one for WARNO', () => {
    const buttons = [...mount().querySelectorAll('.brief-kind button')];

    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Any draft', 'true'], ['WARNO', 'false']]);
  });

  it('does not call GitHub until WARNO is chosen, and then only once', async () => {
    const live: WarnoCatalog = catalogFromPaths(['1v1/new-map.png', 'divisions/pact/ussr/new-division.png', 'sides/nato.png', 'sides/pact.png']);
    let loads = 0;
    const el = mount(undefined, async () => (loads++, live));
    const before = loads;

    choose(el, 'WARNO');
    choose(el, 'Any draft');
    choose(el, 'WARNO');
    await tick();

    expect([before, loads, el.querySelector('details.brief pre')!.textContent, el.querySelector('.brief-source')!.textContent]).toEqual([0, 1, buildAiBrief(live), '1 maps and 1 divisions from github.com/DotSpy/warno-icons.']);
  });

  it('keeps Copy disabled until the WARNO list has loaded', async () => {
    let finish = (_c: WarnoCatalog) => {};
    const el = mount(undefined, () => new Promise((r) => (finish = r)));
    const copy = () => ([...el.querySelectorAll('button')].find((b) => b.textContent === 'Copy AI brief') as HTMLButtonElement).disabled;

    choose(el, 'WARNO');
    const whileLoading = copy();
    finish(bundledCatalog());
    await tick();

    expect([whileLoading, copy()]).toEqual([true, false]);
  });

  it('says when it falls back to the bundled WARNO list', async () => {
    const el = mount();

    choose(el, 'WARNO');
    await tick();

    expect(el.querySelector('.brief-source')!.textContent).toContain('bundled with BanPick');
  });

  it('goes back to the plain brief when Any draft is chosen again', async () => {
    const el = mount();

    choose(el, 'WARNO');
    await tick();
    choose(el, 'Any draft');

    expect([el.querySelector('details.brief pre')!.textContent, (el.querySelector('.brief-source') as HTMLElement).hidden]).toEqual([buildAiBrief(), true]);
  });

  it('offers the example as a JSON download', () => {
    const a = mount().querySelector('a[download]') as HTMLAnchorElement;

    expect(JSON.parse(decodeURIComponent(a.href.split(',')[1]))).toEqual(JSON.parse(JSON.stringify(fullExample())));
  });

  it('reports an invalid preset with its field path', () => {
    const el = mount();

    paste(el, JSON.stringify({ ...minimalExample, steps: [{ team: 'A', action: 'pick', pool: 'nope', count: 1 }] }));

    expect(el.querySelector('.errors')!.textContent).toContain('steps[0].pool, line 1: unknown pool "nope"');
  });

  it('counts error lines in the box when blank lines come before the JSON', () => {
    const el = mount();

    paste(el, `\n\n${JSON.stringify({ ...minimalExample, steps: [{ team: 'A', action: 'pick', pool: 'nope', count: 1 }] })}`);

    const box = el.querySelector('textarea') as HTMLTextAreaElement;
    const line = box.value.split('\n').findIndex((l) => l.includes('"nope"')) + 1;
    expect(el.querySelector('.errors')!.textContent).toContain(`steps[0].pool, line ${line}:`);
  });

  it('reports broken JSON', () => {
    const el = mount();

    paste(el, '{ not json');

    expect(el.querySelector('.errors')!.textContent).toContain('invalid JSON');
  });

  it('accepts a whole AI reply and keeps only its JSON in the field', () => {
    const el = mount();
    const json = JSON.stringify(minimalExample, null, 2);

    paste(el, 'Here you go:\n```json\n' + json + '\n```\nEnjoy!');

    expect([el.querySelector('.ai-result .ok')?.textContent, (el.querySelector('textarea') as HTMLTextAreaElement).value]).toEqual([expect.stringContaining('Valid'), json]);
  });

  it('counts error lines in the JSON left in the field', () => {
    const el = mount();

    paste(el, 'Reply:\n```json\n{\n  "version": 1,\n  oops\n}\n```');

    expect(el.querySelector('.errors')!.textContent).toMatch(/line 3/);
  });

  it('says valid and opens a valid preset in the builder', () => {
    const opened: Preset[] = [];
    const el = mount((p) => opened.push(p));

    paste(el, JSON.stringify(minimalExample));
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Open in builder')!.click();

    expect([el.querySelector('.ai-result .ok')!.textContent, opened.map((p) => p.name)]).toEqual([expect.stringContaining('Valid: Minimal draft'), ['Minimal draft']]);
  });

  it('shows the three steps in order', () => {
    expect([...mount().querySelectorAll('.ai-step strong')].map((s) => s.textContent)).toEqual(['Copy brief', 'Paste into any AI chat', 'Paste JSON here']);
  });

  it('links to four AI chats that open in a new tab', () => {
    const links = [...mount().querySelectorAll('.chat-links a')] as HTMLAnchorElement[];

    expect(links.map((a) => [a.textContent, a.target])).toEqual([['ChatGPT', '_blank'], ['Claude', '_blank'], ['Gemini', '_blank'], ['DeepSeek', '_blank']]);
  });

  it('puts Upload .json next to the field label and shows the valid state in step 3', () => {
    const el = mount();
    paste(el, JSON.stringify(minimalExample));

    expect([el.querySelector('.field-head')!.textContent, el.querySelector('.step-status')!.textContent]).toEqual(['Preset JSONUpload .json', expect.stringContaining('Valid')]);
  });

  it('reports an uploaded file that cannot be read', async () => {
    const el = mount();
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    const unreadable = { text: () => Promise.reject(new Error('locked')) } as unknown as File;
    Object.defineProperty(input, 'files', { value: [unreadable] });

    input.dispatchEvent(new Event('change'));
    await tick();

    expect(el.querySelector('.errors')?.textContent).toBe('Could not read the file');
  });

  it('drops the read error once a later upload is read', async () => {
    const el = mount();
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    const upload = async (file: File) => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
      await tick();
    };

    await upload({ text: () => Promise.reject(new Error('locked')) } as unknown as File);
    await upload({ text: async () => '{}' } as unknown as File);

    expect(el.querySelector('.errors')).toBeNull();
  });

  it('disables Validate until the field has text', () => {
    const el = mount();
    const button = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Validate & preview') as HTMLButtonElement;
    const before = button.disabled;
    const box = el.querySelector('textarea') as HTMLTextAreaElement;
    box.value = '{}';
    box.dispatchEvent(new Event('input'));

    expect([before, button.disabled]).toEqual([true, false]);
  });

  it('says nothing is uploaded', () => {
    expect(mount().textContent).toContain('nothing is uploaded');
  });

  it('shows the brief on request', () => {
    expect(mount().querySelector('details.brief pre')!.textContent).toBe(buildAiBrief());
  });
});

describe('pause steps in the brief', () => {
  it('describes the pause action and its rule', () => {
    const brief = buildAiBrief();

    expect(fieldNotes.step.action).toContain('`pause`');
    expect(brief).toContain('A `pause` step has only `action` and an optional `timer`');
  });

  it('a pause step written as the brief says validates', () => {
    const p = { ...structuredClone(minimalExample), steps: [minimalExample.steps[0], { action: 'pause' }, minimalExample.steps[1]] };

    expect(validatePreset(p).ok).toBe(true);
  });
});
