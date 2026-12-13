import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AdminPage } from './pages/AdminPage';
import { TripPage, type TripTab } from './pages/TripPage';

const VALID_TABS = new Set<TripTab>([
  'stays',
  'flights',
  'details',
  'carpool',
  'activities',
  'meals',
  'packing',
  'expenses',
  'beds',
]);

function parseRoute(
  pathname: string,
): { kind: 'admin' } | { kind: 'trip'; slug: string; tab: TripTab | null } {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0 || segments[0]!.toLowerCase() === 'admin') {
    return { kind: 'admin' };
  }
  const slug = decodeURIComponent(segments[0]!).toLowerCase();
  const maybeTab = segments[1] as TripTab | undefined;
  const tab: TripTab | null = maybeTab && VALID_TABS.has(maybeTab) ? maybeTab : null;
  return { kind: 'trip', slug, tab };
}

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (to: string) => {
    if (to === window.location.pathname) return;
    window.history.pushState({}, '', to);
    setPathname(to);
  };

  const route = parseRoute(pathname);
  if (route.kind === 'admin') {
    return <AdminPage navigate={navigate} />;
  }
  return <TripPage slug={route.slug} activeTab={route.tab} navigate={navigate} />;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
