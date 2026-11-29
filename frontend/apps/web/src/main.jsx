import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { createQueryClient } from '@/queries';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import { applyTheme, readStoredTheme } from '@/lib/theme';
import { startI18n } from '@/lib/i18n';
import { startRealtime } from '@/lib/realtime';
import './styles/index.css';

// Apply the stored theme before first paint to avoid a flash of the default.
applyTheme(readStoredTheme());
// A returning player's language, before the first render (`lib/i18n.js`).
startI18n();
// The user socket's SYNC_STATE answers the startup reads, before the first one is asked (`lib/realtime.js`).
startRealtime();

/**
 * One client for the life of the page, created OUTSIDE the render.
 *
 * Created inside it, StrictMode's double render would build two — and the
 * second would throw away the first's cache on every remount, so nothing would
 * ever be served warm and every navigation would refetch.
 */
const queryClient = createQueryClient();

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* The outer boundary, for what the routed one cannot reach: the
          auth screens, which render outside `Layout`, and `AuthProvider`
          and the router themselves. It is not re-keyed on the route
          because it sits ABOVE the router — there is no location to read
          up here — so a catch at this level is caught until a reload.
          That is the right trade for the thing it guards: if the router
          or the session provider threw, navigation is what is broken. */}
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
// The admin's loading picture (index.html #start-up), if any, goes once the app has painted.
requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('start-up')?.remove()));
