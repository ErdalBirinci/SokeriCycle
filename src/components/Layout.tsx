import { useEffect, useState, type ReactNode } from 'react';
import { Logo } from './Logo';
import { Icon, type IconName } from './Icons';
import { Link, navigate } from '../lib/router';
import { useSession } from '../lib/store';
import { MedicalDisclaimer } from './ui';
import { PHASE_LABEL } from '../lib/dates';
import { computeCorrelation } from '../lib/engine';
import { cycleDayToday, phaseForCycleDay } from '../lib/cycle';

const NAV: { path: string; label: string; icon: IconName }[] = [
  { path: '/app', label: 'Today', icon: 'pulse' },
  { path: '/app/map', label: 'Cycle map', icon: 'map' },
  { path: '/app/forecast', label: 'Forecast', icon: 'bell' },
  { path: '/app/log', label: 'Data log', icon: 'import' },
  { path: '/app/cycles', label: 'Cycles', icon: 'calendar' },
  { path: '/app/report', label: 'Clinician report', icon: 'document' },
  { path: '/app/settings', label: 'Settings', icon: 'settings' },
];

function isActive(route: string, path: string): boolean {
  if (path === '/app') return route === '/app';
  return route === path || route.startsWith(`${path}/`);
}

export function AppLayout({ route, children }: { route: string; children: ReactNode }) {
  const { data, lock, demoMode, endDemo } = useSession();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    setDrawer(false);
  }, [route]);

  const map = computeCorrelation(data);
  const day = cycleDayToday(map.cycles);
  const phase = day && data.profile
    ? phaseForCycleDay(day, data.profile.cycleLength, data.profile.periodLength, data.profile.lutealLength)
    : null;

  const currentLabel = NAV.find((item) => isActive(route, item.path))?.label ?? 'SokeriCycle';

  const nav = (
    <>
      <div className="sidebar__brand">
        <Link to="/" ariaLabel="SokeriCycle home">
          <Logo size={30} />
        </Link>
      </div>
      <div className="sidebar__context">
        <span className="sidebar__context-label">Cycle day</span>
        <span className="sidebar__context-value">
          {day ?? '—'}
          {phase && <em>{PHASE_LABEL[phase]}</em>}
        </span>
      </div>
      <nav className="sidebar__nav" aria-label="App sections">
        {NAV.map((item) => (
          <Link
            key={item.path}
            to={item.path}
            className={`nav-item ${isActive(route, item.path) ? 'is-active' : ''}`}
            ariaLabel={item.label}
            ariaCurrent={isActive(route, item.path) ? 'page' : undefined}
          >
            <Icon name={item.icon} size={18} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
      <div className="sidebar__foot">
        <div className="vault-chip">
          <Icon name="lock" size={15} />
          <div>
            <strong>Vault sealed</strong>
            <span>AES-256-GCM · local only</span>
          </div>
        </div>
        <button type="button" className="btn btn--outline btn--sm btn--block" onClick={lock}>
          <Icon name="lock" size={15} />
          <span>Lock now</span>
        </button>
        <p className="sidebar__auto">Auto-lock after {data.settings.autoLockMinutes} min idle</p>
      </div>
    </>
  );

  return (
    <div className="app-shell">
      <a href="#app-main" className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar">{nav}</aside>

      <header className="app-topbar">
        <Link to="/app" ariaLabel="SokeriCycle dashboard">
          <Logo size={26} />
        </Link>
        <span className="app-topbar__page">{currentLabel}</span>
        <div className="app-topbar__actions">
          <button type="button" className="icon-btn" onClick={lock} aria-label="Lock vault">
            <Icon name="lock" size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
            aria-expanded={drawer}
          >
            <Icon name="menu" size={20} />
          </button>
        </div>
      </header>

      {drawer && (
        <div className="drawer" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="drawer__backdrop" onClick={() => setDrawer(false)} />
          <div className="drawer__panel">
            <button type="button" className="icon-btn drawer__close" onClick={() => setDrawer(false)} aria-label="Close navigation">
              <Icon name="close" size={20} />
            </button>
            {nav}
          </div>
        </div>
      )}

      <main className="app-main" id="app-main" tabIndex={-1}>
        {demoMode && (
          <div className="app-banner app-banner--demo">
            <span>Demo data · nothing here is saved.</span>
            <button type="button" onClick={endDemo}>
              Create a vault
            </button>
          </div>
        )}
        {!data.settings.onboarded && (
          <div className="app-banner">
            <span>Profile setup is incomplete.</span>
            <button type="button" onClick={() => navigate('/app/onboarding')}>
              Finish setup
            </button>
          </div>
        )}
        {children}
        <footer className="app-foot">
          <MedicalDisclaimer />
          <div className="app-foot__meta">
            <span>SokeriCycle 1.1 · local-first</span>
            <Link to="/privacy">Privacy</Link>
            <a href="https://github.com/ErdalBirinci/SokeriCycle" target="_blank" rel="noreferrer">
              Source
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}
