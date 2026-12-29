import type { Timestamp } from 'firebase/firestore';
import { z } from 'zod';

export interface Profile {
  username: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  lastOperationId: string;
}

// Keep the local part exactly as Google supplied it, including dots and +tags.
export function defaultUsername(email: string | null, uid: string) {
  const address = email?.trim();
  const at = address?.indexOf('@') ?? -1;
  return address && at > 0 && at < address.length - 1 ? address.slice(0, at) : uid;
}

export const username = z
  .string()
  .trim()
  .regex(
    /^[^\p{Z}\p{C}](?:[^\p{Cc}\p{Zl}\p{Zp}]*[^\p{Z}\p{C}])?$/u,
    'Enter a visible, single-line username.',
  )
  .refine((value) => [...value].length <= 80, 'Use up to 80 characters.');
