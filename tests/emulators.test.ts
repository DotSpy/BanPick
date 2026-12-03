import { describe, expect, it } from 'vitest';
import { emulatorHosts } from '../src/emulators';

describe('emulatorHosts', () => {
  it('defaults to the dev emulator ports', () => {
    expect(emulatorHosts({})).toEqual({
      firestore: { host: '127.0.0.1', port: 8080 },
      auth: 'http://127.0.0.1:9099',
    });
  });

  it('honours port overrides', () => {
    expect(
      emulatorHosts({ VITE_FIRESTORE_EMULATOR_PORT: '8180', VITE_AUTH_EMULATOR_PORT: '9199' }),
    ).toEqual({
      firestore: { host: '127.0.0.1', port: 8180 },
      auth: 'http://127.0.0.1:9199',
    });
  });
});
