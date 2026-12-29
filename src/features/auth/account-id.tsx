import { useT } from '@/i18n/language';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function AccountId({ uid }: { uid: string }) {
  const t = useT();
  const [feedback, setFeedback] = useState('');
  return (
    <div className="account-id">
      <code className="uid-display">{uid}</code>
      <Button
        variant="outline"
        size="sm"
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(uid);
            setFeedback('Copied');
          } catch {
            setFeedback('Select the ID above and copy it manually.');
          }
        }}
      >
        {feedback === 'Copied' ? <Check /> : <Copy />} {t('Copy account ID')}
      </Button>
      <span className="muted text-xs" role="status">
        {t.message(feedback)}
      </span>
    </div>
  );
}
