import { describe, expect, it } from 'vitest';
import { builtinPresets } from '../src/builtins';
import { expandSteps } from '../src/turns';

describe('turn baseline', () => {
  it.each(builtinPresets.map((p) => [p.id, p.preset] as const))('builtin %s expands to the recorded turns', (_, preset) => {
    expect(expandSteps(preset.steps)).toMatchSnapshot();
  });
});
