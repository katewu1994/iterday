import { useT, LanguagePicker } from '@/i18n/language';
import { Component, type ReactNode } from 'react';
import { Button } from './ui/button';
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <WorkspaceError /> : this.props.children;
  }
}

function WorkspaceError() {
  const t = useT();
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>{t('Let’s try that again.')}</h1>
        <p className="muted">
          {t(
            'The workspace could not be displayed. Reload to reconnect and fetch the latest version.',
          )}
        </p>
        <Button onClick={() => window.location.reload()}>{t('Reload workspace')}</Button>
      </section>
      <LanguagePicker />
    </main>
  );
}
