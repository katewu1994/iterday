import { Component, type ReactNode } from 'react';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import { faArrowsRotate } from '@fortawesome/free-solid-svg-icons';
import { Icon } from './icon';
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="auth-page">
        <Paper component="section" variant="outlined" className="panel auth-card">
          <h1>Let’s try that again.</h1>
          <p className="muted">
            The workspace could not be displayed. Reload to reconnect and fetch the latest version.
          </p>
          <Button
            startIcon={<Icon icon={faArrowsRotate} />}
            onClick={() => window.location.reload()}
          >
            Reload workspace
          </Button>
        </Paper>
      </main>
    ) : (
      this.props.children
    );
  }
}
