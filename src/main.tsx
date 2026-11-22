import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import CssBaseline from '@mui/material/CssBaseline';
import GlobalStyles from '@mui/material/GlobalStyles';
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';
import { App } from './app/App';
import { theme } from './app/theme';
import { ErrorBoundary } from './components/error-boundary';
import './lib/icons';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* MUI styles go into `@layer mui`. Emotion prepends its styles to <head>, so the
        layer order must be declared here, before any MUI style is inserted. */}
    <StyledEngineProvider enableCssLayer>
      <GlobalStyles styles="@layer reset, mui, app;" />
      <ThemeProvider theme={theme}>
        <CssBaseline enableColorScheme />
        <ErrorBoundary>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </ErrorBoundary>
      </ThemeProvider>
    </StyledEngineProvider>
  </React.StrictMode>,
);
