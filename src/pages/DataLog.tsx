import { useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { useSession } from '../lib/store';
import { parseImport, type ImportSummary } from '../lib/csv';
import { generateDemoData } from '../lib/demo';
import { addDays, daysBetween, formatDateTime, formatTime, todayKey } from '../lib/dates';
import { fmtUnits, fmtGlucose, uid, downloadText } from '../lib/format';
import { Badge, Button, Callout, Card, EmptyState, Field, Input, Select, Tabs } from '../components/ui';
import { Icon } from '../components/Icons';
import { QualityPanel } from '../components/analysis';
import { auditData } from '../lib/quality';
import type { DoseKind } from '../lib/types';

type Tab = 'import' | 'manual' | 'records';

function localInputValue(date = new Date()): string {
  const pad = (value: number) => `${value}`.padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

export function DataLog() {
  const { data, update, replaceData } = useSession();
  const [tab, setTab] = useState<Tab>('import');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [filename, setFilename] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [imported, setImported] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [glucoseValue, setGlucoseValue] = useState('');
  const [glucoseTime, setGlucoseTime] = useState(() => localInputValue());
  const [doseUnits, setDoseUnits] = useState('');
  const [doseKind, setDoseKind] = useState<DoseKind>('bolus');
  const [doseTime, setDoseTime] = useState(() => localInputValue());
  const [manualMessage, setManualMessage] = useState<string | null>(null);

  const unit = data.settings.unit;
  const quality = useMemo(() => auditData(data), [data]);
  const counts = useMemo(() => {
    const glucoseDates = data.glucose.map((reading) => new Date(reading.t));
    const insulinDates = data.insulin.map((dose) => new Date(dose.t));
    const dates = [...glucoseDates, ...insulinDates].sort((a, b) => a.getTime() - b.getTime());
    return {
      first: dates[0] ?? null,
      last: dates[dates.length - 1] ?? null,
      days:
        dates.length > 1
          ? daysBetween(todayKey(dates[0]), todayKey(dates[dates.length - 1])) + 1
          : 0,
    };
  }, [data.glucose, data.insulin]);

  const recent = useMemo(() => {
    const glucose = data.glucose.slice(-60).map((reading) => ({
      id: reading.id,
      t: reading.t,
      kind: 'glucose' as const,
      label: `${fmtGlucose(reading.mgdl, unit)} ${unit}`,
      source: reading.source,
    }));
    const insulin = data.insulin.slice(-60).map((dose) => ({
      id: dose.id,
      t: dose.t,
      kind: 'insulin' as const,
      label: `${fmtUnits(dose.units)} ${dose.kind}`,
      source: dose.source,
    }));
    return [...glucose, ...insulin].sort((a, b) => b.t - a.t).slice(0, 18);
  }, [data.glucose, data.insulin, unit]);

  const handleFile = async (file: File) => {
    setImportError(null);
    setImported(false);
    setFilename(file.name);
    if (!/\.csv$/i.test(file.name)) {
      setSummary(null);
      setImportError('Choose a .csv export from Dexcom Clarity, LibreView, or your pump software.');
      return;
    }
    try {
      const text = await file.text();
      const result = parseImport(text);
      setSummary(result);
      if (result.glucose.length === 0 && result.insulin.length === 0) {
        setImportError('No glucose or insulin rows could be read from this file.');
      }
    } catch {
      setSummary(null);
      setImportError('The file could not be read.');
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void handleFile(file);
    event.target.value = '';
  };

  const commitImport = () => {
    if (!summary) return;
    update((draft) => {
      const seenGlucose = new Set(draft.glucose.map((reading) => Math.round(reading.t / 60000)));
      for (const reading of summary.glucose) {
        const key = Math.round(reading.t / 60000);
        if (!seenGlucose.has(key)) {
          seenGlucose.add(key);
          draft.glucose.push(reading);
        }
      }
      const seenInsulin = new Set(draft.insulin.map((dose) => `${Math.round(dose.t / 60000)}:${dose.kind}:${dose.units}`));
      for (const dose of summary.insulin) {
        const key = `${Math.round(dose.t / 60000)}:${dose.kind}:${dose.units}`;
        if (!seenInsulin.has(key)) {
          seenInsulin.add(key);
          draft.insulin.push(dose);
        }
      }
      draft.glucose.sort((a, b) => a.t - b.t);
      draft.insulin.sort((a, b) => a.t - b.t);
      draft.settings.lastNotified = null;
    });
    setImported(true);
    setSummary(null);
    setFilename('');
  };

  const addManual = (event: FormEvent) => {
    event.preventDefault();
    setManualMessage(null);
    const glucoseRaw = Number(glucoseValue);
    const insulinRaw = Number(doseUnits);
    const hasGlucose = Number.isFinite(glucoseRaw) && glucoseRaw > 0;
    const hasInsulin = Number.isFinite(insulinRaw) && insulinRaw > 0;

    if (!hasGlucose && !hasInsulin) {
      setManualMessage('Enter a glucose reading, an insulin dose, or both.');
      return;
    }

    const glucoseAt = glucoseTime ? new Date(glucoseTime).getTime() : Date.now();
    const insulinAt = doseTime ? new Date(doseTime).getTime() : Date.now();

    update((draft) => {
      if (hasGlucose) {
        const mgdl = unit === 'mmol/L' ? glucoseRaw * 18.0182 : glucoseRaw;
        if (mgdl < 20 || mgdl > 650) return;
        draft.glucose.push({ id: uid('g'), t: glucoseAt, mgdl: Math.round(mgdl), source: 'manual' });
        draft.glucose.sort((a, b) => a.t - b.t);
      }
      if (hasInsulin) {
        if (insulinRaw > 200) return;
        draft.insulin.push({ id: uid('i'), t: insulinAt, units: insulinRaw, kind: doseKind, source: 'manual' });
        draft.insulin.sort((a, b) => a.t - b.t);
      }
      draft.settings.lastNotified = null;
    });
    setGlucoseValue('');
    setDoseUnits('');
    setManualMessage('Saved to the encrypted vault.');
  };

  const removeEntry = (id: string, kind: 'glucose' | 'insulin') => {
    update((draft) => {
      if (kind === 'glucose') draft.glucose = draft.glucose.filter((reading) => reading.id !== id);
      else draft.insulin = draft.insulin.filter((dose) => dose.id !== id);
    });
  };

  const loadDemo = () => {
    const demo = generateDemoData();
    replaceData({
      profile: demo.profile,
      cycles: demo.cycles,
      glucose: demo.glucose,
      insulin: demo.insulin,
      settings: { ...data.settings, onboarded: true, demoData: true },
    });
    setImported(true);
  };

  const clearDemo = () => {
    update((draft) => {
      draft.glucose = draft.glucose.filter((reading) => reading.source !== 'demo');
      draft.insulin = draft.insulin.filter((dose) => dose.source !== 'demo');
      draft.cycles = draft.cycles.filter((cycle) => cycle.source !== 'demo');
      draft.settings.demoData = false;
    });
  };

  const downloadSample = () => {
    const start = addDays(todayKey(), -2);
    const rows = [
      'Timestamp,Event Type,Event Subtype,Glucose Value (mg/dL),Insulin Value (u)',
      `${start}T08:00:00,EGV,,112,`,
      `${start}T08:15:00,EGV,,148,`,
      `${start}T08:30:00,Insulin,Fast-Acting,,6`,
      `${start}T12:00:00,EGV,,132,`,
      `${start}T19:00:00,EGV,,171,`,
      `${start}T19:05:00,Insulin,Fast-Acting,,7`,
      `${addDays(start, 1)}T07:30:00,Insulin,Long-Acting,,22`,
    ];
    downloadText('sokericycle-sample.csv', rows.join('\n'), 'text/csv');
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="page-eyebrow">Local data</span>
          <h1>Data log</h1>
          <p className="page-sub">
            Import CGM and insulin history, add a reading by hand, or remove records. Everything is encrypted
            before it is written to disk.
          </p>
        </div>
        <div className="page-actions">
          <Badge tone="accent" icon="lock">
            {data.glucose.length.toLocaleString('en-US')} readings · {data.insulin.length} doses
          </Badge>
        </div>
      </header>

      <div className="log-tabs">
        <Tabs
          items={[
            { value: 'import', label: 'Import CSV' },
            { value: 'manual', label: 'Add manually' },
            { value: 'records', label: 'Records' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'import' && (
        <div className="grid grid-2 log-grid">
          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Step 1</span>
                <h2>Drop a CGM or insulin export</h2>
              </div>
              <Icon name="import" size={20} />
            </div>
            <div
              className={`dropzone ${dragging ? 'is-dragging' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => fileRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') fileRef.current?.click();
              }}
            >
              <span className="dropzone__icon">
                <Icon name="import" size={24} />
              </span>
              <strong>{filename || 'Choose a CSV file'}</strong>
              <span>or drag it here · Dexcom Clarity, LibreView, pump exports</span>
              <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={onPick} hidden />
            </div>

            {importError && (
              <p className="form-error" role="alert">
                <Icon name="info" size={15} />
                {importError}
              </p>
            )}

            {summary && (
              <div className="import-summary">
                <div className="import-summary__row">
                  <span>Glucose readings</span>
                  <strong>{summary.glucose.length.toLocaleString('en-US')}</strong>
                </div>
                <div className="import-summary__row">
                  <span>Insulin doses</span>
                  <strong>{summary.insulin.length}</strong>
                </div>
                <div className="import-summary__row">
                  <span>Rows scanned</span>
                  <strong>{summary.rows.toLocaleString('en-US')}</strong>
                </div>
                <div className="import-summary__row">
                  <span>Date span</span>
                  <strong>
                    {summary.firstDate && summary.lastDate
                      ? `${summary.firstDate} → ${summary.lastDate}`
                      : 'No dates'}
                  </strong>
                </div>
                {summary.warnings.length > 0 && (
                  <ul className="import-warnings">
                    {summary.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                )}
                <div className="import-summary__actions">
                  <Button onClick={commitImport} icon="check">
                    Add to vault
                  </Button>
                  <Button variant="ghost" onClick={() => setSummary(null)}>
                    Discard
                  </Button>
                </div>
              </div>
            )}

            {imported && (
              <Callout tone="sage" title="Import complete" icon="check">
                Readings were deduplicated by timestamp and encrypted into the local vault. Open the cycle map
                to see the updated correlation.
              </Callout>
            )}
          </Card>

          <div className="log-side">
            <Card>
              <span className="card-kicker">Step 2 · optional</span>
              <h2 className="card-title">Start with demo data</h2>
              <p className="card-note">
                4.5 months of synthetic CGM and insulin, built with a realistic luteal resistance ramp. Useful
                for exploring the engine before you import personal data.
              </p>
              <div className="button-row">
                <Button variant="soft" icon="spark" onClick={loadDemo}>
                  Load demo dataset
                </Button>
                {data.settings.demoData && (
                  <Button variant="ghost" icon="trash" onClick={clearDemo}>
                    Remove demo
                  </Button>
                )}
              </div>
            </Card>

            <Card>
              <span className="card-kicker">Supported formats</span>
              <h2 className="card-title">What the importer reads</h2>
              <ul className="format-list">
                <li>
                  <strong>Dexcom Clarity</strong>
                  <span>CSV export with EGV and Insulin event rows.</span>
                </li>
                <li>
                  <strong>LibreView</strong>
                  <span>Device CSV with historic/scan glucose and insulin columns.</span>
                </li>
                <li>
                  <strong>Generic CSV</strong>
                  <span>Any file with a timestamp plus glucose or insulin column.</span>
                </li>
              </ul>
              <p className="card-note">
                mmol/L values are converted to mg/dL for storage. Ambiguous dates are read as day-month-year.
                Duplicate timestamps are ignored.
              </p>
              <Button variant="ghost" size="sm" icon="download" onClick={downloadSample}>
                Download a sample CSV
              </Button>
            </Card>

            <Card>
              <div className="card-head">
                <div>
                  <span className="card-kicker">Before you trust the map</span>
                  <h2 className="card-title">Data quality</h2>
                </div>
                <Icon name="pulse" size={20} />
              </div>
              <QualityPanel report={quality} dense />
            </Card>

            <Card className="privacy-mini">
              <Icon name="shield" size={20} />
              <div>
                <strong>Import happens offline</strong>
                <p>
                  The file is parsed in this tab. No upload, no third-party analytics, no background sync.
                </p>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'manual' && (
        <div className="grid grid-2">
          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Single entry</span>
                <h2>Add a reading or dose</h2>
              </div>
            </div>
            <form className="manual-form" onSubmit={addManual}>
              <div className="form-grid">
                <Field label={`Glucose${unit === 'mmol/L' ? ' (mmol/L)' : ' (mg/dL)'}`} hint="Leave blank if not logging glucose.">
                  <Input
                    type="number"
                    step={unit === 'mmol/L' ? '0.1' : '1'}
                    min="0"
                    value={glucoseValue}
                    onChange={(event) => setGlucoseValue(event.target.value)}
                    placeholder={unit === 'mmol/L' ? '6.8' : '124'}
                  />
                </Field>
                <Field label="Reading time">
                  <Input type="datetime-local" value={glucoseTime} onChange={(event) => setGlucoseTime(event.target.value)} />
                </Field>
              </div>
              <div className="form-grid form-grid--three">
                <Field label="Insulin units" hint="Optional">
                  <Input
                    type="number"
                    step="0.05"
                    min="0"
                    value={doseUnits}
                    onChange={(event) => setDoseUnits(event.target.value)}
                    placeholder="6.5"
                  />
                </Field>
                <Field label="Dose type">
                  <Select value={doseKind} onChange={(event) => setDoseKind(event.target.value as DoseKind)}>
                    <option value="bolus">Bolus</option>
                    <option value="basal">Basal</option>
                  </Select>
                </Field>
                <Field label="Dose time">
                  <Input type="datetime-local" value={doseTime} onChange={(event) => setDoseTime(event.target.value)} />
                </Field>
              </div>
              <div className="button-row">
                <Button type="submit" icon="plus">
                  Save to vault
                </Button>
                {manualMessage && (
                  <span className="inline-message">
                    <Icon name="check" size={14} />
                    {manualMessage}
                  </span>
                )}
              </div>
            </form>
          </Card>

          <Card>
            <span className="card-kicker">Consistency matters</span>
            <h2 className="card-title">Why manual entries help</h2>
            <p className="card-note">
              The engine compares complete days. A few manual basal entries during a luteal week can be enough
              to link an otherwise glucose-only rise to insulin need.
            </p>
            <ul className="bullet-list">
              <li>Log basal as one daily total, or as pump delivery summed per day.</li>
              <li>Log bolus with the meal it covers; exact carbs are not required.</li>
              <li>Missing days reduce confidence, not the correctness of the rest.</li>
              <li>Everything you add is encrypted immediately.</li>
            </ul>
            <Callout tone="info" title="Date caveat" icon="info">
              Manual times use your device's local time zone. CGM exports are parsed the same way, so keep them
              consistent if you travel.
            </Callout>
          </Card>
        </div>
      )}

      {tab === 'records' && (
        <>
          <div className="grid grid-4">
            <Card className="stat-card">
              <span className="card-kicker">Glucose readings</span>
              <p className="big-number">{data.glucose.length.toLocaleString('en-US')}</p>
              <p className="card-note">5-minute CGM samples and manual entries.</p>
            </Card>
            <Card className="stat-card">
              <span className="card-kicker">Insulin doses</span>
              <p className="big-number">{data.insulin.length.toLocaleString('en-US')}</p>
              <p className="card-note">Basal and bolus records.</p>
            </Card>
            <Card className="stat-card">
              <span className="card-kicker">History span</span>
              <p className="big-number">
                {counts.days}
                <em>days</em>
              </p>
              <p className="card-note">
                {counts.first ? `${counts.first.toLocaleDateString('en-US')} → ${counts.last?.toLocaleDateString('en-US')}` : 'No records'}
              </p>
            </Card>
            <Card className="stat-card">
              <span className="card-kicker">Demo records</span>
              <p className="big-number">{data.settings.demoData ? 'Mixed' : 'None'}</p>
              <p className="card-note">Remove demo labels from Settings.</p>
            </Card>
          </div>

          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Recent</span>
                <h2>Latest 18 entries</h2>
              </div>
              <Badge tone="neutral" icon="lock">
                encrypted at rest
              </Badge>
            </div>
            {recent.length === 0 ? (
              <EmptyState icon="import" title="No records yet" body="Import a CSV or add a reading manually." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Value</th>
                      <th>Time</th>
                      <th>Source</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <Badge tone={entry.kind === 'glucose' ? 'accent' : 'sage'}>
                            {entry.kind === 'glucose' ? 'Glucose' : 'Insulin'}
                          </Badge>
                        </td>
                        <td className="cell-strong">{entry.label}</td>
                        <td>{formatDateTime(entry.t)}</td>
                        <td className="cell-muted">{entry.source}</td>
                        <td className="cell-actions">
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm"
                            aria-label={`Delete ${entry.label}`}
                            onClick={() => removeEntry(entry.id, entry.kind)}
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="table-note">
              Showing the most recent entries only. Deleting a record is immediate and cannot be undone.
            </p>
          </Card>
        </>
      )}

      <Card className="danger-zone">
        <div>
          <span className="card-kicker">Careful</span>
          <h2 className="card-title">Remove all glucose history</h2>
          <p className="card-note">Keeps your profile and cycle entries; clears every CGM reading.</p>
        </div>
        <Button
          variant="danger"
          icon="trash"
          disabled={data.glucose.length === 0}
          onClick={() => {
            update((draft) => {
              draft.glucose = [];
              draft.settings.lastNotified = null;
            });
          }}
        >
          Clear readings
        </Button>
      </Card>

      <p className="page-fineprint">
        Last CGM entry: {data.glucose.length > 0 ? formatTime(data.glucose[data.glucose.length - 1].t) : '—'} ·
        vault updated locally · no network requests made on this page.
      </p>
    </div>
  );
}
