import { deleteField, doc, onSnapshot, runTransaction, Timestamp, type Firestore } from 'firebase/firestore';
import { DRAFT_TTL_MS, type DraftDoc } from '../persist/docs';
import type { DraftStore } from './room';

/** Firestore adapter for DraftStore: one document per draft at drafts/{id}. */
export function firestoreDraftStore(db: Firestore): DraftStore {
  const ref = (id: string) => doc(db, 'drafts', id);
  return {
    create: (id, data) =>
      runTransaction(db, async (tx) => {
        // TTL policies need a Timestamp field, and rules keep it unchanged after creation
        if (!(await tx.get(ref(id))).exists()) tx.set(ref(id), { ...data, expireAt: Timestamp.fromMillis(data.updatedAt + DRAFT_TTL_MS) });
      }),
    subscribe: (id, onDoc, onError) =>
      onSnapshot(ref(id), (snap) => onDoc(snap.exists() ? (snap.data() as DraftDoc) : null), onError),
    transact: (id, change) =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref(id));
        const next = change(snap.exists() ? (snap.data() as DraftDoc) : null);
        // update keeps fields the new document leaves out, so a dropped coin flip has to be deleted explicitly
        if (next) tx.update(ref(id), { ...next, ...(snap.data()?.flip && !next.flip ? { flip: deleteField() } : {}) });
      }),
  };
}
