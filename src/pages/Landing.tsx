import { Logo } from '../components/Logo';
import { Icon } from '../components/Icons';
import { Link, navigate } from '../lib/router';
import { useSession } from '../lib/store';
import type { DayMetric } from '../lib/engine';
import type { Phase } from '../lib/types';
import { PHASE_COLOR, PHASE_LABEL } from '../lib/dates';

const SYMBOLS = [0.01, -0.02, 0.02, 0.0, 0.03, 0.01, -0.02, 0.02, 0.04, 0.02, 0.05, 0.03, -0.01, 0.04, 0.02, 0.0, -0.02, 0.02, 0.05, 0.08, 0.14, 0.21, 0.27, 0.31, 0.29, 0.24, 0.18, 0.12];

function phaseOf(day: number): Phase {
  if (day <= 5) return 'menstrual';
  if (day <= 12) return 'follicular';
  if (day <= 15) return 'ovulation';
  return 'luteal';
}

const SHOWCASE_DAYS: DayMetric[] = SYMBOLS.map((signal, index) => {
  const day = index + 1;
  const phase = phaseOf(day);
  const meanGlucose = 116 + signal * 52 + Math.sin(day / 3) * 3;
  const total = 22.1 * (1 + signal);
  return {
    cycleDay: day,
    phase,
    daysObserved: 4,
    meanGlucose,
    glucoseDelta: meanGlucose - 117,
    tir: Math.max(45, 78 - signal * 55),
    basalUnits: total * 0.62,
    bolusUnits: total * 0.38,
    totalUnits: total,
    index: signal,
    glucoseIndex: signal,
    signal,
    smoothed: signal,
    score: Math.round(50 + signal * 120),
  };
});

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function ShowcaseMap({ compact = false }: { compact?: boolean }) {
  const W = compact ? 520 : 900;
  const H = compact ? 196 : 300;
  const pad = { top: compact ? 24 : 30, right: compact ? 14 : 20, bottom: compact ? 28 : 38, left: compact ? 34 : 44 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const maxValue = 0.4;
  const y = (value: number) => pad.top + plotH - (Math.max(0, value) / maxValue) * plotH;
  const barWidth = plotW / 28;
  const gradientId = compact ? 'landingBarCompact' : 'landingBar';

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="showcase-map"
      role="img"
      aria-label="Insulin need rises across luteal cycle days"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8A3555" />
          <stop offset="100%" stopColor="#B06E86" />
        </linearGradient>
      </defs>
      {(['menstrual', 'follicular', 'ovulation', 'luteal'] as Phase[]).map((phase) => {
        const days = SHOWCASE_DAYS.filter((day) => day.phase === phase);
        const start = days[0].cycleDay - 1;
        const end = days[days.length - 1].cycleDay;
        return (
          <g key={phase}>
            <rect
              x={pad.left + start * barWidth}
              y={pad.top}
              width={(end - start) * barWidth}
              height={plotH}
              fill={PHASE_COLOR[phase]}
              opacity="0.06"
              rx="3"
            />
            {!compact && (
              <text
                x={pad.left + ((start + end) / 2) * barWidth}
                y={pad.top - 10}
                textAnchor="middle"
                fontSize="9.5"
                letterSpacing="1.6"
                fill="#8A8F99"
              >
                {PHASE_LABEL[phase].toUpperCase()}
              </text>
            )}
          </g>
        );
      })}

      {[0.15, 0.3].map((tick) => (
        <g key={tick}>
          <line x1={pad.left} x2={W - pad.right} y1={y(tick)} y2={y(tick)} stroke="#EDE8DD" />
          {!compact && (
            <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="9.5" fill="#8A8F99">
              +{Math.round(tick * 100)}%
            </text>
          )}
        </g>
      ))}

      <line
        x1={pad.left}
        x2={W - pad.right}
        y1={y(0.12)}
        y2={y(0.12)}
        stroke="#7A2E4A"
        strokeDasharray="5 5"
        opacity="0.5"
        strokeWidth="1.2"
      />

      {SHOWCASE_DAYS.map((day) => {
        const signal = day.signal ?? 0;
        const x = pad.left + (day.cycleDay - 1) * barWidth + barWidth * 0.2;
        const width = barWidth * 0.6;
        const height = Math.max(2, y(0) - y(signal));
        const elevated = signal >= 0.12;
        return (
          <g key={day.cycleDay}>
            <rect
              x={x}
              y={y(signal)}
              width={width}
              height={height}
              rx={compact ? 2 : 3}
              fill={elevated ? `url(#${gradientId})` : '#DED7C8'}
            />
            {!compact && day.cycleDay % 7 === 0 && (
              <text
                x={pad.left + (day.cycleDay - 0.5) * barWidth}
                y={H - 12}
                textAnchor="middle"
                fontSize="10"
                fill="#8A8F99"
              >
                Day {day.cycleDay}
              </text>
            )}
            {!compact && day.cycleDay === 24 && (
              <g>
                <circle cx={pad.left + (day.cycleDay - 0.5) * barWidth} cy={y(signal) - 18} r="4" fill="#7A2E4A" />
                <text
                  x={pad.left + (day.cycleDay - 0.5) * barWidth}
                  y={y(signal) - 30}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill="#7A2E4A"
                >
                  +31%
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function FlatVsWave() {
  return (
    <svg viewBox="0 0 440 200" className="flat-wave" role="img" aria-label="A flat average compared with a cycle-aware wave">
      <line x1="30" y1="150" x2="410" y2="150" stroke="#E4DDCE" />
      <line x1="30" y1="40" x2="30" y2="150" stroke="#E4DDCE" />
      <path d="M40 110 L400 110" stroke="#B9B1A2" strokeWidth="2" strokeDasharray="6 6" />
      <path
        d="M40 118 C 90 118, 110 112, 150 116 S 220 120, 260 96 S 310 42, 350 48 S 396 92, 400 100"
        fill="none"
        stroke="#7A2E4A"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="338" cy="48" r="4" fill="#7A2E4A" />
      <text x="344" y="40" fontSize="10" fill="#7A2E4A" fontWeight="600">Luteal rise</text>
      <text x="40" y="100" fontSize="9.5" fill="#8A8F99">single daily average</text>
      <text x="30" y="30" fontSize="9.5" fill="#8A8F99">insulin</text>
      <text x="385" y="170" fontSize="9.5" fill="#8A8F99">cycle</text>
      <text x="40" y="180" fontSize="9.5" fill="#8A8F99">day 1</text>
      <text x="360" y="180" fontSize="9.5" fill="#8A8F99">day 28</text>
    </svg>
  );
}

const FAQ = [
  {
    q: 'Does SokeriCycle provide dosing advice?',
    a: 'No. It is an educational correlation tool, not a bolus calculator or a medical device. It quantifies how your insulin use and glucose moved by cycle day, so you and your care team can decide whether a therapy change is warranted.',
  },
  {
    q: 'Which data can I import?',
    a: 'Dexcom Clarity CSV exports, LibreView device CSVs, and any generic file with a timestamp plus a glucose or insulin column. mmol/L values are converted for storage, and duplicate timestamps are ignored.',
  },
  {
    q: 'What if I only have CGM and no insulin logs?',
    a: 'The engine falls back to glucose as its signal and marks the confidence lower. Adding even a few basal entries during the luteal phase usually strengthens the window.',
  },
  {
    q: 'Where is my cycle data stored?',
    a: 'In IndexedDB on this device, encrypted with AES-256-GCM under a key derived from your passphrase. There is no account and no server storing reproductive health data.',
  },
  {
    q: 'What happens if I forget my passphrase?',
    a: 'There is no reset. The passphrase is never stored in plaintext or transmitted, so the encrypted vault cannot be recovered by anyone — including us. Keep a backup and a password-manager entry.',
  },
  {
    q: 'Is this built for people without a cycle?',
    a: 'SokeriCycle now has explicit contexts for a natural cycle, hormonal contraception, perimenopause and irregular cycles such as PCOS. Each one changes what is predicted: ovulation is not projected on hormonal contraception, and perimenopause or irregular cycles are treated as labels rather than reliable forecasts. Pregnancy and postpartum are not modelled.',
  },
];

export function Landing() {
  const { startDemo } = useSession();
  const openDemo = () => {
    startDemo();
    navigate('/app');
  };

  return (
    <div className="landing">
      <header className="landing-nav">
        <Link to="/" className="landing-nav__brand" ariaLabel="SokeriCycle home">
          <Logo size={30} />
        </Link>
        <nav className="landing-nav__links" aria-label="Primary">
          <button type="button" onClick={() => scrollTo('problem')}>The gap</button>
          <button type="button" onClick={() => scrollTo('how')}>How it works</button>
          <button type="button" onClick={() => scrollTo('privacy')}>Privacy</button>
          <button type="button" onClick={() => scrollTo('faq')}>FAQ</button>
          <Link to="/app" className="btn btn--primary btn--sm">
            Open app
          </Link>
        </nav>
        <button type="button" className="landing-nav__mobile" onClick={() => scrollTo('cta')} aria-label="Open the app">
          <Icon name="arrow" size={18} />
        </button>
      </header>

      <main>
        <section className="hero">
          <div className="hero__copy">
            <span className="eyebrow eyebrow--accent">
              <span className="pulse-dot" />
              Local-first · built for type 1 diabetes
            </span>
            <h1>
              Your insulin needs
              <br />
              change with your
              <br />
              <em>cycle.</em>
            </h1>
            <p className="hero__sub">
              SokeriCycle maps your CGM history onto your menstrual cycle, finds the days your basal and bolus
              requirements climb, and warns you before they arrive. Encrypted in your browser. Never uploaded.
            </p>
            <div className="hero__actions">
              <Link to="/app" className="btn btn--primary btn--lg">
                <span>Open SokeriCycle</span>
                <Icon name="arrow" size={17} />
              </Link>
              <button type="button" className="btn btn--ghost btn--lg" onClick={() => scrollTo('how')}>
                See how the engine works
              </button>
              <button type="button" className="btn btn--ghost btn--lg" onClick={openDemo}>
                Explore with demo data
              </button>
            </div>
            <div className="hero__trust">
              <span><Icon name="shield" size={14} /> AES-256-GCM vault</span>
              <span><Icon name="device" size={14} /> IndexedDB only</span>
              <span><Icon name="lock" size={14} /> No account</span>
            </div>
          </div>

          <div className="hero__visual">
            <div className="preview">
              <div className="preview__chrome">
                <span className="preview__dots"><i /><i /><i /></span>
                <span className="preview__url">
                  <Icon name="lock" size={11} />
                  sokericycle · local vault
                </span>
                <span className="preview__badge">encrypted</span>
              </div>
              <div className="preview__body">
                <div className="preview__head">
                  <div>
                    <span className="preview__kicker">Cycle map · 4 cycles analyzed</span>
                    <strong>Insulin need by cycle day</strong>
                  </div>
                  <span className="preview__delta">
                    +31%<em>luteal peak</em>
                  </span>
                </div>
                <ShowcaseMap compact />
                <div className="preview__legend">
                  {(['menstrual', 'follicular', 'ovulation', 'luteal'] as Phase[]).map((phase) => (
                    <span key={phase}>
                      <i style={{ background: PHASE_COLOR[phase] }} />
                      {PHASE_LABEL[phase]}
                    </span>
                  ))}
                </div>
                <div className="preview__foot">
                  <div><span>Follicular baseline</span><strong>22.1 U/day</strong></div>
                  <div><span>Window</span><strong>Day 22–28</strong></div>
                  <div><span>Confidence</span><strong className="is-accent">High</strong></div>
                </div>
              </div>
              <div className="float-card float-card--notify">
                <span className="float-card__icon"><Icon name="bell" size={15} /></span>
                <div>
                  <strong>Window starts in 3 days</strong>
                  <span>Cycle day 22 · +31% expected</span>
                </div>
              </div>
              <div className="float-card float-card--vault">
                <span className="float-card__icon"><Icon name="lock" size={15} /></span>
                <div>
                  <strong>Vault sealed</strong>
                  <span>AES-256-GCM · on this device</span>
                </div>
              </div>
            </div>
            <div className="hero__halo" />
          </div>
        </section>

        <section className="stat-band" aria-label="Key facts">
          <div>
            <strong>20–40%</strong>
            <span>reported rise in luteal insulin requirements in type 1 diabetes</span>
          </div>
          <div>
            <strong>288</strong>
            <span>CGM readings per day, each assigned to a cycle day</span>
          </div>
          <div>
            <strong>0 bytes</strong>
            <span>of reproductive health data uploaded, ever</span>
          </div>
          <div>
            <strong>21 days</strong>
            <span>of forward resistance forecast, generated locally</span>
          </div>
        </section>

        <section className="section" id="problem">
          <div className="section__head">
            <span className="eyebrow">01 — The gap</span>
            <h2 className="display-2">
              A basal rate tuned on day 10 is not the rate you need on day 25.
            </h2>
          </div>
          <div className="problem-grid">
            <div className="problem-copy">
              <p>
                Progesterone rises after ovulation and increases insulin resistance. In type 1 diabetes, studies
                consistently report that insulin requirements climb through the luteal phase — commonly by
                20–40% — then fall again with menstruation.
              </p>
              <p>
                Standard diabetes tools flatten that curve into a single average. A high luteal week looks like
                “bad control”; a low follicular week looks like a basal rate that finally works. Neither is read
                as a cycle signal, because the cycle is not in the model.
              </p>
              <div className="pull-quote">
                <span>“</span>
                <p>
                  The pattern is not random. It is hormonal, recurring, and measurable — if the tool knows what
                  day it is.
                </p>
              </div>
            </div>
            <div className="problem-visual">
              <div className="problem-visual__head">
                <span>Same person · same sensor</span>
                <span className="problem-visual__tag">cycle-blind vs. cycle-aware</span>
              </div>
              <FlatVsWave />
              <div className="problem-visual__foot">
                <span><i className="dot dot--muted" /> flat 30-day average</span>
                <span><i className="dot dot--accent" /> need by cycle day</span>
              </div>
            </div>
          </div>
        </section>

        <section className="section section--cream" id="how">
          <div className="section__head section__head--split">
            <div>
              <span className="eyebrow">02 — The engine</span>
              <h2 className="display-2">Three steps. Your baseline, not a population average.</h2>
            </div>
            <p className="section__lede">
              Every calculation runs in the browser against your own history. The output is a cycle-day map, a
              confidence level, and a forward window.
            </p>
          </div>
          <div className="steps">
            <article className="step">
              <span className="step__num">01</span>
              <div className="step__icon"><Icon name="calendar" size={22} /></div>
              <h3>Assign</h3>
              <p>
                Each 5-minute CGM sample and insulin dose is placed on a cycle day using your period starts and a
                predicted ovulation day.
              </p>
              <span className="step__meta">Timestamp → cycle day → phase</span>
            </article>
            <article className="step">
              <span className="step__num">02</span>
              <div className="step__icon"><Icon name="chart" size={22} /></div>
              <h3>Compare</h3>
              <p>
                The follicular phase becomes your reference. Daily insulin totals and mean glucose are indexed
                against it, then averaged by cycle day across cycles.
              </p>
              <span className="step__meta">A 3-day smoothing pass filters noise</span>
            </article>
            <article className="step">
              <span className="step__num">03</span>
              <div className="step__icon"><Icon name="bell" size={22} /></div>
              <h3>Anticipate</h3>
              <p>
                A sustained run above your threshold becomes a resistance window. The window is projected onto
                the next cycles and scheduled as a local reminder.
              </p>
              <span className="step__meta">Window + uplift + confidence</span>
            </article>
          </div>
          <div className="engine-strip">
            <span className="engine-strip__label">Signal path</span>
            <span>CGM + insulin</span>
            <i />
            <span>Cycle-day bins</span>
            <i />
            <span>Follicular index</span>
            <i />
            <span>Smoothed window</span>
            <i />
            <span className="engine-strip__accent">Forecast</span>
          </div>
        </section>

        <section className="section showcase">
          <div className="section__head section__head--split">
            <div>
              <span className="eyebrow">03 — The map</span>
              <h2 className="display-2">The shape of your cycle, in insulin units.</h2>
            </div>
            <p className="section__lede">
              Bars show mean daily insulin need indexed to your follicular baseline. The dashed line is the
              threshold you control. Phase bands keep the hormonal context visible.
            </p>
          </div>
          <div className="showcase-panel">
            <div className="showcase-panel__head">
              <div>
                <span className="card-kicker">Cycle map</span>
                <strong>Insulin need vs. follicular baseline</strong>
              </div>
              <div className="showcase-panel__chips">
                <span className="chip">4 cycles</span>
                <span className="chip chip--accent">Window day 22–28</span>
                <span className="chip">High confidence</span>
              </div>
            </div>
            <ShowcaseMap />
            <div className="showcase-notes">
              <div>
                <span className="showcase-note__label">Baseline</span>
                <strong>22.1 U / day</strong>
                <p>Your follicular reference, computed from 31 days across four cycles.</p>
              </div>
              <div>
                <span className="showcase-note__label">Window</span>
                <strong>+31% at peak</strong>
                <p>Insulin need rises from cycle day 21, peaking before menstruation.</p>
              </div>
              <div>
                <span className="showcase-note__label">Forecast</span>
                <strong>3 days ahead</strong>
                <p>A local notification precedes the next window, with the expected uplift.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="section forecast-section">
          <div className="forecast-section__copy">
            <span className="eyebrow">04 — Look ahead</span>
            <h2 className="display-2">A warning before the week gets harder.</h2>
            <p>
              The forecast maps your learned window onto the next cycle, then writes it into a local calendar
              and an optional browser notification. No push service, no email, no server deciding when to ping
              you.
            </p>
            <ul className="tick-list">
              <li><Icon name="check" size={16} /> Reminder lead time you choose</li>
              <li><Icon name="check" size={16} /> .ics export for any calendar app</li>
              <li><Icon name="check" size={16} /> Unmeasured windows are labeled, never invented</li>
            </ul>
            <Link to="/app/forecast" className="text-link">
              See the forecast model <Icon name="arrow" size={14} />
            </Link>
          </div>
          <div className="forecast-visual">
            <div className="notify-stack">
              <div className="notify-card">
                <span className="notify-card__icon"><Icon name="bell" size={16} /></span>
                <div>
                  <strong>Resistance window starts tomorrow</strong>
                  <p>Cycle day 22 begins a +31% insulin-need window. Plan a basal review. Not medical advice.</p>
                  <span>2 days ahead · 09:00</span>
                </div>
              </div>
              <div className="notify-card notify-card--muted">
                <span className="notify-card__icon"><Icon name="calendar" size={16} /></span>
                <div>
                  <strong>Window ends with your period</strong>
                  <p>Cycle day 28 · need returns toward the follicular baseline.</p>
                  <span>Local calendar event</span>
                </div>
              </div>
            </div>
            <div className="mini-calendar">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => (
                <span key={`${day}-${index}`} className="mini-calendar__dow">{day}</span>
              ))}
              {Array.from({ length: 28 }, (_, index) => {
                const day = index + 1;
                const level = day >= 22 ? 'high' : day >= 20 ? 'watch' : 'base';
                return (
                  <span key={day} className={`mini-calendar__day mini-calendar__day--${level}`}>
                    {day === 24 ? '●' : ''}
                  </span>
                );
              })}
            </div>
          </div>
        </section>

        <section className="section section--cream privacy-section" id="privacy">
          <div className="privacy-grid">
            <div>
              <span className="eyebrow">05 — Privacy architecture</span>
              <h2 className="display-2">
                The most sensitive data you own should not live on someone else’s server.
              </h2>
              <p className="privacy-lede">
                Reproductive health data combined with glucose and insulin history is unusually identifying.
                SokeriCycle is built so there is nothing to breach: no database, no account, no sync, no
                telemetry.
              </p>
              <ul className="privacy-points">
                <li>
                  <Icon name="fingerprint" size={18} />
                  <div>
                    <strong>One passphrase, one local key</strong>
                    <p>310,000 PBKDF2-SHA256 iterations derive a 256-bit key that never leaves memory.</p>
                  </div>
                </li>
                <li>
                  <Icon name="shield" size={18} />
                  <div>
                    <strong>Every record independently sealed</strong>
                    <p>AES-256-GCM with a fresh IV per record, chunked weekly for glucose history.</p>
                  </div>
                </li>
                <li>
                  <Icon name="device" size={18} />
                  <div>
                    <strong>IndexedDB, not a cloud</strong>
                    <p>Closing the tab or locking the vault removes the decrypted state from the page.</p>
                  </div>
                </li>
              </ul>
              <Link to="/privacy" className="text-link">
                Read the full privacy architecture <Icon name="arrow" size={14} />
              </Link>
            </div>
            <div className="vault-panel">
              <div className="vault-panel__head">
                <span className="vault-panel__dot" />
                <span>On-device pipeline</span>
                <span className="vault-panel__lock"><Icon name="lock" size={13} /> sealed</span>
              </div>
              <div className="vault-flow">
                <div className="vault-node">
                  <span className="vault-node__icon"><Icon name="import" size={16} /></span>
                  <strong>CGM + cycle input</strong>
                  <span>parsed in this tab</span>
                </div>
                <span className="vault-line"><i /></span>
                <div className="vault-node">
                  <span className="vault-node__icon"><Icon name="fingerprint" size={16} /></span>
                  <strong>PBKDF2 key</strong>
                  <span>in memory only</span>
                </div>
                <span className="vault-line"><i /></span>
                <div className="vault-node vault-node--accent">
                  <span className="vault-node__icon"><Icon name="shield" size={16} /></span>
                  <strong>AES-256-GCM</strong>
                  <span>fresh IV per record</span>
                </div>
                <span className="vault-line"><i /></span>
                <div className="vault-node">
                  <span className="vault-node__icon"><Icon name="device" size={16} /></span>
                  <strong>IndexedDB</strong>
                  <span>this browser only</span>
                </div>
              </div>
              <div className="vault-no-network">
                <Icon name="close" size={14} />
                no outbound health data
              </div>
              <div className="vault-panel__foot">
                <span>Encrypted bytes stored</span>
                <div className="vault-bar"><i /><i /><i /><i /><i /><i /></div>
                <span className="vault-panel__mono">AES-256</span>
              </div>
            </div>
          </div>
        </section>

        <section className="section report-section">
          <div className="report-visual">
            <div className="report-mock">
              <div className="report-mock__head">
                <strong>Cycle-phase insulin resistance summary</strong>
                <span>SC-20261205</span>
              </div>
              <div className="report-mock__row">
                <div><span>Time in range</span><strong>74%</strong></div>
                <div><span>Mean glucose</span><strong>128</strong></div>
                <div><span>GMI</span><strong>6.4%</strong></div>
              </div>
              <div className="report-mock__finding">
                <span>Principal finding</span>
                <strong>+31% insulin requirement, cycle day 22–28</strong>
                <p>Peak around day 25, high confidence across 4 cycles.</p>
              </div>
              <div className="report-mock__table">
                {['Menstrual', 'Follicular', 'Ovulation', 'Luteal'].map((phase, index) => (
                  <div key={phase}>
                    <span><i style={{ background: ['#B4676B', '#7C9A7E', '#C79A4B', '#7A2E4A'][index] }} />{phase}</span>
                    <span>{[81, 74, 70, 63][index]}% TIR</span>
                    <span>{['—', 'base', '+6%', '+29%'][index]}</span>
                  </div>
                ))}
              </div>
              <div className="report-mock__foot">Generated locally · not a medical device</div>
            </div>
          </div>
          <div className="report-section__copy">
            <span className="eyebrow">06 — The conversation</span>
            <h2 className="display-2">Walk into your appointment with the pattern already written down.</h2>
            <p>
              The clinician report condenses your cycles into one printable page: phase averages, the window,
              TIR shifts, cycle regularity, and the questions worth asking. It is generated from the vault on
              demand — your care team sees the summary, never the raw data.
            </p>
            <ul className="tick-list">
              <li><Icon name="check" size={16} /> Print or save as PDF from the browser</li>
              <li><Icon name="check" size={16} /> Explicitly labels demo or partial data</li>
              <li><Icon name="check" size={16} /> No account required to share it</li>
            </ul>
          </div>
        </section>

        <section className="section feature-section">
          <div className="section__head">
            <span className="eyebrow">07 — What is inside</span>
            <h2 className="display-2">A small, complete tool for a specific problem.</h2>
          </div>
          <div className="feature-grid">
            <article className="feature">
              <Icon name="map" size={20} />
              <h3>Cycle-day correlation</h3>
              <p>Insulin and glucose indexed by cycle day, with phase bands and a measured confidence level.</p>
            </article>
            <article className="feature">
              <Icon name="import" size={20} />
              <h3>Real export support</h3>
              <p>Dexcom Clarity and LibreView CSVs, mmol/L conversion, deduplication and manual entry.</p>
            </article>
            <article className="feature">
              <Icon name="bell" size={20} />
              <h3>Local forecasting</h3>
              <p>Upcoming windows projected onto the calendar with browser notifications and .ics export.</p>
            </article>
            <article className="feature">
              <Icon name="shield" size={20} />
              <h3>Encrypted vault</h3>
              <p>AES-256-GCM, PBKDF2 key derivation, auto-lock, and no recovery shortcut for anyone.</p>
            </article>
            <article className="feature">
              <Icon name="document" size={20} />
              <h3>Clinician report</h3>
              <p>A print-ready summary of phase averages, TIR shifts and cycle regularity.</p>
            </article>
            <article className="feature">
              <Icon name="chart" size={20} />
              <h3>Transparent method</h3>
              <p>Every number is traceable to a day, a reading count and a baseline — no black box.</p>
            </article>
          </div>
        </section>

        <section className="section faq-section" id="faq">
          <div className="faq-grid">
            <div>
              <span className="eyebrow">08 — Questions</span>
              <h2 className="display-2">Before you open the vault.</h2>
              <p className="section__lede">
                SokeriCycle is intentionally narrow: type 1 diabetes, a cyclic menstrual pattern, and a
                question about insulin need across phases.
              </p>
            </div>
            <div className="faq-list">
              {FAQ.map((item) => (
                <details key={item.q} className="faq-item">
                  <summary>
                    <span>{item.q}</span>
                    <Icon name="chevron" size={18} />
                  </summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="cta" id="cta">
          <div className="cta__inner">
            <span className="eyebrow eyebrow--light">Begin with a demo, or your own export</span>
            <h2>See the pattern your average has been hiding.</h2>
            <p>
              Set up an encrypted local vault in under a minute. Load synthetic data to explore the engine, then
              import your own CGM history when you are ready.
            </p>
            <div className="cta__actions">
              <button type="button" className="btn btn--light btn--lg" onClick={openDemo}>
                <span>Explore with demo data</span>
                <Icon name="arrow" size={17} />
              </button>
              <Link to="/app" className="btn btn--outline-light btn--lg">
                Create my vault
              </Link>
              <Link to="/privacy" className="btn btn--outline-light btn--lg">
                How privacy works
              </Link>
            </div>
            <span className="cta__fine">No account · no email · no upload</span>
          </div>
        </section>

        <section className="audience">
          <span className="audience__label">Designed for</span>
          <div className="audience__items">
            <span>Adults with type 1 diabetes and a menstrual cycle</span>
            <span>Diabetes educators</span>
            <span>Endocrinology researchers</span>
            <span>Cycle-aware care teams</span>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer__top">
          <div>
            <Logo size={28} />
            <p>
              Hormonal cycle and insulin resistance mapping for type 1 diabetes. Local-first, open source, and
              deliberately not a medical device.
            </p>
          </div>
          <div className="landing-footer__cols">
            <div>
              <span>Product</span>
              <Link to="/app">Open app</Link>
              <Link to="/app/map">Cycle map</Link>
              <Link to="/app/forecast">Forecast</Link>
              <Link to="/app/report">Clinician report</Link>
            </div>
            <div>
              <span>Trust</span>
              <Link to="/privacy">Privacy architecture</Link>
              <a href="https://github.com/ErdalBirinci/SokeriCycle" target="_blank" rel="noreferrer">Source code</a>
              <button type="button" onClick={() => scrollTo('faq')}>FAQ</button>
            </div>
          </div>
        </div>
        <p className="landing-footer__disclaimer">
          SokeriCycle is an educational tool that identifies correlations between cycle phase and insulin
          requirements. It does not diagnose, treat, or recommend insulin doses. Always consult a qualified
          diabetes clinician before changing therapy.
        </p>
        <div className="landing-footer__bottom">
          <span>© {new Date().getFullYear()} SokeriCycle</span>
          <span>Built for the browser, with no backend.</span>
          <a href="https://erdalbirinci.github.io/SokeriLabs/" target="_blank" rel="noreferrer">
            Sokeri Labs ↗
          </a>
        </div>
      </footer>
    </div>
  );
}
