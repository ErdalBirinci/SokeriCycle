import { useMemo, useState } from 'react';
import { useSession } from '../lib/store';
import { computeCorrelation } from '../lib/engine';
import { buildForecast, buildIcs, upliftPercent } from '../lib/forecast';
import { contextInfo } from '../lib/context';
import { addDays, daysBetween, formatDate, relativeDay, todayKey } from '../lib/dates';
import { fmtGlucose, fmtUnits, downloadText } from '../lib/format';
import { Badge, Button, Callout, Card, Toggle } from '../components/ui';
import { Icon } from '../components/Icons';
import {
  buildReminder,
  getPermission,
  notificationsSupported,
  requestPermission,
  showLocalNotification,
} from '../lib/notifications';
import type { PermissionState } from '../lib/notifications';

export function Forecast() {
  const { data, update } = useSession();
  const map = computeCorrelation(data);
  const forecast = buildForecast(map, data.profile, data.settings.leadDays, new Date(), data.settings.cycleContext);
  const context = contextInfo(data.settings.cycleContext);
  const profile = data.profile;
  const unit = data.settings.unit;
  const [permission, setPermission] = useState<PermissionState>(() => getPermission());
  const [tested, setTested] = useState(false);

  const reminder = useMemo(() => buildReminder(forecast, data.settings.leadDays), [forecast, data.settings.leadDays]);
  const uplift = upliftPercent(forecast.window?.uplift);
  const today = todayKey();
  const activeToday = forecast.days[0]?.level === 'elevated' || forecast.days[0]?.level === 'peak';
  const activeEnd = activeToday
    ? forecast.days.find((day) => day.level !== 'elevated' && day.level !== 'peak')
    : undefined;
  const nextWindowStart = forecast.days.find(
    (day) =>
      daysBetween(today, day.date) > 0 &&
      day.cycleDay === forecast.window?.startDay &&
      (day.level === 'elevated' || day.level === 'peak'),
  );
  const daysUntil = nextWindowStart ? daysBetween(today, nextWindowStart.date) : null;
  const activeLastDay = activeEnd ? addDays(activeEnd.date, -1) : forecast.days[forecast.days.length - 1]?.date;

  const enableNotifications = async (value: boolean) => {
    if (!value) {
      update((draft) => {
        draft.settings.notificationsEnabled = false;
      });
      return;
    }
    const state = await requestPermission();
    setPermission(state);
    if (state === 'granted') {
      update((draft) => {
        draft.settings.notificationsEnabled = true;
      });
      showLocalNotification(
        'Reminders are on',
        'SokeriCycle will alert you before your learned resistance window begins. All analysis stays on this device.',
        'sokericycle-welcome',
      );
    }
  };

  const testReminder = () => {
    if (reminder) showLocalNotification(reminder.title, reminder.body, `test:${Date.now()}`);
    else
      showLocalNotification(
        'No reminder scheduled',
        'There is no resistance window in the current lead time. Adjust the lead time below.',
        `test:${Date.now()}`,
      );
    setTested(true);
  };

  const downloadCalendar = () => {
    const ics = buildIcs(forecast, map);
    if (ics) downloadText('sokericycle-resistance-windows.ics', ics, 'text/calendar');
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="page-eyebrow">Look-ahead</span>
          <h1>Forecast & reminders</h1>
          <p className="page-sub">
            Your learned window projected onto the coming cycle, with a local notification before it starts.
          </p>
        </div>
        <div className="page-actions">
          <Button variant="outline" size="sm" icon="calendar" onClick={downloadCalendar} disabled={!forecast.ready}>
            Export .ics
          </Button>
        </div>
      </header>

      {!forecast.ready || !profile ? (
        <Card>
          <p className="chart-empty">Add a profile and CGM history first.</p>
        </Card>
      ) : (
        <>
          <Card className="forecast-hero">
            <div className="forecast-hero__main">
              <span className="card-kicker">
                {activeToday ? 'Current resistance window' : 'Next resistance window'}
              </span>
              <h2>
                {activeToday ? (
                  <>
                    Resistance window active now
                    <span className="forecast-hero__in">
                      through {activeLastDay ? formatDate(activeLastDay, 'short') : 'this cycle'}
                    </span>
                  </>
                ) : nextWindowStart ? (
                  <>
                    Starts {formatDate(nextWindowStart.date, 'long')}
                    <span className="forecast-hero__in">in {daysUntil} day{daysUntil === 1 ? '' : 's'}</span>
                  </>
                ) : (
                  'No window inside the current horizon'
                )}
              </h2>
              <p>
                {forecast.window
                  ? `Cycle day ${forecast.window.startDay}–${forecast.window.endDay} · expected ${
                      uplift != null ? `${uplift > 0 ? '+' : ''}${uplift}%` : 'late-luteal'
                    } insulin need versus your follicular baseline.`
                  : 'Extend the lead time or add more CGM data to project further ahead.'}
              </p>
              <div className="forecast-hero__metrics">
                <div>
                  <span>Predicted period</span>
                  <strong>{forecast.nextPeriod ? formatDate(forecast.nextPeriod, 'medium') : '—'}</strong>
                </div>
                <div>
                  <span>Predicted ovulation</span>
                  <strong>
                    {forecast.nextOvulation
                      ? formatDate(forecast.nextOvulation, 'medium')
                      : context.predictsOvulation
                        ? '—'
                        : 'Not applicable'}
                  </strong>
                </div>
                <div>
                  <span>Confidence</span>
                  <strong className="is-capital">{forecast.confidence}</strong>
                </div>
                <div>
                  <span>Baseline</span>
                  <strong>{map.baseline?.totalUnits != null ? fmtUnits(map.baseline.totalUnits) : '—'}/day</strong>
                </div>
              </div>
            </div>
            <div className="forecast-hero__aside">
              <div className={`window-badge window-badge--${forecast.window?.source ?? 'physiology'}`}>
                <Icon name="bell" size={20} />
                <strong>
                  {forecast.window
                    ? `Day ${forecast.window.startDay}–${forecast.window.endDay}`
                    : 'No window'}
                </strong>
                <span>
                  {forecast.window?.source === 'insulin'
                    ? 'Learned from insulin logs'
                    : forecast.window?.source === 'glucose'
                      ? 'Learned from glucose'
                      : 'Physiological estimate'}
                </span>
              </div>
              {forecast.window?.source === 'physiology' && (
                <p className="forecast-hero__note">
                  Unmeasured: this is the standard late-luteal range until enough cycles are observed.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Next 22 days</span>
                <h2>Calendar projection</h2>
              </div>
              <div className="cal-legend">
                <span><i className="level-dot level-dot--peak" /> Peak</span>
                <span><i className="level-dot level-dot--elevated" /> Elevated</span>
                <span><i className="level-dot level-dot--watch" /> Watch</span>
              </div>
            </div>
            <div className="calendar-grid">
              {forecast.days.map((day) => (
                <div
                  key={day.date}
                  className={`cal-cell cal-cell--${day.level} ${day.date === todayKey() ? 'is-today' : ''}`}
                >
                  <span className="cal-cell__weekday">
                    {new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(new Date(`${day.date}T12:00:00`))}
                  </span>
                  <strong className="cal-cell__date">{Number(day.date.slice(-2))}</strong>
                  <span className="cal-cell__month">{formatDate(day.date, 'short').split(' ')[0]}</span>
                  <span className="cal-cell__day">Day {day.cycleDay}</span>
                </div>
              ))}
            </div>
            <div className="cal-foot">
              <span>
                {forecast.window
                  ? `Window: cycle day ${forecast.window.startDay}–${forecast.window.endDay}`
                  : 'No window'}{' '}
                · {Math.max(0, Math.min(30, data.settings.leadDays))}-day reminder lead
              </span>
              <span>Forecast horizon: {addDays(todayKey(), 21) > todayKey() ? formatDate(addDays(todayKey(), 21), 'medium') : '—'}</span>
            </div>
          </Card>

          <div className="grid grid-2">
            <Card>
              <div className="card-head">
                <div>
                  <span className="card-kicker">Local notifications</span>
                  <h2>Advance warning</h2>
                </div>
                <Badge tone={permission === 'granted' ? 'sage' : 'neutral'}>
                  {permission === 'granted' ? 'Allowed' : permission === 'unsupported' ? 'Unsupported' : 'Off'}
                </Badge>
              </div>
              <Toggle
                checked={data.settings.notificationsEnabled}
                onChange={enableNotifications}
                label="Remind me before a window"
                description="Uses the browser's notification permission. Messages are created on this device; no push service is involved."
                disabled={!notificationsSupported()}
              />
              <div className="reminder-preview">
                <span className="reminder-preview__label">Reminder preview</span>
                <div className="reminder-card">
                  <div className="reminder-card__head">
                    <Icon name="bell" size={15} />
                    <span>SokeriCycle</span>
                    <em>now</em>
                  </div>
                  <strong>{reminder?.title ?? 'No reminder scheduled today'}</strong>
                  <p>
                    {reminder?.body ??
                      'When a resistance window is within your lead time, a notification appears here and on your desktop.'}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon="bell"
                  onClick={testReminder}
                  disabled={permission !== 'granted' || !data.settings.notificationsEnabled}
                >
                  {tested ? 'Sent' : 'Send a test'}
                </Button>
              </div>
              {permission === 'denied' && (
                <Callout tone="warn" title="Notifications are blocked" icon="info">
                  Allow notifications for this site in your browser settings, then reload. The in-app calendar
                  and .ics export work without permission.
                </Callout>
              )}
            </Card>

            <Card>
              <div className="card-head">
                <div>
                  <span className="card-kicker">Prepare, don't panic</span>
                  <h2>What to review this cycle</h2>
                </div>
                <Icon name="target" size={20} />
              </div>
              <ul className="checklist">
                <li>
                  <span>1</span>
                  <div>
                    <strong>Basal profile</strong>
                    <p>
                      If your window shows a sustained basal rise, ask whether a temporary profile or
                      time-block change fits your pump.
                    </p>
                  </div>
                </li>
                <li>
                  <span>2</span>
                  <div>
                    <strong>Meal ratios</strong>
                    <p>
                      A bolus-only rise often points to insulin-to-carb ratio changes rather than basal.
                    </p>
                  </div>
                </li>
                <li>
                  <span>3</span>
                  <div>
                    <strong>Sensor coverage</strong>
                    <p>
                      Keep CGM wear consistent across phases. Missing luteal days is the fastest way to lose
                      confidence in the window.
                    </p>
                  </div>
                </li>
                <li>
                  <span>4</span>
                  <div>
                    <strong>Bring the report</strong>
                    <p>
                      The clinician report condenses the last cycles into one printable page with your phase
                      averages.
                    </p>
                  </div>
                </li>
              </ul>
              <div className="phase-inline">
                <span>Current: {forecast.currentCycleDay ? `day ${forecast.currentCycleDay}` : '—'}</span>
                <span>
                  Luteal mean glucose:{' '}
                  {map.phases.find((phase) => phase.phase === 'luteal')?.meanGlucose != null
                    ? `${fmtGlucose(map.phases.find((phase) => phase.phase === 'luteal')?.meanGlucose ?? null, unit)} ${unit}`
                    : '—'}
                </span>
              </div>
            </Card>
          </div>

          <Callout tone="info" title="Why the window moves" icon="spark">
            Progesterone rises after ovulation and increases insulin resistance in type 1 diabetes, often by
            20–40%. Because the shift is gradual, a single high day is not enough to call it — SokeriCycle
            requires a smoothed run above your threshold and reports how confident that run is.
          </Callout>

          <Card className="forecast-next">
            <div className="card-head">
              <div>
                <span className="card-kicker">Next cycles</span>
                <h2>Projected windows</h2>
              </div>
              <span className="chart-tag">estimated</span>
            </div>
            <div className="predicted-cycles">
              {[0, 1, 2].map((offset) => {
                const base = forecast.predictedCycles[offset];
                if (!base) return null;
                const start = addDays(base.start, (forecast.window?.startDay ?? 21) - 1);
                const end = addDays(base.start, (forecast.window?.endDay ?? 28) - 1);
                return (
                  <div key={base.start} className="predicted-cycle">
                    <span>{offset === 0 ? 'This cycle' : offset === 1 ? 'Next cycle' : 'In two cycles'}</span>
                    <strong>
                      {formatDate(start, 'short')} – {formatDate(end, 'short')}
                    </strong>
                    <em>{relativeDay(start)}</em>
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
