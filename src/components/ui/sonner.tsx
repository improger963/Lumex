import type { CSSProperties } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
} from 'lucide-react';
import { SparkSpinner } from '../common/SparkSpinner';

const Toaster = ({ theme = 'light', ...props }: ToasterProps) => {
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-lumex-success" />,
        info: <InfoIcon className="size-4 text-lumex-info" />,
        warning: <TriangleAlertIcon className="size-4 text-lumex-warning" />,
        error: <OctagonXIcon className="size-4 text-lumex-error" />,
        loading: <SparkSpinner size={16} />,
      }}
      style={
        {
          '--normal-bg': 'var(--card)',
          '--normal-text': 'var(--lumex-graphite)',
          '--normal-border': 'var(--lumex-mist)',
          '--border-radius': 'var(--radius-md)',
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            'cn-toast border border-lumex-mist bg-card text-lumex-graphite shadow-card animate-in fade-in-0 zoom-in-95 duration-200',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
