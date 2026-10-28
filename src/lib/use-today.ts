import { useEffect, useState } from 'react';
import { todayKey } from '@/domain/dates';
export function useToday() {
  const [key, setKey] = useState(todayKey);
  useEffect(() => {
    const update = () => setKey(todayKey());
    const timer = setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return key;
}
