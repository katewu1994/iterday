import { useEffect, useState } from 'react';

/** One short-lived confirmation. Failures stay inline next to the affected work. */
export function useToast() {
  const [toast, setToast] = useState<{ text: string; hold: boolean } | null>(null);
  useEffect(() => {
    if (!toast || toast.hold) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  return {
    show: (text: string, hold = false) => setToast(text ? { text, hold } : null),
    element: (
      <p className="toast" role="status">
        {toast?.text}
      </p>
    ),
  };
}
