import { useT } from '@/i18n/language';
import { useMemo } from 'react';
import { documentId, query, where } from 'firebase/firestore';
import { useWorkspace } from '@/data/workspace-context';
import { useQueryUnion } from '@/data/use-query-data';
import { chunks } from '@/data/queries';
import type { Task } from '@/domain/types';
import type { Dependency } from '@/domain/scheduling';
import { ErrorMessage } from '@/components/feedback';

export function DependencyList({ links, title }: { links: Dependency[]; title: string }) {
  const t = useT();
  const { repo } = useWorkspace();
  const queries = useMemo(
    () =>
      chunks([...new Set(links.flatMap((d) => [d.predecessorId, d.successorId]))]).map((ids) =>
        query(repo.collection('tasks'), where(documentId(), 'in', ids)),
      ),
    [links, repo],
  );
  const { items, ready, error } = useQueryUnion<Task>(queries);
  if (!links.length) return null;
  const names = new Map(items.map((t) => [t.id, t.title]));
  return (
    <div className="dependency-list">
      <h3>
        {title} · {links.length}
      </h3>
      {error && (
        <ErrorMessage>
          {t('Task titles are unavailable. Check the IDs before continuing.')}
        </ErrorMessage>
      )}
      {!ready && !error ? (
        <p role="status">{t('Loading dependencies…')}</p>
      ) : (
        <ul>
          {links.map((d) => (
            <li key={d.id}>
              {names.get(d.predecessorId) ?? d.predecessorId} →{' '}
              {names.get(d.successorId) ?? d.successorId}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
