import { useT } from '@/i18n/language';
import { useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';
function subscribe(change: () => void) {
  window.addEventListener('online', change);
  window.addEventListener('offline', change);
  return () => {
    window.removeEventListener('online', change);
    window.removeEventListener('offline', change);
  };
}
export function OfflineNotice() {
  const t = useT();
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  return online ? null : (
    <div className="offline-notice" role="status">
      <WifiOff size={16} />
      {t('Offline. You’re viewing the last received data. Reconnect to save changes.')}
    </div>
  );
}
