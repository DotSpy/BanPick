import { describe, expect, it } from 'vitest';
import { lineFinder, syntaxErrorLine } from '../src/json-line';
import { parsePresetJson } from '../src/schema';

const lineOfPath = (text: string, path: string) => lineFinder(text)?.(path) ?? null;

const preset = JSON.stringify({ name: 'x', pools: { 'heroes.eu': { items: [{ id: 'a' }] } }, steps: [{ team: 'A', count: 0 }, { team: 'B' }] }, null, 2);
const lineOf = (needle: string) => preset.split('\n').findIndex((l) => l.includes(needle)) + 1;

describe('lineFinder', () => {
  it('finds the line of a nested field', () => {
    expect(lineOfPath(preset, 'steps[0].count')).toBe(lineOf('"count": 0'));
  });

  it('falls back to the nearest parent when the field is missing', () => {
    expect(lineOfPath(preset, 'steps[1].pool')).toBe(lineOf('"team": "B"') - 1);
  });

  it('matches keys that contain dots', () => {
    expect(lineOfPath(preset, 'pools.heroes.eu.items[0].id')).toBe(lineOf('"id": "a"'));
  });

  it('puts a root error on the first line', () => {
    expect(lineOfPath(preset, '')).toBe(1);
  });

  it('gives no line for text that does not parse', () => {
    expect(lineOfPath('{ "a": ', 'a')).toBeNull();
  });
});

describe('syntaxErrorLine', () => {
  it('finds a doubled comma', () => {
    expect(syntaxErrorLine('{\n  "a": 1,,\n  "b": 2\n}')).toBe(2);
  });

  it('finds a missing comma between fields', () => {
    expect(syntaxErrorLine('{\n  "name": "x"\n  "steps": []\n}')).toBe(3);
  });

  it('finds a trailing comma', () => {
    expect(syntaxErrorLine('{\n  "a": 1,\n}')).toBe(3);
  });

  it('puts truncated input on its last line', () => {
    expect(syntaxErrorLine('{\n  "a": [1,')).toBe(2);
  });

  it('finds text after the value', () => {
    expect(syntaxErrorLine('{}\n\nx')).toBe(3);
  });

  it('gives no line for valid JSON', () => {
    expect(syntaxErrorLine(preset)).toBeNull();
  });
});

describe('parsePresetJson', () => {
  it('puts a line number on a syntax error', () => {
    const r = parsePresetJson('{\n"a": x');
    expect(r.ok ? [] : r.errors.map((e) => e.line)).toEqual([2]);
  });

  it('puts a line number on a schema error', () => {
    const r = parsePresetJson('{\n  "name": "x",\n  "steps": [\n    { "count": 0 }\n  ]\n}');
    const count = r.ok ? undefined : r.errors.find((e) => e.path === 'steps[0].count');
    expect(count?.line).toBe(4);
  });

  it('gives no line to an error about the whole preset', () => {
    const r = parsePresetJson('[\n  1\n]');
    expect(r.ok ? [] : r.errors.map((e) => [e.path, e.line])).toEqual([['', undefined]]);
  });
});
