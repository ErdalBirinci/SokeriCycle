import { useMemo, useState, type FormEvent } from 'react';
import { Logo } from '../components/Logo';
import { Icon } from '../components/Icons';
import { Button, Field, Input, Select } from '../components/ui';
import { addDays, todayKey } from '../lib/dates';
import { generateDemoData } from '../lib/demo';
import { uid } from '../lib/format';
import { navigate } from '../lib/router';
import { useSession } from '../lib/store';
import type { Profile } from '../lib/types';

export function Onboarding() {
  const { data, update, replaceData } = useSession();
  const existing = data.profile;
  const today = todayKey();

  const [name, setName] = useState(existing?.name && existing.name !== 'Demo profile' ? existing.name : '');
  const [diagnosisYear, setDiagnosisYear] = useState(existing?.diagnosisYear ? String(existing.diagnosisYear) : '');
  const [cycleLength, setCycleLength] = useState(String(existing?.cycleLength ?? 28));
  const [periodLength, setPeriodLength] = useState(String(existing?.periodLength ?? 5));
  const [lutealLength, setLutealLength] = useState(String(existing?.lutealLength ?? 14));
  const [lastPeriod, setLastPeriod] = useState(
    data.cycles[0]?.startDate ?? addDays(today, -Math.max(1, (existing?.cycleLength ?? 28) - 8)),
  );
  const [basal, setBasal] = useState(String(existing?.basalDailyUnits ?? 22));
  const [ic, setIc] = useState(String(existing?.icRatio ?? 10));
  const [isf, setIsf] = useState(String(existing?.isf ?? 50));
  const [targetLow, setTargetLow] = useState(String(existing?.targetLow ?? 70));
  const [targetHigh, setTargetHigh] = useState(String(existing?.targetHigh ?? 180));
  const [unit, setUnit] = useState<'mg/dL' | 'mmol/L'>(data.settings.unit);
  const [formError, setFormError] = useState<string | null>(null);

  const cycleNumber = useMemo(() => Number(cycleLength) || 28, [cycleLength]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    const cycle = Number(cycleLength);
    const period = Number(periodLength);
    const luteal = Number(lutealLength);
    if (!Number.isFinite(cycle) || cycle < 21 || cycle > 45) {
      setFormError('Average cycle length should be between 21 and 45 days.');
      return;
    }
    if (!Number.isFinite(period) || period < 1 || period > 10) {
      setFormError('Bleeding length should be between 1 and 10 days.');
      return;
    }
    if (!Number.isFinite(luteal) || luteal < 9 || luteal > 17 || luteal >= cycle - 7) {
      setFormError('Luteal phase length should be between 9 and 17 days, and shorter than the cycle.');
      return;
    }
    const profile: Profile = {
      name: name.trim() || 'You',
      cycleLength: cycle,
      periodLength: period,
      lutealLength: luteal,
      basalDailyUnits: Math.max(0, Number(basal) || 0),
      icRatio: Math.max(1, Number(ic) || 10),
      isf: Math.max(1, Number(isf) || 50),
      targetLow: Math.min(Number(targetLow) || 70, Number(targetHigh) || 180),
      targetHigh: Math.max(Number(targetLow) || 70, Number(targetHigh) || 180),
      diagnosisYear: diagnosisYear ? Number(diagnosisYear) : null,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    update((draft) => {
      draft.profile = profile;
      draft.settings.unit = unit;
      draft.settings.onboarded = true;
      const start = lastPeriod || addDays(today, -8);
      if (!draft.cycles.some((entry) => entry.startDate === start)) {
        draft.cycles = [{ id: uid('cycle'), startDate: start, source: 'user' }, ...draft.cycles];
      }
    });
    navigate('/app');
  };

  const loadDemo = () => {
    const demo = generateDemoData();
    replaceData({
      profile: demo.profile,
      cycles: demo.cycles,
      glucose: demo.glucose,
      insulin: demo.insulin,
      settings: { ...data.settings, unit: 'mg/dL', onboarded: true, demoData: true },
    });
    navigate('/app');
  };

  return (
    <div className="onboarding">
      <header className="onboarding__top">
        <a href="#/" aria-label="SokeriCycle home">
          <Logo size={28} />
        </a>
        <span className="onboarding__step">
          <Icon name="lock" size={14} />
          Encrypted setup · step 1 of 1
        </span>
      </header>

      <div className="onboarding__intro">
        <span className="eyebrow eyebrow--accent">Your baseline</span>
        <h1>Set the reference the engine measures against.</h1>
        <p>
          SokeriCycle compares each cycle day with your own follicular phase — not with a population average.
          These numbers stay encrypted in this browser.
        </p>
      </div>

      <form className="onboarding__form" onSubmit={save}>
        <section className="form-section">
          <div className="form-section__head">
            <span className="form-section__num">01</span>
            <div>
              <h2>Profile</h2>
              <p>Optional details used only in your clinician report.</p>
            </div>
          </div>
          <div className="form-grid">
            <Field label="Name or initials" hint="Shown on the dashboard and report.">
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Alex" />
            </Field>
            <Field label="Diagnosis year" hint="Helps contextualize the report for your care team.">
              <Input
                type="number"
                min="1940"
                max={new Date().getFullYear()}
                value={diagnosisYear}
                onChange={(event) => setDiagnosisYear(event.target.value)}
                placeholder="2016"
              />
            </Field>
          </div>
        </section>

        <section className="form-section">
          <div className="form-section__head">
            <span className="form-section__num">02</span>
            <div>
              <h2>Cycle</h2>
              <p>Used to assign every CGM reading to a cycle day and phase.</p>
            </div>
          </div>
          <div className="form-grid form-grid--three">
            <Field label="Last period start" hint="First day of your most recent bleeding.">
              <Input type="date" value={lastPeriod} max={today} onChange={(event) => setLastPeriod(event.target.value)} required />
            </Field>
            <Field label="Average cycle" suffix="days" hint="21–45">
              <Input
                type="number"
                min="21"
                max="45"
                value={cycleLength}
                onChange={(event) => setCycleLength(event.target.value)}
                required
              />
            </Field>
            <Field label="Bleeding length" suffix="days" hint="Typical 3–7">
              <Input
                type="number"
                min="1"
                max="10"
                value={periodLength}
                onChange={(event) => setPeriodLength(event.target.value)}
                required
              />
            </Field>
            <Field label="Luteal phase" suffix="days" hint={`Ovulation predicted around day ${Math.max(10, cycleNumber - Number(lutealLength || 14))}`}>
              <Input
                type="number"
                min="9"
                max="17"
                value={lutealLength}
                onChange={(event) => setLutealLength(event.target.value)}
                required
              />
            </Field>
            <Field label="Glucose unit">
              <Select value={unit} onChange={(event) => setUnit(event.target.value as 'mg/dL' | 'mmol/L')}>
                <option value="mg/dL">mg/dL</option>
                <option value="mmol/L">mmol/L</option>
              </Select>
            </Field>
          </div>
        </section>

        <section className="form-section">
          <div className="form-section__head">
            <span className="form-section__num">03</span>
            <div>
              <h2>Therapy baseline</h2>
              <p>Optional. Used to translate a percentage shift into approximate units.</p>
            </div>
          </div>
          <div className="form-grid form-grid--three">
            <Field label="Daily basal" suffix="U">
              <Input type="number" min="0" step="0.05" value={basal} onChange={(event) => setBasal(event.target.value)} />
            </Field>
            <Field label="Insulin-to-carb ratio" suffix="g/U">
              <Input type="number" min="1" step="0.5" value={ic} onChange={(event) => setIc(event.target.value)} />
            </Field>
            <Field label="Insulin sensitivity" suffix="mg/dL per U">
              <Input type="number" min="1" value={isf} onChange={(event) => setIsf(event.target.value)} />
            </Field>
            <Field label="Target low" suffix={unit}>
              <Input type="number" value={targetLow} onChange={(event) => setTargetLow(event.target.value)} />
            </Field>
            <Field label="Target high" suffix={unit}>
              <Input type="number" value={targetHigh} onChange={(event) => setTargetHigh(event.target.value)} />
            </Field>
          </div>
        </section>

        {formError && (
          <p className="form-error" role="alert">
            <Icon name="info" size={15} />
            {formError}
          </p>
        )}

        <div className="onboarding__actions">
          <Button type="submit" size="lg" iconRight="arrow">
            Create my map
          </Button>
          <Button type="button" variant="outline" size="lg" icon="spark" onClick={loadDemo}>
            Explore with demo data
          </Button>
        </div>
        <p className="onboarding__fine">
          The demo loads 4.5 months of synthetic CGM and insulin records so you can see the analysis before
          importing your own. Demo records are labeled and can be removed in Settings.
        </p>
      </form>
    </div>
  );
}
