import { useEffect, type ReactNode } from 'react';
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

  let content: ReactNode;
  if (route === '/') content = <Landing />;
  else if (route === '/privacy') content = <Privacy />;
  else if (route.startsWith('/app')) {
    if (status === 'booting') content = <BootScreen />;
    else if (status === 'empty' || status === 'locked') content = <Setup />;
    else if (!data.profile || !data.settings.onboarded) content = <Onboarding />;
    else {
      let page = <Dashboard />;
      if (route === '/app/map') page = <CycleMap />;
      else if (route === '/app/forecast') page = <Forecast />;
      else if (route === '/app/log') page = <DataLog />;
      else if (route === '/app/cycles') page = <Cycles />;
      else if (route === '/app/report') page = <Report />;
      else if (route === '/app/settings') page = <Settings />;
      else if (route !== '/app') page = <NotFound />;
      content = <AppLayout route={route}>{page}</AppLayout>;
    }
  } else content = <NotFound />;

  return (
    <>
      {content}
      <a
        className="family-link"
        href="https://erdalbirinci.github.io/SokeriLabs/"
        aria-label="Sokeri Labs home"
      >
        <span aria-hidden="true">←</span> Sokeri Labs
      </a>
    </>
  );
}
