import { useSession } from '../lib/store';
import { computeCorrelation } from '../lib/engine';
import { upliftPercent } from '../lib/forecast';
import { fmtGlucose, fmtPercent, fmtRatio, fmtUnits, downloadText } from '../lib/format';
import { formatDate } from '../lib/dates';
import { Badge, Callout, Card, EmptyState, Stat } from '../components/ui';
import { CycleMapChart, GlucoseCycleChart, InsulinCycleChart, Legend, PhaseChip, UpliftHeatmap } from '../components/charts';
import { EvidenceCard } from '../components/analysis';
import { Link } from '../lib/router';
import { Icon } from '../components/Icons';

export function CycleMap() {
  const { data } = useSession();
  const map = computeCorrelation(data);
  const profile = data.profile;
  const unit = data.settings.unit;
  const window = map.window;
  const uplift = upliftPercent(window?.uplift);

  const exportDayCsv = () => {
    const header = [
      'cycle_day',
      'phase',
      'days_observed',
      'mean_glucose_mgdl',
      'glucose_delta_mgdl',
      'tir_percent',
      'basal_units',
      'bolus_units',
      'total_units',
      'insulin_index_percent',
    ].join(',');
    const rows = map.days.map((day) =>
      [
        day.cycleDay,
        day.phase,
        day.daysObserved,
        day.meanGlucose?.toFixed(1) ?? '',
        day.glucoseDelta?.toFixed(1) ?? '',
        day.tir?.toFixed(1) ?? '',
        day.basalUnits?.toFixed(2) ?? '',
        day.bolusUnits?.toFixed(2) ?? '',
        day.totalUnits?.toFixed(2) ?? '',
        day.index != null ? (day.index * 100).toFixed(1) : '',
      ].join(','),
    );
    downloadText('sokericycle-cycle-map.csv', [header, ...rows].join('\n'), 'text/csv');
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="page-eyebrow">Correlation engine</span>
          <h1>Your cycle map</h1>
          <p className="page-sub">
            Mean insulin need and glucose control by cycle day, measured against your own follicular phase.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn--outline btn--sm" onClick={exportDayCsv} disabled={!map.ready}>
            <Icon name="download" size={15} />
            <span>Export CSV</span>
          </button>
          <Link to="/app/report" className="btn btn--primary btn--sm">
            <Icon name="document" size={15} />
            <span>Report</span>
          </Link>
        </div>
      </header>

      {!map.ready || !profile ? (
        <Card>
          <EmptyState
            icon="map"
            title="The map needs a little more history"
            body="Import at least one full cycle of CGM readings. Two cycles give the engine enough signal to separate a luteal rise from ordinary variability."
            action={
              <Link to="/app/log" className="btn btn--primary">
                Import CGM data
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="map-summary">
            <Stat
              label="Learned window"
              value={`Day ${window?.startDay}–${window?.endDay}`}
              note={window ? `Peak day ${window.peakDay}` : 'None detected'}
              tone="accent"
            />
            <Stat
              label="Mean uplift"
              value={uplift != null ? `${uplift > 0 ? '+' : ''}${uplift}` : '—'}
              unit="%"
              note="Insulin need vs follicular"
              tone="gold"
            />
            <Stat
              label="Signal source"
              value={window?.source === 'insulin' ? 'Insulin logs' : window?.source === 'glucose' ? 'Glucose only' : '—'}
              note={window ? `${window.daysMeasured} measured days` : 'Add insulin for strongest signal'}
            />
            <Stat
              label="Confidence"
              value={window ? window.confidence : '—'}
              note={`${map.cyclesAnalyzed} usable cycles · ${Math.round(map.coverage * 100)}% coverage`}
              tone="sage"
            />
          </div>

          <Card className="chart-card">
            <div className="card-head">
              <div>
                <span className="card-kicker">Insulin need index</span>
                <h2>Where your requirement rises</h2>
                <p className="card-sub">
                  Each bar is the mean daily insulin total at that cycle day, indexed to your follicular
                  baseline ({map.baseline?.totalUnits != null ? fmtUnits(map.baseline.totalUnits) : '—'} per day).
                </p>
              </div>
              <Badge tone="accent" icon="spark">
                {data.settings.resistanceThreshold}% threshold
              </Badge>
            </div>
            <CycleMapChart
              days={map.days}
              threshold={data.settings.resistanceThreshold}
              cycleLength={profile.cycleLength}
              periodLength={profile.periodLength}
              lutealLength={profile.lutealLength}
              height={300}
            />
            <div className="chart-foot">
              <Legend
                items={[
                  { label: 'Above threshold', color: '#8A3555' },
                  { label: 'Below threshold', color: '#DCD5C6' },
                  { label: 'Threshold', color: '#7A2E4A', dashed: true },
                ]}
              />
              <span>{map.readings.toLocaleString('en-US')} CGM readings · {map.observationDays} observed days</span>
            </div>
          </Card>

          {window && (
            <Callout tone={window.confidence === 'low' ? 'warn' : 'sage'} title="What this window means" icon="info">
              Your insulin need averaged {fmtRatio(window.uplift)} above your follicular baseline between cycle
              day {window.startDay} and {window.endDay}, peaking around day {window.peakDay}. This is a
              correlation from your own data, not a prescription — use it as a conversation starter with your
              care team, not as an automatic dose change.
            </Callout>
          )}

          {window && <EvidenceCard window={window} />}

          <div className="grid grid-2">
            <Card className="chart-card">
              <div className="card-head">
                <div>
                  <span className="card-kicker">Glucose by day</span>
                  <h2>Mean glucose</h2>
                </div>
                <span className="chart-tag">{unit}</span>
              </div>
              <GlucoseCycleChart days={map.days} profile={profile} height={230} />
              <p className="chart-caption">
                Shaded band is your target range ({profile.targetLow}–{profile.targetHigh} {unit}). A rising
                line in the luteal days suggests the same resistance is showing up in glucose.
              </p>
            </Card>

            <Card className="chart-card">
              <div className="card-head">
                <div>
                  <span className="card-kicker">Insulin split</span>
                  <h2>Basal vs bolus</h2>
                </div>
                <Legend
                  items={[
                    { label: 'Basal', color: '#C7D5CB' },
                    { label: 'Bolus', color: '#B5758C' },
                  ]}
                />
              </div>
              <InsulinCycleChart days={map.days} baselineUnits={map.baseline?.totalUnits ?? null} height={230} />
              <p className="chart-caption">
                Splitting the total shows whether the shift is driven by background insulin, meal insulin, or
                both — the difference matters for what to review.
              </p>
            </Card>
          </div>

          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Cycle by cycle</span>
                <h2>Is the window consistent?</h2>
                <p className="card-sub">Each row is one cycle; darker cells mean higher insulin need that day.</p>
              </div>
              <Badge tone="neutral" icon="calendar">
                Last {map.heatmap.length} cycles
              </Badge>
            </div>
            <UpliftHeatmap rows={map.heatmap} unitLabel="insulin need vs follicular baseline" />
          </Card>

          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Phase summary</span>
                <h2>Averages by hormonal phase</h2>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Phase</th>
                    <th>Days observed</th>
                    <th>Mean glucose</th>
                    <th>TIR</th>
                    <th>Basal / day</th>
                    <th>Bolus / day</th>
                    <th>vs baseline</th>
                  </tr>
                </thead>
                <tbody>
                  {map.phases.map((phase) => (
                    <tr key={phase.phase}>
                      <td>
                        <PhaseChip phase={phase.phase} />
                      </td>
                      <td>{phase.daysObserved}</td>
                      <td>{phase.meanGlucose != null ? `${fmtGlucose(phase.meanGlucose, unit)} ${unit}` : '—'}</td>
                      <td>{fmtPercent(phase.tir)}</td>
                      <td>{phase.basalUnits != null ? fmtUnits(phase.basalUnits) : '—'}</td>
                      <td>{phase.bolusUnits != null ? fmtUnits(phase.bolusUnits) : '—'}</td>
                      <td className={phase.index != null && phase.index > 0.1 ? 'cell-accent' : ''}>
                        {fmtRatio(phase.index)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="method-card">
            <span className="card-kicker">Method</span>
            <h2>How the engine reaches this</h2>
            <div className="method-grid">
              <div>
                <span className="method-num">1</span>
                <h3>Assign</h3>
                <p>
                  Every reading and dose is assigned to a cycle day using your bleeding-start entries and a
                  predicted ovulation day ({Math.max(10, profile.cycleLength - profile.lutealLength)}).
                </p>
              </div>
              <div>
                <span className="method-num">2</span>
                <h3>Baseline</h3>
                <p>
                  The follicular phase — not an arbitrary average — becomes the reference. All comparisons use
                  your own {map.baseline?.days ?? 0} baseline days.
                </p>
              </div>
              <div>
                <span className="method-num">3</span>
                <h3>Aggregate</h3>
                <p>
                  Daily means are averaged across cycles by cycle day. A centered 3-day smoothing pass keeps a
                  single unusual day from defining the window.
                </p>
              </div>
              <div>
                <span className="method-num">4</span>
                <h3>Flag</h3>
                <p>
                  Contiguous runs at least {data.settings.resistanceThreshold}% above baseline become the
                  window. Each window then gets a paired cycle test, a 95% interval and a p-value (see the
                  statistical-strength card).
                </p>
              </div>
            </div>
            <p className="method-foot">
              Analysis generated {formatDate(new Date().toISOString().slice(0, 10), 'medium')} on this device.
              Data never touched a network.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
