const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** Commitment for a secret blind pick. firestore.rules recomputes it to accept a reveal, so the format must match there. */
export async function commitOf(itemId: string, salt: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${itemId}:${salt}`))));
}

/** 128 random bits, so the opponent cannot find the item by hashing every option. */
export const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
