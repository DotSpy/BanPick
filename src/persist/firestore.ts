import { doc, getDoc, setDoc, type Firestore } from 'firebase/firestore';
import type { PresetDoc } from './docs';
import type { PresetStore } from './presets';

/**
 * Firestore adapter for PresetStore. Reads and writes one document by id; there are no list queries.
 * `signIn` runs before every access, because the rules only let signed-in users read or write presets.
 */
export function firestorePresetStore(db: Firestore, signIn: () => Promise<unknown> = async () => {}): PresetStore {
  return {
    async get(id) {
      await signIn();
      const snap = await getDoc(doc(db, 'presets', id));
      return snap.exists() ? (snap.data() as PresetDoc) : null;
    },
    async set(id, data) {
      await signIn();
      await setDoc(doc(db, 'presets', id), data);
    },
  };
}
