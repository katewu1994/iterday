import React from 'react';
import { LanguagePicker, LanguageProvider, useT } from './i18n/language';
import { initialLanguage } from './i18n/preference';
import { en, loadJapanese } from './i18n/translate';
import ReactDOM from 'react-dom/client';
import { useNavigationGuard } from './lib/use-unsaved-changes';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { App } from './app/App';
import { ErrorBoundary } from './components/error-boundary';
import './styles.css';
import './features/workspaces/workspaces.css';

function Root() {
  useNavigationGuard();
  return <App />;
}
function PageError() {
  const t = useT();
  return (
    <main className="auth-page">
      <p role="alert">
        {t('This page could not be displayed.')}{' '}
        <a className="text-link" href="/dashboard">
          {t('Return to Personal')}
        </a>
      </p>
      <LanguagePicker />
    </main>
  );
}
const language = initialLanguage() === 'ja' ? loadJapanese() : en;
const router = createBrowserRouter([
  {
    path: '*',
    element: <Root />,
    errorElement: <PageError />,
  },
]);
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider initial={language}>
      <ErrorBoundary>
        <RouterProvider router={router} />
      </ErrorBoundary>
    </LanguageProvider>
  </React.StrictMode>,
);
