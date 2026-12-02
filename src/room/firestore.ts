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
        const current = snap.exists() ? (snap.data() as DraftDoc & { expireAt?: unknown }) : null;
        const next = change(current);
        if (!next) return;
        // update keeps fields the new document leaves out, so those are deleted; expireAt is set once at creation
        const dropped = Object.keys(current ?? {}).filter((k) => k !== 'expireAt' && !(k in next));
        tx.update(ref(id), { ...next, ...Object.fromEntries(dropped.map((k) => [k, deleteField()])) });
      }),
  };
}
