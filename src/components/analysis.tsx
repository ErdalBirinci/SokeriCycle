import type { ResistanceWindow } from '../lib/engine';
import type { QualityReport } from '../lib/quality';
import { describeStrength, formatP } from '../lib/stats';
import { Badge, Card } from './ui';
import { Icon } from './Icons';

function signed(value: number | null, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

/**
 * The effect size, interval and p-value behind the detected window.
 * Kept separate from the descriptive uplift so the two numbers are never
 * presented as if they were the same measurement.
 */
export function EvidenceCard({ window }: { window: ResistanceWindow }) {
  const stats = window.stats;
  const tone = stats.strength === 'strong' ? 'sage' : stats.strength === 'moderate' ? 'gold' : 'neutral';
  const paired = stats.method === 'paired';
  const methodLabel =
    stats.method === 'paired'
      ? 'Paired cycle comparison (log-ratio t-test)'
      : stats.method === 'unpaired'
        ? 'Day-level Welch t-test (needs 2+ paired cycles)'
        : 'Insufficient repeated cycles';

  return (
    <Card className="evidence-card">
      <div className="card-head">
        <div>
          <span className="card-kicker">Statistical strength</span>
          <h2>How certain is this window?</h2>
        </div>
        <Badge tone={tone} icon="spark">
          {describeStrength(stats.strength)}
        </Badge>
      </div>

      <div className="evidence-grid">
        <div className="evidence-cell">
          <span>Effect estimate</span>
          <strong>{signed(stats.estimatePct)}</strong>
          <em>
            95% CI {signed(stats.ciLowPct)} to {signed(stats.ciHighPct)}
          </em>
        </div>
        <div className="evidence-cell">
          <span>p-value</span>
          <strong>{stats.pValue != null ? formatP(stats.pValue) : '—'}</strong>
          <em>{stats.pValue != null ? (stats.pValue < 0.05 ? 'below 0.05' : 'not below 0.05') : 'not enough data'}</em>
        </div>
        <div className="evidence-cell">
          <span>Cycles compared</span>
          <strong>{stats.cycles || '—'}</strong>
          <em>
            {stats.windowDays} window · {stats.follicularDays} follicular days
          </em>
        </div>
        <div className="evidence-cell">
          <span>Trend inside window</span>
          <strong>{stats.slopePerDayPct != null ? `${stats.slopePerDayPct > 0 ? '+' : ''}${stats.slopePerDayPct.toFixed(2)}` : '—'}</strong>
          <em>percent of baseline per day</em>
        </div>
      </div>

      <p className="evidence-note">
        <Icon name="info" size={15} />
        <span>
          {methodLabel}. {paired ? 'This is the number to quote to a clinician' : 'Treat this as a first estimate'}; the
          window average ({signed(window.uplift * 100)}) is descriptive, not a tested effect. A CI that crosses zero
          means the rise could be day-to-day noise.
        </span>
      </p>
    </Card>
  );
}

const SEVERITY_TONE = { critical: 'warn', warning: 'gold', info: 'neutral' } as const;

/** Coverage, continuity and plausibility of the records behind the analysis. */
export function QualityPanel({ report, dense }: { report: QualityReport; dense?: boolean }) {
  const tone = report.grade === 'good' ? 'sage' : report.grade === 'fair' ? 'gold' : 'warn';
  const issues = dense ? report.issues.slice(0, 3) : report.issues;
  return (
    <div className="quality-panel">
      <div className="quality-head">
        <div className="quality-score">
          <strong>{report.score}</strong>
          <span>/ 100</span>
        </div>
        <div className="quality-copy">
          <Badge tone={tone}>{report.grade === 'good' ? 'Good coverage' : report.grade === 'fair' ? 'Usable, with gaps' : 'Limited data'}</Badge>
          <p>
            {report.daysWithReadings} days with readings · {report.readings.toLocaleString('en-US')} values ·{' '}
            {report.medianIntervalMinutes ? `${Math.round(report.medianIntervalMinutes)}-min median interval` : 'interval unknown'}
          </p>
        </div>
      </div>
      <div className="quality-bar" aria-hidden="true">
        <span style={{ width: `${report.score}%` }} />
      </div>
      <dl className="quality-facts">
        <div>
          <dt>Calendar coverage</dt>
          <dd>{Math.round(report.readingCoverage * 100)}%</dd>
        </div>
        <div>
          <dt>Sensor gaps</dt>
          <dd>
            {report.gapHours > 0 ? `${Math.round(report.gapHours)} h` : 'none'}
          </dd>
        </div>
        <div>
          <dt>Insulin days</dt>
          <dd>{report.insulinDoses > 0 ? `${report.insulinDoses} doses` : 'none'}</dd>
        </div>
        <div>
          <dt>Implausible</dt>
          <dd>{report.implausibleValues}</dd>
        </div>
      </dl>
      <ul className="quality-issues">
        {issues.map((issue) => (
          <li key={issue.id}>
            <span className={`severity-dot severity-dot--${issue.severity}`} aria-hidden="true" />
            <div>
              <strong>{issue.title}</strong>
              <span>{issue.detail}</span>
            </div>
            <Badge tone={SEVERITY_TONE[issue.severity]}>{issue.severity}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}
