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
        success: <CircleCheckIcon className="size-4 text-status-success" />,
        info: <InfoIcon className="size-4 text-status-info" />,
        warning: <TriangleAlertIcon className="size-4 text-status-warning" />,
        error: <OctagonXIcon className="size-4 text-status-danger" />,
        loading: <SparkSpinner size={16} />,
      }}
      style={
        {
          '--normal-bg': 'var(--surface)',
          '--normal-text': 'var(--ink)',
          '--normal-border': 'var(--border-subtle)',
          '--border-radius': 'var(--radius-card)',
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            'cn-toast rounded-card border border-border-subtle bg-surface text-ink shadow-2 animate-in fade-in-0 zoom-in-95 duration-(--motion-hover) motion-reduce:animate-none',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
