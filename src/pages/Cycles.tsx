import { useState, type FormEvent } from 'react';
import { useSession } from '../lib/store';
import { computeCorrelation } from '../lib/engine';
import { buildForecast } from '../lib/forecast';
import { addDays, daysBetween, formatDate, todayKey } from '../lib/dates';
import { uid } from '../lib/format';
import { Badge, Button, Callout, Card, Field, Input, Textarea } from '../components/ui';
import { Icon } from '../components/Icons';

export function Cycles() {
  const { data, update } = useSession();
  const map = computeCorrelation(data);
  const forecast = buildForecast(map, data.profile, data.settings.leadDays, new Date(), data.settings.cycleContext);
  const [startDate, setStartDate] = useState(todayKey());
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const measured = map.cycles.filter((cycle) => !cycle.ongoing);
  const stats = map.cycleStats;
  const today = todayKey();

  const addCycle = (event: FormEvent) => {
    event.preventDefault();
    if (!startDate) return;
    if (startDate > today) {
      setMessage('A period start cannot be in the future.');
      return;
    }
    update((draft) => {
      if (draft.cycles.some((cycle) => cycle.startDate === startDate)) {
        setMessage('That date is already recorded.');
        return;
      }
      draft.cycles.push({
        id: uid('cycle'),
        startDate,
        notes: notes.trim() || undefined,
        source: 'user',
      });
      draft.cycles.sort((a, b) => a.startDate.localeCompare(b.startDate));
      draft.settings.onboarded = true;
      draft.settings.lastNotified = null;
    });
    setNotes('');
    setMessage('Period start saved. The map has been recalculated.');
  };

  const removeCycle = (id: string) => {
    update((draft) => {
      draft.cycles = draft.cycles.filter((cycle) => cycle.id !== id);
      draft.settings.lastNotified = null;
    });
    setMessage('Cycle entry removed. Adjacent cycles were merged in the analysis.');
  };

  const maxLength = Math.max(35, ...measured.map((cycle) => cycle.length));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="page-eyebrow">Reproductive history</span>
          <h1>Cycles</h1>
          <p className="page-sub">
            Each bleeding start anchors the cycle-day mapping. Add past starts when you remember them; the
            engine will use every complete cycle it can.
          </p>
        </div>
        <div className="page-actions">
          <Badge tone="accent" icon="calendar">
            {map.cycles.length} cycle{map.cycles.length === 1 ? '' : 's'} on record
          </Badge>
        </div>
      </header>

      <div className="grid grid-4">
        <Card className="stat-card">
          <span className="card-kicker">Average length</span>
          <p className="big-number">
            {stats?.average ?? '—'}
            <em>days</em>
          </p>
          <p className="card-note">{stats?.measured ?? 0} completed cycles measured</p>
        </Card>
        <Card className="stat-card">
          <span className="card-kicker">Variability</span>
          <p className="big-number">
            ±{stats?.variability ?? '—'}
            <em>days</em>
          </p>
          <p className="card-note">Standard deviation of cycle length</p>
        </Card>
        <Card className="stat-card">
          <span className="card-kicker">Shortest / longest</span>
          <p className="big-number">
            {stats ? `${stats.shortest}–${stats.longest}` : '—'}
            <em>days</em>
          </p>
          <p className="card-note">Range across measured cycles</p>
        </Card>
        <Card className="stat-card">
          <span className="card-kicker">Current day</span>
          <p className="big-number">
            {forecast.currentCycleDay ?? '—'}
            <em>of {data.profile?.cycleLength ?? 28}</em>
          </p>
          <p className="card-note">
            {forecast.nextPeriod ? `Next period ~${formatDate(forecast.nextPeriod, 'short')}` : 'Prediction unavailable'}
          </p>
        </Card>
      </div>

      <div className="grid grid-2 cycles-grid">
        <Card>
          <div className="card-head">
            <div>
              <span className="card-kicker">Log a start</span>
              <h2>Add a period start</h2>
            </div>
            <Icon name="calendar" size={20} />
          </div>
          <form className="cycle-form" onSubmit={addCycle}>
            <Field label="First day of bleeding" hint="Use the local calendar day, not the first full day.">
              <Input type="date" value={startDate} max={today} onChange={(event) => setStartDate(event.target.value)} required />
            </Field>
            <Field label="Note" hint="Optional. Flow, symptoms, or anything worth remembering.">
              <Textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                placeholder="e.g. short cycle after travel"
              />
            </Field>
            <div className="button-row">
              <Button type="submit" icon="plus">
                Save period start
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setStartDate(today);
                  setNotes('');
                }}
              >
                Today
              </Button>
            </div>
            {message && (
              <p className="inline-message">
                <Icon name="check" size={14} />
                {message}
              </p>
            )}
          </form>
          <Callout tone="info" title="Why starts matter more than ends" icon="info">
            The engine counts forward from each start. Bleeding length is a profile setting, so you do not need
            to log the end separately.
          </Callout>
        </Card>

        <Card>
          <div className="card-head">
            <div>
              <span className="card-kicker">Regularity</span>
              <h2>Cycle length over time</h2>
            </div>
            <span className="chart-tag">days</span>
          </div>
          {measured.length > 0 ? (
            <svg viewBox="0 0 560 200" className="chart" role="img" aria-label="Cycle length by cycle">
              {[21, 28, 35].map((value) => (
                <g key={value}>
                  <line
                    x1="40"
                    x2="540"
                    y1={170 - (value / maxLength) * 140}
                    y2={170 - (value / maxLength) * 140}
                    stroke="#EDE8DD"
                  />
                  <text x="34" y={174 - (value / maxLength) * 140} textAnchor="end" fontSize="9.5" fill="#8A8F99">
                    {value}
                  </text>
                </g>
              ))}
              {measured.slice(-10).map((cycle, index, list) => {
                const width = 460 / Math.max(1, list.length);
                const barWidth = width * 0.5;
                const height = (cycle.length / maxLength) * 140;
                return (
                  <g key={cycle.start}>
                    <rect
                      x={48 + index * width}
                      y={170 - height}
                      width={barWidth}
                      height={height}
                      rx="3"
                      fill="#7A2E4A"
                      opacity={0.82}
                    >
                      <title>{`${formatDate(cycle.start, 'short')} · ${cycle.length} days`}</title>
                    </rect>
                    <text
                      x={48 + index * width + barWidth / 2}
                      y={186}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#8A8F99"
                    >
                      {formatDate(cycle.start, 'short')}
                    </text>
                    <text
                      x={48 + index * width + barWidth / 2}
                      y={170 - height - 5}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill="#3F444D"
                    >
                      {cycle.length}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <p className="chart-empty">Add at least two period starts to see your cycle length history.</p>
          )}
          <p className="chart-caption">
            A spread above ±3 days is worth mentioning to your clinician: cycle irregularity also changes how
            confidently the resistance window can be projected.
          </p>
        </Card>
      </div>

      <Card>
        <div className="card-head">
          <div>
            <span className="card-kicker">Timeline</span>
            <h2>Recorded cycles</h2>
          </div>
          <Badge tone="neutral">Newest first</Badge>
        </div>
        {map.cycles.length === 0 ? (
          <p className="chart-empty">No periods recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Period start</th>
                  <th>Window end</th>
                  <th>Length</th>
                  <th>Status</th>
                  <th>Ovulation estimate</th>
                  <th>Note</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {[...map.cycles].reverse().map((cycle) => {
                  const entry = data.cycles.find((item) => item.startDate === cycle.start);
                  const day = Math.min(cycle.length, daysBetween(cycle.start, today) + 1);
                  return (
                    <tr key={cycle.start}>
                      <td className="cell-strong">{formatDate(cycle.start, 'medium')}</td>
                      <td>{formatDate(cycle.end, 'short')}</td>
                      <td>{cycle.length} days</td>
                      <td>
                        {cycle.ongoing ? (
                          <Badge tone="accent">Day {Math.max(1, day)}</Badge>
                        ) : (
                          <Badge tone="neutral">Complete</Badge>
                        )}
                      </td>
                      <td>{formatDate(addDays(cycle.start, cycle.ovulationDay - 1), 'short')}</td>
                      <td className="cell-muted">{entry?.notes ?? '—'}</td>
                      <td className="cell-actions">
                        {entry && (
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm"
                            aria-label={`Delete cycle starting ${cycle.start}`}
                            onClick={() => removeCycle(entry.id)}
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="table-note">
          The newest cycle is projected with your average length until a new start is logged. Ovulation is
          estimated from the luteal phase length, not measured.
        </p>
      </Card>
    </div>
  );
}
