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
        className="flex min-h-screen flex-col items-center justify-center bg-lumex-white px-4 py-12 text-center text-lumex-graphite"
      >
        <div className="w-full max-w-md space-y-6 rounded-xl border border-lumex-mist bg-white p-8 shadow-card">
          <div className="flex justify-center">
            <Logo size="md" />
          </div>

          <div className="mx-auto flex size-14 items-center justify-center rounded-pill bg-lumex-error/10 text-lumex-error">
            <AlertTriangle className="size-7" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h1 className="font-heading text-2xl font-bold text-lumex-graphite">
              {title}
            </h1>
            <p className="text-small text-lumex-stone">{description}</p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Button type="button" onClick={this.handleReload}>
              <RotateCcw className="size-4" aria-hidden="true" />
              <span>{retryLabel}</span>
            </Button>
            <Button
              variant="outline"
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
