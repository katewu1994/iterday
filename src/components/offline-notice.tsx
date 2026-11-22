import { useSyncExternalStore } from 'react';
import Alert from '@mui/material/Alert';
import { faPlugCircleXmark } from '@fortawesome/free-solid-svg-icons';
import { Icon } from './icon';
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
    <Alert
      className="offline-notice"
      severity="info"
      role="status"
      icon={<Icon icon={faPlugCircleXmark} />}
    >
      Offline. You’re viewing the last received data. Reconnect to save changes.
    </Alert>
  );
}
