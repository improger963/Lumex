import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import i18n from '../../lib/i18n';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';

type Props = {
  children: ReactNode;
  resetKey?: string;
};

type State = {
  hasError: boolean;
  errorMessage?: string;
};

export class AdminErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: undefined });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error('[AdminErrorBoundary]', error, info);
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: undefined });
  };

  render() {
    if (this.state.hasError) {
      return (
        <Card className="mx-auto my-8 max-w-lg rounded-card border border-status-danger/30 bg-surface shadow-1">
          <CardContent className="flex flex-col items-center gap-4 p-6 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-status-danger/10 text-lumex-error-text">
              <AlertTriangle className="size-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="font-heading text-lg font-bold text-ink">
                {i18n.t('admin.perfection.errorBoundaryTitle')}
              </h2>
              <p className="text-small text-ink-muted">
                {i18n.t('admin.perfection.errorBoundaryDesc')}
              </p>
              {this.state.errorMessage && (
                <p className="pt-1 font-mono text-caption text-ink-subtle">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <Button type="button" onClick={this.handleReset}>
              <RotateCcw className="size-4" aria-hidden="true" />
              <span>{i18n.t('common.retry')}</span>
            </Button>
          </CardContent>
        </Card>
      );
    }
    return this.props.children;
  }
}
