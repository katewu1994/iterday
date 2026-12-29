import { useT } from '@/i18n/language';
import type { Translate } from '@/i18n/translate';
import { useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';

const drafts = new Set<symbol>();
export function confirmDiscard(t: Translate) {
  return (
    drafts.size === 0 || window.confirm(t('Leave this page and discard your unsaved changes?'))
  );
}

// One guard handles links, workspace changes, programmatic navigation and
// Back/Forward. Signing out also calls confirmDiscard before changing identity.
export function useNavigationGuard() {
  const t = useT();
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      drafts.size > 0 &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (confirmDiscard(t)) blocker.proceed();
    else blocker.reset();
  }, [blocker, t]);
}

export function useUnsavedChanges(dirty: boolean) {
  const [key] = useState(() => Symbol());
  useEffect(() => {
    if (!dirty) return;
    drafts.add(key);
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', unload);
    return () => {
      drafts.delete(key);
      window.removeEventListener('beforeunload', unload);
    };
  }, [dirty, key]);
  // A successful submission can immediately navigate before effect cleanup.
  // Release this form's guard only. Other drafts must remain protected.
  return () => {
    drafts.delete(key);
  };
}
