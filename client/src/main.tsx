import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import './index.css';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { Providers } from './providers';
import { router } from './router';
import { LUMEX_EASE, MOTION_DURATION } from './lib/motion';

// Publish the same timing contracts to CSS primitives and React motion.
for (const [name, seconds] of Object.entries(MOTION_DURATION)) {
  document.documentElement.style.setProperty(`--motion-${name}`, `${seconds * 1000}ms`);
}
document.documentElement.style.setProperty('--motion-ease', `cubic-bezier(${LUMEX_EASE.join(',')})`);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </ErrorBoundary>
  </StrictMode>,
);
