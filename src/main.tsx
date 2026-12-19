import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Gate } from './components/Gate.tsx';
import { Crash, Layout } from './components/Layout.tsx';
import { NotFound, Skeleton } from './components/States.tsx';
import { ApiError } from './lib/api.ts';
import { GATE, gateUnlocked } from './lib/gate.ts';
import { Home } from './pages/Home.tsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
      // Retrying cannot fix a wrong address or a missing key.
      retry: (count, e) => count < 2 && !(e instanceof ApiError && (e.status === 400 || e.status === 404 || e.code === 'tmdb_key_missing')),
    },
  },
});

const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => async () => ({ Component: (await load())[name] });
const library = () => import('./pages/Library.tsx');
const watch = () => import('./pages/Watch.tsx');

const router = createBrowserRouter([
  {
    Component: Layout,
    ErrorBoundary: Crash,
    HydrateFallback: Skeleton,
    children: [
      { index: true, Component: Home },
      ...(['free', 'movie', 'tv', 'anime'] as const).map((kind) => ({ path: kind, lazy: page(() => import('./pages/Browse.tsx'), 'Browse') })),
      { path: 'title/:kind/:id', lazy: page(() => import('./pages/Title.tsx'), 'TitlePage') },
      { path: 'search', lazy: page(() => import('./pages/Search.tsx'), 'Search') },
      { path: 'list', lazy: page(library, 'MyList') },
      { path: 'history', lazy: page(library, 'HistoryPage') },
      { path: 'calendar', lazy: page(() => import('./pages/Calendar.tsx'), 'Calendar') },
      { path: 'trailers', lazy: page(() => import('./pages/Trailers.tsx'), 'Trailers') },
      { path: 'settings', lazy: page(() => import('./pages/Settings.tsx'), 'Settings') },
      { path: 'embed-builder', lazy: page(() => import('./pages/EmbedBuilder.tsx'), 'EmbedBuilder') },
      { path: '*', Component: NotFound },
    ],
  },
  { path: 'watch/:kind/:id/:season?/:episode?', ErrorBoundary: Crash, HydrateFallback: Skeleton, lazy: page(watch, 'Watch') },
  { path: 'embed/:kind/:id/:season?/:episode?', ErrorBoundary: Crash, HydrateFallback: Skeleton, lazy: page(watch, 'Embed') },
]);

/** Nothing above the gate mounts until the password matches. */
function Root() {
  const [unlocked, setUnlocked] = useState(() => !GATE || gateUnlocked());
  if (!GATE || unlocked) return <RouterProvider router={router} />;
  return <Gate config={GATE} onUnlock={() => setUnlocked(true)} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}><Root /></QueryClientProvider>
  </StrictMode>,
);
