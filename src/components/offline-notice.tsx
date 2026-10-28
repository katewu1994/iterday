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
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  return online ? null : (
    <div className="offline-notice" role="status">
      <WifiOff size={16} />
      Offline. You’re viewing the last received data. Reconnect to save changes.
    </div>
  );
}
