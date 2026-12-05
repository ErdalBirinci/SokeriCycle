import { useEffect } from 'react';
import { Landing } from './pages/Landing';
import { Privacy } from './pages/Privacy';
import { Setup } from './pages/Setup';
import { Onboarding } from './pages/Onboarding';
import { Dashboard } from './pages/Dashboard';
import { CycleMap } from './pages/CycleMap';
import { Forecast } from './pages/Forecast';
import { DataLog } from './pages/DataLog';
import { Cycles } from './pages/Cycles';
import { Report } from './pages/Report';
import { Settings } from './pages/Settings';
import { AppLayout } from './components/Layout';
import { Logo } from './components/Logo';
import { useRoute, Link } from './lib/router';
import { useSession } from './lib/store';

function BootScreen() {
  return (
    <div className="boot">
      <Logo size={40} />
      <div className="boot__bar"><span /></div>
      <p>Opening the encrypted vault…</p>
    </div>
  );
}

function NotFound() {
  return (
    <div className="not-found">
      <Logo size={32} />
      <span className="eyebrow">404</span>
      <h1>This page is not part of the map.</h1>
      <p>The link may be old, or the analysis page may not exist.</p>
      <Link to="/" className="btn btn--primary">
        Back to SokeriCycle
      </Link>
    </div>
  );
}

export function App() {
  const route = useRoute();
  const { status, data } = useSession();

  useEffect(() => {
    document.documentElement.dataset.scale = data.settings.uiScale;
  }, [data.settings.uiScale]);

  if (route === '/') return <Landing />;
  if (route === '/privacy') return <Privacy />;

  if (route.startsWith('/app')) {
    if (status === 'booting') return <BootScreen />;
    if (status === 'empty' || status === 'locked') return <Setup />;

    if (!data.profile || !data.settings.onboarded) return <Onboarding />;

    let page = <Dashboard />;
    if (route === '/app/map') page = <CycleMap />;
    else if (route === '/app/forecast') page = <Forecast />;
    else if (route === '/app/log') page = <DataLog />;
    else if (route === '/app/cycles') page = <Cycles />;
    else if (route === '/app/report') page = <Report />;
    else if (route === '/app/settings') page = <Settings />;
    else if (route !== '/app') page = <NotFound />;

    return <AppLayout route={route}>{page}</AppLayout>;
  }

  return <NotFound />;
}
