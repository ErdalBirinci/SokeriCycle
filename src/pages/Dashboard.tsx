import { Link } from '../lib/router';
import { useSession } from '../lib/store';
import { computeCorrelation } from '../lib/engine';
import { buildForecast, upliftPercent } from '../lib/forecast';
import { cycleDayToday, phaseForCycleDay } from '../lib/cycle';
import { PHASE_LABEL, formatDate, relativeDay, todayKey } from '../lib/dates';
import { fmtGlucose, fmtNumber, fmtPercent, fmtRatio, fmtUnits } from '../lib/format';
import { Badge, Button, Card, EmptyState, MiniStat } from '../components/ui';
import { Icon } from '../components/Icons';
import {
  CycleRing,
  GlucoseTimeline,
  Legend,
  NeedScale,
  PhaseChip,
  CycleMapChart,
} from '../components/charts';
import { generateDemoData } from '../lib/demo';
import { formatP } from '../lib/stats';

function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function Dashboard() {
  const { data, replaceData } = useSession();
  const map = computeCorrelation(data);
  const forecast = buildForecast(map, data.profile, data.settings.leadDays, new Date(), data.settings.cycleContext);
  const profile = data.profile;
  const unit = data.settings.unit;
  const today = todayKey();
  const day = cycleDayToday(map.cycles);
  const cycle = map.cycles[map.cycles.length - 1];
  const phase =
    day && profile
      ? phaseForCycleDay(day, cycle?.length ?? profile.cycleLength, profile.periodLength, profile.lutealLength)
      : null;
  const metric = day ? map.days[day - 1] : undefined;
  const window = map.window;
  const uplift = upliftPercent(window?.uplift);
  const firstName = (profile?.name ?? 'there').split(' ')[0];
  const inWindow = window && day ? day >= window.startDay && day <= window.endDay : false;
  const luteal = map.phases.find((item) => item.phase === 'luteal');
  const follicular = map.phases.find((item) => item.phase === 'follicular');
  const tirDelta =
    luteal?.tir != null && follicular?.tir != null ? Math.round(luteal.tir - follicular.tir) : null;

  const loadDemo = () => {
    const demo = generateDemoData();
    replaceData({
      profile: demo.profile,
      cycles: demo.cycles,
      glucose: demo.glucose,
      insulin: demo.insulin,
      settings: { ...data.settings, onboarded: true, demoData: true },
    });
  };

  const headline = !map.ready
    ? 'Your map needs CGM data'
    : inWindow
      ? 'You are inside your learned resistance window.'
      : window && day
        ? `Your window opens in ${Math.max(
            0,
            (window.startDay - day + (cycle?.length ?? 28)) % (cycle?.length ?? 28),
          )} days.`
        : 'Your need is tracking near baseline.';

  return (
    <div className="page dashboard">
      <header className="page-head">
        <div>
          <span className="page-eyebrow">{formatDate(today, 'long')}</span>
          <h1>
            {greetingFor(new Date().getHours())}, {firstName}.
          </h1>
          <p className="page-sub">
            {map.ready
              ? `A local read on cycle day ${day ?? '—'}. Nothing here has left your browser.`
              : 'Connect a CGM export to reveal how your insulin needs move across the cycle.'}
          </p>
        </div>
        <div className="page-actions">
          <Link to="/app/log" className="btn btn--outline btn--sm">
            <Icon name="import" size={15} />
            <span>Add data</span>
          </Link>
          <Link to="/app/report" className="btn btn--primary btn--sm">
            <Icon name="document" size={15} />
            <span>Report</span>
          </Link>
        </div>
      </header>

      {!map.ready ? (
        <>
          <Card className="dash-empty">
            <EmptyState
              icon="import"
              title="Add your first CGM history"
              body={
                <>
                  Import a Dexcom Clarity or LibreView CSV. SokeriCycle assigns every reading to a cycle day,
                  then compares follicular and luteal insulin use — entirely on this device.
                </>
              }
              action={
                <div className="dash-empty__actions">
                  <Link to="/app/log" className="btn btn--primary">
                    <Icon name="import" size={16} />
                    <span>Import CGM data</span>
                  </Link>
                  <Button variant="outline" icon="spark" onClick={loadDemo}>
                    Explore demo
                  </Button>
                </div>
              }
            />
          </Card>
          <div className="grid grid-3">
            <Card>
              <span className="card-kicker">Cycle length</span>
              <p className="big-number">
                {profile?.cycleLength ?? '—'}
                <em>days</em>
              </p>
              <p className="card-note">Adjust in Settings as your cycle changes.</p>
            </Card>
            <Card>
              <span className="card-kicker">Therapy baseline</span>
              <p className="big-number">
                {profile?.basalDailyUnits ?? 0}
                <em>U basal / day</em>
              </p>
              <p className="card-note">Used to translate percentage shifts into units.</p>
            </Card>
            <Card>
              <span className="card-kicker">Vault status</span>
              <p className="big-number big-number--small">
                <Icon name="lock" size={20} /> Sealed
              </p>
              <p className="card-note">AES-256-GCM · IndexedDB · no network calls.</p>
            </Card>
          </div>
        </>
      ) : (
        <>
          <div className="dash-hero">
            <Card className="today-card">
              <div className="today-card__ring">
                {day && profile ? (
                  <CycleRing
                    cycleDay={day}
                    cycleLength={cycle?.length ?? profile.cycleLength}
                    periodLength={profile.periodLength}
                    lutealLength={profile.lutealLength}
                  />
                ) : null}
              </div>
              <div className="today-card__body">
                <div className="today-card__meta-row">
                  {phase && <PhaseChip phase={phase} />}
                  <span className="dot-sep" />
                  <span>{cycle ? `${cycle.length}-day cycle` : 'Cycle in progress'}</span>
                </div>
                <h2>{headline}</h2>
                <p>
                  {inWindow && window
                    ? `Across ${map.cyclesAnalyzed || 1} observed cycle${
                        map.cyclesAnalyzed === 1 ? '' : 's'
                      }, your insulin use rose about ${uplift ?? 0}% on these days.`
                    : map.ready
                      ? 'The engine compares each day with your follicular baseline. Open the map to see the shape of the shift.'
                      : 'Your profile is ready; add CGM history to compute the correlation.'}
                </p>
                <NeedScale score={metric?.score ?? null} />
                <div className="today-card__stats">
                  <MiniStat
                    label="Glucose today"
                    value={
                      metric?.meanGlucose != null
                        ? `${fmtGlucose(metric.meanGlucose, unit)} ${unit}`
                        : 'No readings'
                    }
                  />
                  <MiniStat label="Insulin need" value={fmtRatio(metric?.signal)} />
                  <MiniStat label="TIR for this day" value={fmtPercent(metric?.tir)} />
                </div>
              </div>
            </Card>

            <Card className="window-card">
              <div className="card-head">
                <span className="card-kicker">Resistance window</span>
                {window && (
                  <Badge tone={window.confidence === 'high' ? 'accent' : window.confidence === 'moderate' ? 'gold' : 'neutral'}>
                    {window.confidence} confidence
                  </Badge>
                )}
              </div>
              {window ? (
                <>
                  <div className="window-big">
                    {uplift != null && uplift > 0 ? '+' : ''}
                    {uplift ?? '—'}
                    <span>% insulin need</span>
                  </div>
                  <p className="window-range">
                    Cycle day {window.startDay}–{window.endDay} · peak day {window.peakDay}
                  </p>
                  <div className="mini-bars" aria-hidden="true">
                    {map.days.slice(0, 32).map((item) => {
                      const value = item.signal ?? 0;
                      const height = Math.max(4, Math.min(100, 40 + value * 150));
                      const elevated = item.cycleDay >= window.startDay && item.cycleDay <= window.endDay;
                      return (
                        <i
                          key={item.cycleDay}
                          style={{ height: `${height}%` }}
                          className={elevated ? 'is-elevated' : ''}
                        />
                      );
                    })}
                  </div>
                  <div className="window-foot">
                    <span>{fmtRatio(window.uplift, 0)} vs follicular</span>
                    <Link to="/app/map">Open map →</Link>
                  </div>
                </>
              ) : (
                <EmptyState
                  icon="map"
                  title="No clear window yet"
                  body="More complete cycles will let the engine separate a real luteal rise from day-to-day noise."
                  action={
                    <Link to="/app/log" className="btn btn--soft btn--sm">
                      Add more data
                    </Link>
                  }
                />
              )}
            </Card>
          </div>

          <div className="grid grid-4 dash-stats">
            <Card className="stat-card">
              <span className="card-kicker">Time in range</span>
              <p className="big-number">
                {fmtPercent(map.overall?.tir)}
              </p>
              <p className="card-note">
                {fmtPercent(map.overall?.tar)} above · {fmtPercent(map.overall?.tbr)} below
              </p>
            </Card>
            <Card className="stat-card">
              <span className="card-kicker">Mean glucose</span>
              <p className="big-number">
                {fmtGlucose(map.overall?.meanGlucose, unit)}
                <em>{unit}</em>
              </p>
              <p className="card-note">CV {fmtPercent(map.overall?.cv)}</p>
            </Card>
            <Card className="stat-card">
              <span className="card-kicker">GMI</span>
              <p className="big-number">
                {fmtNumber(map.overall?.gmi, 1)}
                <em>%</em>
              </p>
              <p className="card-note">Estimated from mean glucose.</p>
            </Card>
            <Card className="stat-card">
              <span className="card-kicker">Cycles analyzed</span>
              <p className="big-number">
                {map.cyclesAnalyzed}
                <em>of {map.cycles.length}</em>
              </p>
              <p className="card-note">{Math.round(map.coverage * 100)}% day coverage</p>
            </Card>
          </div>

          <Card className="chart-card">
            <div className="card-head">
              <div>
                <span className="card-kicker">Last 30 days</span>
                <h2>Glucose against cycle phase</h2>
              </div>
              <Legend
                items={[
                  { label: 'Mean glucose', color: '#7A2E4A' },
                  { label: 'Target range', color: '#4F7A64' },
                ]}
              />
            </div>
            {map.timeline.some((point) => point.glucose != null) && profile ? (
              <GlucoseTimeline points={map.timeline} profile={profile} height={240} />
            ) : (
              <p className="chart-empty">No glucose readings in the last 30 days.</p>
            )}
            <p className="chart-caption">
              Each dot is a daily mean. The strip below the line is colored by cycle phase, so a luteal climb
              is visible in context.
            </p>
          </Card>

          <div className="grid grid-2">
            <Card>
              <div className="card-head">
                <div>
                  <span className="card-kicker">What the engine found</span>
                  <h2>Signal, not guesswork</h2>
                </div>
                <Icon name="spark" size={20} />
              </div>
              <ul className="finding-list">
                {window ? (
                  <li>
                    <strong>Elevated need clusters on days {window.startDay}–{window.endDay}.</strong>
                    <span>
                      Mean insulin use is {fmtRatio(window.uplift)} above the follicular baseline across{' '}
                      {window.daysMeasured} measured days.
                    </span>
                  </li>
                ) : (
                  <li>
                    <strong>No stable window detected.</strong>
                    <span>At least two complete cycles usually separate signal from noise.</span>
                  </li>
                )}
                <li>
                  <strong>Follicular reference:</strong>
                  <span>
                    {map.baseline?.totalUnits != null ? fmtUnits(map.baseline.totalUnits) : '—'} per day at{' '}
                    {map.baseline?.meanGlucose != null
                      ? `${fmtGlucose(map.baseline.meanGlucose, unit)} ${unit}`
                      : '—'}
                    .
                  </span>
                </li>
                <li>
                  <strong>Luteal TIR:</strong>
                  <span>
                    {fmtPercent(luteal?.tir)}
                    {tirDelta != null && (
                      <> · {tirDelta >= 0 ? '+' : ''}{tirDelta} points versus follicular</>
                    )}
                    .
                  </span>
                </li>
                {window?.stats.estimatePct != null && (
                  <li>
                    <strong>Tested effect:</strong>
                    <span>
                      {window.stats.estimatePct > 0 ? '+' : ''}
                      {Math.round(window.stats.estimatePct)}% (95% CI{' '}
                      {Math.round(window.stats.ciLowPct ?? 0)}% to {Math.round(window.stats.ciHighPct ?? 0)}%, p{' '}
                      {formatP(window.stats.pValue)}) across {window.stats.cycles} paired cycles.
                    </span>
                  </li>
                )}
                <li>
                  <strong>Confidence:</strong>
                  <span>
                    Based on {map.cyclesAnalyzed} usable cycle{map.cyclesAnalyzed === 1 ? '' : 's'} and{' '}
                    {Math.round(map.coverage * 100)}% day coverage. The cycle map shows the full test.
                  </span>
                </li>
              </ul>
              <Link to="/app/map" className="text-link">
                Explore the full cycle map <Icon name="arrow" size={14} />
              </Link>
            </Card>

            <Card>
              <div className="card-head">
                <div>
                  <span className="card-kicker">Next {Math.min(7, forecast.days.length)} days</span>
                  <h2>Forecast</h2>
                </div>
                <Link to="/app/forecast" className="text-link">
                  All days
                </Link>
              </div>
              <ul className="forecast-list">
                {forecast.days.slice(0, 7).map((entry) => (
                  <li key={entry.date} className={`forecast-row forecast-row--${entry.level}`}>
                    <span className="forecast-row__date">
                      {formatDate(entry.date, 'weekday')}
                      <em>{relativeDay(entry.date)}</em>
                    </span>
                    <span className="forecast-row__phase">
                      <PhaseChip phase={entry.phase} />
                    </span>
                    <span className="forecast-row__day">Day {entry.cycleDay}</span>
                    <span className={`level-dot level-dot--${entry.level}`} />
                  </li>
                ))}
              </ul>
              <div className="forecast-foot">
                <span>
                  Window {forecast.window ? `day ${forecast.window.startDay}–${forecast.window.endDay}` : '—'} ·{' '}
                  {PHASE_LABEL[forecast.currentPhase ?? 'follicular']} today
                </span>
              </div>
            </Card>
          </div>

          {map.window && (
            <Card className="dash-map-preview">
              <div className="card-head">
                <div>
                  <span className="card-kicker">Cycle map · preview</span>
                  <h2>Insulin need by cycle day</h2>
                </div>
                <Link to="/app/map" className="btn btn--outline btn--sm">
                  Full map
                </Link>
              </div>
              <CycleMapChart
                days={map.days}
                threshold={data.settings.resistanceThreshold}
                cycleLength={profile?.cycleLength ?? 28}
                periodLength={profile?.periodLength ?? 5}
                lutealLength={profile?.lutealLength ?? 14}
                height={220}
              />
            </Card>
          )}
        </>
      )}
    </div>
  );
}
