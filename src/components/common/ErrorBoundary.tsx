import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import i18n from '../../lib/i18n';
import { Logo } from '../layout/Logo';
import { Button } from '../ui/button';

type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
};

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('[LUMEX ErrorBoundary]', error, info);
    }
  }

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = i18n.t('errorBoundary.title');
    const description = i18n.t('errorBoundary.description');
    const retryLabel = i18n.t('errorBoundary.retry');
    const homeLabel = i18n.t('errorBoundary.home');

    return (
      <div
        role="alert"
        className="flex min-h-screen flex-col items-center justify-center bg-alabaster-50 px-4 py-12 text-center text-ink"
      >
        <div className="w-full max-w-md space-y-6 rounded-lg border border-alabaster-200 bg-alabaster-50 p-8 shadow-2">
          <div className="flex justify-center">
            <Logo size="md" />
          </div>

          <div className="mx-auto flex size-14 items-center justify-center rounded-md bg-status-danger/10 text-status-danger">
            <AlertTriangle className="size-7" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h1 className="font-serif text-h3 font-medium text-ink">
              {title}
            </h1>
            <p className="text-small text-ink-muted">{description}</p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Button type="button" onClick={this.handleReload}>
              <RotateCcw className="size-4" aria-hidden="true" />
              <span>{retryLabel}</span>
            </Button>
            <Button
              variant="secondary"
              nativeButton={false}
              render={<a href="/" />}
            >
              <Home className="size-4" aria-hidden="true" />
              <span>{homeLabel}</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
