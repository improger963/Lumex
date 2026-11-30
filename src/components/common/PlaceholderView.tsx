import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Skeleton } from '../ui/skeleton';

type PlaceholderViewProps = {
  title: string;
  routeLabel?: string;
  children?: ReactNode;
};

export function PlaceholderView({
  title,
  routeLabel,
  children,
}: PlaceholderViewProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="border-b border-lumex-mist">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="font-heading text-h3 text-lumex-graphite">
              {title}
            </CardTitle>
            {routeLabel && (
              <span className="font-mono text-caption text-lumex-stone">
                {routeLabel}
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-small text-lumex-stone">
            {t('common.comingSoonPhase')}
          </p>
          {children ?? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((item) => (
                <div
                  key={item}
                  className="rounded-md border border-lumex-mist bg-lumex-white p-4 space-y-3"
                >
                  <Skeleton className="h-32 w-full rounded-sm" />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
