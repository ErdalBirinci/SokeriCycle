import { useSession } from '../lib/store';
import { computeCorrelation } from '../lib/engine';
import { buildForecast, upliftPercent } from '../lib/forecast';
import { formatDate, formatSpan, todayKey } from '../lib/dates';
import { fmtGlucose, fmtNumber, fmtPercent, fmtRatio, fmtUnits, downloadText } from '../lib/format';
import { auditData } from '../lib/quality';
import { buildFhirBundle, fhirFilename } from '../lib/fhir';
import { contextInfo } from '../lib/context';
import { describeStrength, formatP } from '../lib/stats';
import { QualityPanel } from '../components/analysis';
import { Button, Card } from '../components/ui';
import { Logo } from '../components/Logo';
import { Icon } from '../components/Icons';
import { PhaseChip } from '../components/charts';
import { Link } from '../lib/router';

export function Report() {
  const { data } = useSession();
  const map = computeCorrelation(data);
  const forecast = buildForecast(map, data.profile, data.settings.leadDays, new Date(), data.settings.cycleContext);
  const quality = auditData(data);
  const context = contextInfo(data.settings.cycleContext);
  const profile = data.profile;
  const unit = data.settings.unit;
  const resistance = map.window;
  const uplift = upliftPercent(resistance?.uplift);
  const reportId = `SC-${todayKey().replace(/-/g, '')}`;
  const luteal = map.phases.find((phase) => phase.phase === 'luteal');
  const follicular = map.phases.find((phase) => phase.phase === 'follicular');
  const tirDelta = luteal?.tir != null && follicular?.tir != null ? luteal.tir - follicular.tir : null;
  const firstReading = data.glucose[0]?.t;
  const lastReading = data.glucose[data.glucose.length - 1]?.t;

  return (
    <div className="page report-page">
      <header className="page-head report-toolbar">
        <div>
          <span className="page-eyebrow">Shareable summary</span>
          <h1>Clinician report</h1>
          <p className="page-sub">
            A one-page, print-ready summary of cycle-phase glucose and insulin patterns. Generated locally.
          </p>
        </div>
        <div className="page-actions">
          <Link to="/app/map" className="btn btn--outline btn--sm">
            <Icon name="map" size={15} />
            <span>Back to map</span>
          </Link>
          <Button
            size="sm"
            variant="outline"
            icon="download"
            onClick={() =>
              downloadText(
                fhirFilename(),
                JSON.stringify(buildFhirBundle(data), null, 2),
                'application/fhir+json',
              )
            }
          >
            FHIR bundle
          </Button>
          <Button size="sm" icon="document" onClick={() => window.print()}>
            Print / save PDF
          </Button>
        </div>
      </header>

      {!map.ready || !profile ? (
        <Card>
          <p className="chart-empty">
            The report needs a profile and at least one analyzed cycle. Add CGM data in the data log first.
          </p>
        </Card>
      ) : (
        <article className="report">
          <header className="report__head">
            <div>
              <Logo size={26} />
              <h2>Cycle-phase insulin resistance summary</h2>
              <p>SokeriCycle local analysis · prepared for a diabetes care review</p>
            </div>
            <div className="report__meta">
              <span>Report {reportId}</span>
              <span>{formatDate(todayKey(), 'long')}</span>
              <span>Source: patient-owned CGM export</span>
            </div>
          </header>

          <section className="report__patient">
            <div>
              <span className="report__label">Patient</span>
              <strong>{profile.name}</strong>
            </div>
            <div>
              <span className="report__label">Type 1 since</span>
              <strong>{profile.diagnosisYear ?? 'Not provided'}</strong>
            </div>
            <div>
              <span className="report__label">Cycle profile</span>
              <strong>
                {profile.cycleLength}d cycle · {profile.periodLength}d bleeding · {profile.lutealLength}d luteal
              </strong>
            </div>
            <div>
              <span className="report__label">Therapy baseline</span>
              <strong>
                {profile.basalDailyUnits} U basal · 1:{profile.icRatio} · ISF {profile.isf}
              </strong>
            </div>
            <div>
              <span className="report__label">Cycle context</span>
              <strong>{context.label}</strong>
            </div>
          </section>

          <section className="report__section">
            <h3>Analysis period</h3>
            <p className="report__prose">
              {firstReading && lastReading
                ? `${formatDate(new Date(firstReading).toISOString().slice(0, 10), 'medium')} to ${formatDate(
                    new Date(lastReading).toISOString().slice(0, 10),
                    'medium',
                  )} · ${map.spanDays} days · ${map.cyclesAnalyzed} analyzed cycle${
                    map.cyclesAnalyzed === 1 ? '' : 's'
                  } · ${map.readings.toLocaleString('en-US')} CGM readings · ${Math.round(
                    map.coverage * 100,
                  )}% day coverage.`
                : 'No CGM readings available.'}
            </p>
          </section>

          <section className="report__metrics">
            <div>
              <span>Time in range</span>
              <strong>{fmtPercent(map.overall?.tir)}</strong>
              <em>{profile.targetLow}–{profile.targetHigh} {unit}</em>
            </div>
            <div>
              <span>Mean glucose</span>
              <strong>{fmtGlucose(map.overall?.meanGlucose, unit)}</strong>
              <em>{unit}</em>
            </div>
            <div>
              <span>GMI</span>
              <strong>{fmtNumber(map.overall?.gmi, 1)}%</strong>
              <em>estimated A1c</em>
            </div>
            <div>
              <span>Coefficient of variation</span>
              <strong>{fmtPercent(map.overall?.cv)}</strong>
              <em>glycemic variability</em>
            </div>
          </section>

          <section className="report__section">
            <h3>Principal finding</h3>
            {resistance ? (
              <div className="report__finding">
                <div className="report__finding-main">
                  <strong>
                    {uplift != null ? `${uplift > 0 ? '+' : ''}${uplift}%` : 'Elevated'} insulin requirement,
                    cycle day {resistance.startDay}–{resistance.endDay}
                  </strong>
                  <p>
                    Daily insulin use rises above the follicular baseline across {resistance.daysMeasured} measured
                    days, peaking around cycle day {resistance.peakDay}. Signal derived from{' '}
                    {resistance.source === 'insulin' ? 'insulin logs' : 'glucose excursions'} with{' '}
                    {resistance.confidence} confidence ({resistance.confidenceScore}/100).
                  </p>
                </div>
                <div className="report__finding-side">
                  <span>Follicular baseline</span>
                  <strong>{map.baseline?.totalUnits != null ? fmtUnits(map.baseline.totalUnits) : '—'}/day</strong>
                  <span>Luteal TIR change</span>
                  <strong>{tirDelta != null ? `${tirDelta > 0 ? '+' : ''}${Math.round(tirDelta)} pts` : '—'}</strong>
                  <span>Tested effect</span>
                  <strong>
                    {resistance.stats.estimatePct != null
                      ? `${resistance.stats.estimatePct > 0 ? '+' : ''}${Math.round(resistance.stats.estimatePct)}% (p ${formatP(
                          resistance.stats.pValue,
                        )})`
                      : 'Not enough cycles'}
                  </strong>
                </div>
              </div>
            ) : (
              <p className="report__prose">
                No stable resistance window was detected in the available data. More complete luteal-phase
                coverage is needed before a pattern can be reported.
              </p>
            )}
          </section>

          {resistance && (
            <section className="report__section">
              <h3>Statistical strength</h3>
              <p className="report__prose">
                {resistance.stats.method === 'paired'
                  ? `Within-cycle paired analysis of ${resistance.stats.cycles} cycles`
                  : resistance.stats.method === 'unpaired'
                    ? 'Day-level comparison (fewer than two paired cycles)'
                    : 'No comparative test was possible'}
                {resistance.stats.estimatePct != null ? (
                  <>
                    : effect estimate{' '}
                    <strong>
                      {resistance.stats.estimatePct > 0 ? '+' : ''}
                      {Math.round(resistance.stats.estimatePct)}% insulin need
                    </strong>{' '}
                    (95% CI {Math.round(resistance.stats.ciLowPct ?? 0)}% to{' '}
                    {Math.round(resistance.stats.ciHighPct ?? 0)}%, p = {formatP(resistance.stats.pValue)}),{' '}
                    {describeStrength(resistance.stats.strength).toLowerCase()}. The descriptive window average is{' '}
                    {fmtRatio(resistance.uplift)}. A confidence interval that crosses zero means the rise cannot be
                    separated from day-to-day variability.
                  </>
                ) : (
                  <>
                    . At least two cycles with both window and follicular insulin records are needed before an
                    interval can be estimated.
                  </>
                )}
              </p>
            </section>
          )}

          <section className="report__section">
            <h3>Phase averages</h3>
            <table className="report__table">
              <thead>
                <tr>
                  <th>Phase</th>
                  <th>Days</th>
                  <th>Mean glucose ({unit})</th>
                  <th>TIR</th>
                  <th>Basal/day</th>
                  <th>Bolus/day</th>
                  <th>vs baseline</th>
                </tr>
              </thead>
              <tbody>
                {map.phases.map((phase) => (
                  <tr key={phase.phase}>
                    <td><PhaseChip phase={phase.phase} /></td>
                    <td>{phase.daysObserved}</td>
                    <td>{fmtGlucose(phase.meanGlucose, unit)}</td>
                    <td>{fmtPercent(phase.tir)}</td>
                    <td>{phase.basalUnits != null ? fmtUnits(phase.basalUnits) : '—'}</td>
                    <td>{phase.bolusUnits != null ? fmtUnits(phase.bolusUnits) : '—'}</td>
                    <td>{fmtRatio(phase.index)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="report__section report__two-col">
            <div>
              <h3>Cycle regularity</h3>
              <p className="report__prose">
                {map.cycleStats
                  ? `Mean cycle ${map.cycleStats.average} days (range ${map.cycleStats.shortest}–${map.cycleStats.longest}, SD ±${map.cycleStats.variability}). ${map.cycleStats.measured} completed cycles recorded.`
                  : 'Not enough completed cycles to summarize regularity.'}
              </p>
              {forecast.nextPeriod && (
                <p className="report__prose">
                  Projected next period {formatDate(forecast.nextPeriod, 'medium')}; predicted ovulation{' '}
                  {forecast.nextOvulation ? formatDate(forecast.nextOvulation, 'medium') : 'not projected'}.
                </p>
              )}
              <p className="report__prose">{context.note}</p>
            </div>
            <div>
              <h3>Data provenance</h3>
              <p className="report__prose">
                {data.settings.demoData ? 'Includes synthetic demo records. ' : 'Patient-imported records only. '}
                Glucose readings: {data.glucose.length.toLocaleString('en-US')}. Insulin records:{' '}
                {data.insulin.length.toLocaleString('en-US')}. History span: {formatSpan(map.spanDays)}.
                Observations were computed on device; the source file is not included.
              </p>
            </div>
          </section>

          <section className="report__section">
            <h3>Data quality</h3>
            <p className="report__prose">
              Completeness score {quality.score}/100 ({quality.grade}). {quality.daysWithReadings} days with CGM
              values across a {quality.spanDays}-day span; {quality.insulinDoses} insulin doses;{' '}
              {quality.gapHours > 0 ? `${Math.round(quality.gapHours)} hours of sensor gaps` : 'no sensor gaps over two hours'};{' '}
              {quality.implausibleValues} implausible values excluded from interpretation.
            </p>
            <QualityPanel report={quality} dense />
          </section>

          <section className="report__section">
            <h3>Questions for the care team</h3>
            <ul className="report__questions">
              <li>Does the day {resistance ? `${resistance.startDay}–${resistance.endDay}` : '—'} rise justify a temporary basal profile?</li>
              <li>Should bolus ratios change during the luteal phase, or only basal?</li>
              <li>Is cycle irregularity affecting the reliability of these estimates?</li>
              <li>Which two cycles should we re-check after a therapy adjustment?</li>
            </ul>
          </section>

          <footer className="report__foot">
            <p>
              SokeriCycle is an educational correlation tool, not a medical device. It does not provide dosing
              recommendations. All findings are associations and require clinical interpretation.
            </p>
            <span>Generated locally · no server transmission</span>
          </footer>
        </article>
      )}
      <p className="report-hint">
        Tip: choose “Save as PDF” in the print dialog for a shareable file. Your care team sees the summary,
        never your raw vault.
      </p>
    </div>
  );
}
