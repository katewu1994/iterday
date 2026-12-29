import { useState } from 'react';
import type { Profile } from '@/domain/profile';
import { profileRef } from './profile';
import type { Repository } from './repository';
import { useServerDocument } from './use-server-document';

// The workspace shell and the editor share one committed snapshot.
export function useProfile(repo: Repository) {
  const [attempt, setAttempt] = useState(0);
  const { ready, error, value } = useServerDocument<Profile>(
    profileRef(repo.db, repo.uid),
    attempt,
  );
  const { defaultName } = repo;
  return {
    value,
    defaultName,
    username: ready && !error ? (value?.username ?? defaultName) : null,
    error,
    retry: () => setAttempt((n) => n + 1),
  };
}
