import { Component, type ReactNode } from 'react';
import { Button } from './ui/button';
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="auth-page">
        <section className="panel auth-card">
          <h1>Let’s try that again.</h1>
          <p className="muted">
            The workspace could not be displayed. Reload to reconnect and fetch the latest version.
          </p>
          <Button onClick={() => window.location.reload()}>Reload workspace</Button>
        </section>
      </main>
    ) : (
      this.props.children
    );
  }
}
