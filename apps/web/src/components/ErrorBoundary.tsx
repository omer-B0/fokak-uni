import { Component, type ErrorInfo, type ReactNode } from 'react';
import ErrorState from './ui/ErrorState';
import { reportError } from '../lib/errorReporting';

// Wraps the whole app in main.tsx, deliberately outside LanguageProvider —
// if a provider itself throws during render, only a boundary above it
// catches that. That means this can't call useLanguage()/t() for its
// fallback text (the context it needs might be exactly what's broken), so
// the fallback copy below is hardcoded bilingual plain text rather than
// routed through i18n, on purpose.
export default class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, { source: 'react-error-boundary', componentStack: info.componentStack });
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-fokak-cream px-4">
          <ErrorState
            message={
              <>
                Something went wrong. Please refresh the page.
                <br />
                حدث خطأ ما. يرجى تحديث الصفحة.
              </>
            }
            onRetry={() => window.location.reload()}
            retryLabel="Refresh / تحديث"
          />
        </div>
      );
    }

    return this.props.children;
  }
}
