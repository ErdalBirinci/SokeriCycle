import type { ReactNode } from 'react';
import type { Phase, Profile } from '../lib/types';
import type { DailyPoint, DayMetric, HeatRow } from '../lib/engine';
import { PHASE_COLOR, PHASE_LABEL, PHASE_TEXT, formatDate } from '../lib/dates';
import { phaseBlocks } from '../lib/cycle';
import { fmtGlucose, fmtRatio, fmtUnits, toDisplayGlucose } from '../lib/format';

const MUTED = '#8A8F99';
const GRID = '#EDE8DD';
const ACCENT = '#7A2E4A';
const SAGE = '#4F7A64';

function roundedTopRect(x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.min(radius, width / 2, height));
  return `M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${
    x + width
  },${y + r} L${x + width},${y + height} Z`;
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="legend">
      {items.map((item) => (
        <span key={item.label} className="legend__item">
          <i style={{ background: item.color, borderStyle: item.dashed ? 'dashed' : 'solid' }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

export function CycleRing({
  cycleDay,
  cycleLength,
  periodLength,
  lutealLength,
  size = 190,
}: {
  cycleDay: number;
  cycleLength: number;
  periodLength: number;
  lutealLength: number;
  size?: number;
}) {
  const center = 80;
  const radius = 60;
  const blocks = phaseBlocks(cycleLength, periodLength, lutealLength);
  const angle = (day: number) => ((day - 1) / cycleLength) * 360 - 90;
  const polar = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return { x: center + radius * Math.cos(rad), y: center + radius * Math.sin(rad) };
  };
  const arc = (start: number, end: number) => {
    const from = polar(start + 1);
    const to = polar(end - 1);
    const large = end - start > 180 ? 1 : 0;
    return `M ${from.x} ${from.y} A ${radius} ${radius} 0 ${large} 1 ${to.x} ${to.y}`;
  };
  const markerAngle = angle(cycleDay + 0.5);
  const marker = polar(markerAngle);
  const phase = cycleDay <= periodLength ? 'Menstrual' : cycleDay > cycleLength - lutealLength ? 'Luteal' : 'Follicular';

  return (
    <svg
      viewBox="0 0 160 160"
      width={size}
      height={size}
      role="img"
      aria-label={`Cycle day ${cycleDay} of ${cycleLength}, ${phase} phase`}
      className="cycle-ring"
    >
      <circle cx={center} cy={center} r={radius} fill="none" stroke="#F1ECE2" strokeWidth="9" />
      {blocks.map((block) => (
        <path
          key={block.phase}
          d={arc(angle(block.start), angle(block.end + 1))}
          fill="none"
          stroke={PHASE_COLOR[block.phase]}
          strokeWidth="9"
          strokeLinecap="round"
          opacity={0.9}
        />
      ))}
      <circle cx={marker.x} cy={marker.y} r="9" fill="#FBFAF6" />
      <circle cx={marker.x} cy={marker.y} r="5" fill={ACCENT} />
      <text x="80" y="76" textAnchor="middle" className="ring-day">
        {cycleDay}
      </text>
      <text x="80" y="93" textAnchor="middle" className="ring-caption">
        of {cycleLength} days
      </text>
      <text x="80" y="110" textAnchor="middle" className="ring-phase">
        {phase}
      </text>
    </svg>
  );
}

export function CycleMapChart({
  days,
  threshold,
  cycleLength,
  periodLength,
  lutealLength,
  height = 260,
}: {
  days: DayMetric[];
  threshold: number;
  cycleLength: number;
  periodLength: number;
  lutealLength: number;
  height?: number;
}) {
  const W = 880;
  const H = height;
  const pad = { top: 26, right: 18, bottom: 40, left: 48 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const maxDay = Math.max(cycleLength, Math.min(35, days.length));
  const values = days.map((day) => day.signal).filter((value): value is number => value != null);
  const peak = Math.max(0.32, ...values.map((value) => value)) * 1.12;
  const floor = Math.min(-0.06, ...values);
  const y = (value: number) => pad.top + plotH - ((value - floor) / (peak - floor)) * plotH;
  const barWidth = plotW / maxDay;
  const block = phaseBlocks(cycleLength, periodLength, lutealLength);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Insulin need by cycle day">
      <defs>
        <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8A3555" />
          <stop offset="100%" stopColor="#A85C77" />
        </linearGradient>
      </defs>

      {block.map((item) => {
        const startX = pad.left + (item.start - 1) * barWidth;
        const endX = pad.left + item.end * barWidth;
        return (
          <g key={item.phase}>
            <rect
              x={startX}
              y={pad.top}
              width={endX - startX}
              height={plotH}
              fill={PHASE_COLOR[item.phase]}
              opacity={0.055}
            />
            <text
              x={startX + (endX - startX) / 2}
              y={pad.top - 9}
              textAnchor="middle"
              fontSize="9.5"
              letterSpacing="1.3"
              fill={MUTED}
            >
              {PHASE_LABEL[item.phase].toUpperCase()}
            </text>
          </g>
        );
      })}

      {[0, 0.15, 0.3, 0.45].map((tick) =>
        tick <= peak ? (
          <g key={tick}>
            <line x1={pad.left} x2={W - pad.right} y1={y(tick)} y2={y(tick)} stroke={GRID} strokeWidth="1" />
            <text x={pad.left - 10} y={y(tick) + 4} textAnchor="end" fontSize="10" fill={MUTED}>
              {tick === 0 ? 'base' : `+${Math.round(tick * 100)}%`}
            </text>
          </g>
        ) : null,
      )}

      <line
        x1={pad.left}
        x2={W - pad.right}
        y1={y(threshold / 100)}
        y2={y(threshold / 100)}
        stroke={ACCENT}
        strokeWidth="1.2"
        strokeDasharray="5 5"
        opacity="0.55"
      />
      <text x={W - pad.right} y={y(threshold / 100) - 6} textAnchor="end" fontSize="9.5" fill={ACCENT}>
        threshold +{threshold}%
      </text>

      {days.slice(0, maxDay).map((day) => {
        const signal = day.signal;
        if (signal == null) {
          return (
            <circle
              key={day.cycleDay}
              cx={pad.left + (day.cycleDay - 0.5) * barWidth}
              cy={pad.top + plotH - 2}
              r="1.4"
              fill="#D6CFC0"
            />
          );
        }
        const top = y(Math.max(signal, 0));
        const zero = y(0);
        const barHeight = Math.max(2, Math.abs(zero - top));
        const x = pad.left + (day.cycleDay - 1) * barWidth + barWidth * 0.18;
        const width = barWidth * 0.64;
        const elevated = signal >= threshold / 100;
        return (
          <g key={day.cycleDay}>
            <path
              d={roundedTopRect(x, top, width, barHeight, 2.5)}
              fill={elevated ? 'url(#barGradient)' : '#DCD5C6'}
              opacity={day.daysObserved === 0 ? 0.35 : 1}
            >
              <title>
                {`Day ${day.cycleDay} · ${fmtRatio(signal)} insulin need · ${day.daysObserved} day${
                  day.daysObserved === 1 ? '' : 's'
                } observed`}
              </title>
            </path>
            {day.cycleDay % 7 === 0 && (
              <text
                x={pad.left + (day.cycleDay - 0.5) * barWidth}
                y={H - 18}
                textAnchor="middle"
                fontSize="10"
                fill={MUTED}
              >
                {day.cycleDay}
              </text>
            )}
          </g>
        );
      })}

      <line x1={pad.left} x2={W - pad.right} y1={y(0)} y2={y(0)} stroke="#CFC7B7" strokeWidth="1" />
      <text x={pad.left - 10} y={y(0) + 4} textAnchor="end" fontSize="10" fill={MUTED}>
        0%
      </text>
      <text x={W - pad.right} y={H - 2} textAnchor="end" fontSize="9.5" fill={MUTED}>
        cycle day
      </text>
    </svg>
  );
}

export function GlucoseCycleChart({
  days,
  profile,
  height = 220,
}: {
  days: DayMetric[];
  profile: Profile;
  height?: number;
}) {
  const W = 560;
  const H = height;
  const pad = { top: 18, right: 16, bottom: 30, left: 44 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const maxDay = Math.max(profile.cycleLength, Math.min(35, days.length));
  const values = days.map((day) => day.meanGlucose).filter((value): value is number => value != null);
  if (values.length === 0) return null;
  const min = Math.min(profile.targetLow - 10, ...values);
  const max = Math.max(profile.targetHigh + 10, ...values);
  const y = (value: number) => pad.top + plotH - ((value - min) / (max - min)) * plotH;
  const x = (day: number) => pad.left + ((day - 0.5) / maxDay) * plotW;

  const points = days
    .slice(0, maxDay)
    .filter((day) => day.meanGlucose != null)
    .map((day) => ({ x: x(day.cycleDay), y: y(day.meanGlucose as number), day }));

  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Mean glucose by cycle day">
      <rect
        x={pad.left}
        y={y(profile.targetHigh)}
        width={plotW}
        height={Math.max(0, y(profile.targetLow) - y(profile.targetHigh))}
        fill={SAGE}
        opacity="0.08"
      />
      {[profile.targetLow, profile.targetHigh].map((value) => (
        <line
          key={value}
          x1={pad.left}
          x2={W - pad.right}
          y1={y(value)}
          y2={y(value)}
          stroke={SAGE}
          strokeDasharray="4 4"
          opacity="0.45"
        />
      ))}
      <path d={path} fill="none" stroke={ACCENT} strokeWidth="2" strokeLinejoin="round" />
      {points.map((point) => (
        <circle key={point.day.cycleDay} cx={point.x} cy={point.y} r="3" fill={ACCENT}>
          <title>{`Day ${point.day.cycleDay} · ${fmtGlucose(point.day.meanGlucose, 'mg/dL')} mg/dL`}</title>
        </circle>
      ))}
      <text x={pad.left - 8} y={y(profile.targetHigh) + 4} textAnchor="end" fontSize="9.5" fill={MUTED}>
        {profile.targetHigh}
      </text>
      <text x={pad.left - 8} y={y(profile.targetLow) + 4} textAnchor="end" fontSize="9.5" fill={MUTED}>
        {profile.targetLow}
      </text>
      {days
        .filter((day) => day.cycleDay % 7 === 0)
        .map((day) => (
          <text key={day.cycleDay} x={x(day.cycleDay)} y={H - 8} textAnchor="middle" fontSize="10" fill={MUTED}>
            {day.cycleDay}
          </text>
        ))}
    </svg>
  );
}

export function InsulinCycleChart({
  days,
  baselineUnits,
  height = 220,
}: {
  days: DayMetric[];
  baselineUnits: number | null;
  height?: number;
}) {
  const W = 560;
  const H = height;
  const pad = { top: 18, right: 16, bottom: 30, left: 44 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const maxDay = Math.max(28, Math.min(35, days.length));
  const totals = days.map((day) => (day.basalUnits ?? 0) + (day.bolusUnits ?? 0));
  const max = Math.max(...totals, baselineUnits ?? 0, 10) * 1.15;
  const y = (value: number) => pad.top + plotH - (value / max) * plotH;
  const barWidth = plotW / maxDay;
  const hasData = days.some((day) => day.basalUnits != null || day.bolusUnits != null);
  if (!hasData) return null;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Daily insulin by cycle day">
      {[0, 0.5, 1].map((fraction) => (
        <line
          key={fraction}
          x1={pad.left}
          x2={W - pad.right}
          y1={y(max * fraction * 0.85)}
          y2={y(max * fraction * 0.85)}
          stroke={GRID}
        />
      ))}
      {days.slice(0, maxDay).map((day) => {
        if (day.basalUnits == null && day.bolusUnits == null) return null;
        const basal = day.basalUnits ?? 0;
        const bolus = day.bolusUnits ?? 0;
        const x = pad.left + (day.cycleDay - 1) * barWidth + barWidth * 0.2;
        const width = barWidth * 0.6;
        const basalHeight = Math.max(0, plotH - (basal / max) * plotH);
        const bolusHeight = Math.max(0, (bolus / max) * plotH);
        return (
          <g key={day.cycleDay}>
            <rect x={x} y={y(basal) } width={width} height={basalHeight} fill="#C7D5CB" rx="2">
              <title>{`Day ${day.cycleDay} · basal ${fmtUnits(basal)}`}</title>
            </rect>
            <rect x={x} y={y(basal + bolus)} width={width} height={bolusHeight} fill="#B5758C" rx="2">
              <title>{`Day ${day.cycleDay} · bolus ${fmtUnits(bolus)}`}</title>
            </rect>
          </g>
        );
      })}
      {baselineUnits != null && (
        <>
          <line
            x1={pad.left}
            x2={W - pad.right}
            y1={y(baselineUnits)}
            y2={y(baselineUnits)}
            stroke={ACCENT}
            strokeDasharray="5 4"
            opacity="0.6"
          />
          <text x={W - pad.right} y={y(baselineUnits) - 5} textAnchor="end" fontSize="9.5" fill={ACCENT}>
            follicular baseline {baselineUnits.toFixed(1)} U
          </text>
        </>
      )}
      {days
        .filter((day) => day.cycleDay % 7 === 0)
        .map((day) => (
          <text
            key={day.cycleDay}
            x={pad.left + (day.cycleDay - 0.5) * barWidth}
            y={H - 8}
            textAnchor="middle"
            fontSize="10"
            fill={MUTED}
          >
            {day.cycleDay}
          </text>
        ))}
    </svg>
  );
}

export function GlucoseTimeline({
  points,
  profile,
  height = 220,
}: {
  points: DailyPoint[];
  profile: Profile;
  height?: number;
}) {
  const W = 880;
  const H = height;
  const pad = { top: 18, right: 18, bottom: 42, left: 44 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const known = points.filter((point) => point.glucose != null).map((point) => point.glucose as number);
  const min = Math.min(60, ...known) - 10;
  const max = Math.max(210, ...known) + 15;
  const y = (value: number) => pad.top + plotH - ((value - min) / (max - min)) * plotH;
  const x = (index: number) => pad.left + (index / Math.max(1, points.length - 1)) * plotW;

  const segments: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];
  points.forEach((point, index) => {
    if (point.glucose == null) {
      if (current.length > 1) segments.push(current);
      current = [];
    } else {
      current.push({ x: x(index), y: y(point.glucose) });
    }
  });
  if (current.length > 1) segments.push(current);

  const path = segments
    .map((segment) => segment.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' '))
    .join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Mean glucose over the last 30 days">
      <rect
        x={pad.left}
        y={y(profile.targetHigh)}
        width={plotW}
        height={Math.max(0, y(profile.targetLow) - y(profile.targetHigh))}
        fill={SAGE}
        opacity="0.09"
      />
      {[profile.targetLow, profile.targetHigh].map((value) => (
        <line
          key={value}
          x1={pad.left}
          x2={W - pad.right}
          y1={y(value)}
          y2={y(value)}
          stroke={SAGE}
          strokeDasharray="4 4"
          opacity="0.5"
        />
      ))}
      <path d={path} fill="none" stroke={ACCENT} strokeWidth="2" strokeLinejoin="round" />
      {points.map((point, index) =>
        point.glucose != null ? (
          <circle key={point.date} cx={x(index)} cy={y(point.glucose)} r="2.4" fill={ACCENT}>
            <title>{`${formatDate(point.date, 'short')} · ${Math.round(point.glucose)} mg/dL${
              point.cycleDay ? ` · cycle day ${point.cycleDay}` : ''
            }`}</title>
          </circle>
        ) : null,
      )}
      {points.map((point, index) =>
        point.phase ? (
          <rect
            key={`phase-${point.date}`}
            x={x(index) - 2.5}
            y={H - 30}
            width="5"
            height="6"
            rx="1.5"
            fill={PHASE_COLOR[point.phase]}
            opacity="0.85"
          >
            <title>{`${formatDate(point.date, 'medium')} · ${PHASE_LABEL[point.phase]}${
              point.cycleDay ? ` · day ${point.cycleDay}` : ''
            }`}</title>
          </rect>
        ) : null,
      )}
      {points.map((point, index) =>
        index % 7 === 0 ? (
          <text key={`label-${point.date}`} x={x(index)} y={H - 10} textAnchor="middle" fontSize="9.5" fill={MUTED}>
            {formatDate(point.date, 'short')}
          </text>
        ) : null,
      )}
      <text x={pad.left - 8} y={y(profile.targetHigh) + 4} textAnchor="end" fontSize="9.5" fill={MUTED}>
        {profile.targetHigh}
      </text>
      <text x={pad.left - 8} y={y(profile.targetLow) + 4} textAnchor="end" fontSize="9.5" fill={MUTED}>
        {profile.targetLow}
      </text>
    </svg>
  );
}

export function UpliftHeatmap({ rows, unitLabel }: { rows: HeatRow[]; unitLabel?: string }) {
  if (rows.length === 0) return null;
  const columns = Math.max(...rows.map((row) => row.cells.length));
  return (
    <div className="heatmap">
      <div className="heatmap__scroll">
        <div className="heatmap__grid" style={{ gridTemplateColumns: `56px repeat(${columns}, minmax(16px, 1fr))` }}>
          <span className="heatmap__corner" />
          {Array.from({ length: columns }, (_, index) => (
            <span key={index} className="heatmap__collabel">
              {(index + 1) % 7 === 0 ? index + 1 : ''}
            </span>
          ))}
          {rows.map((row) => (
            <FragmentRow key={row.start} row={row} columns={columns} />
          ))}
        </div>
      </div>
      <div className="heatmap__legend">
        <span>lower need</span>
        <i style={{ background: 'rgba(79,122,100,.22)' }} />
        <i style={{ background: '#F4EFE6' }} />
        <i style={{ background: 'rgba(122,46,74,.18)' }} />
        <i style={{ background: 'rgba(122,46,74,.34)' }} />
        <i style={{ background: 'rgba(122,46,74,.55)' }} />
        <span>higher need</span>
        {unitLabel && <em>{unitLabel}</em>}
      </div>
    </div>
  );
}

function FragmentRow({ row, columns }: { row: HeatRow; columns: number }) {
  const cells: ReactNode[] = [];
  for (let index = 0; index < columns; index += 1) {
    const value = row.cells[index];
    if (value == null) {
      cells.push(<span key={index} className="heatmap__cell heatmap__cell--empty" />);
    } else {
      const opacity = Math.min(0.6, 0.12 + Math.abs(value) * 1.25);
      const background =
        value >= 0 ? `rgba(122,46,74,${opacity.toFixed(2)})` : `rgba(79,122,100,${(opacity * 0.7).toFixed(2)})`;
      cells.push(
        <span
          key={index}
          className="heatmap__cell"
          style={{ background }}
          title={`${formatDate(row.start, 'short')} · day ${index + 1} · ${fmtRatio(value)}`}
        />,
      );
    }
  }
  return (
    <>
      <span className="heatmap__rowlabel">{formatDate(row.start, 'short')}</span>
      {cells}
    </>
  );
}

export function Sparkline({ values, color = ACCENT, width = 120, height = 34 }: { values: number[]; color?: string; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const path = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - ((value - min) / range) * (height - 4) - 2;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="sparkline">
      <path d={path} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function NeedScale({ score }: { score: number | null }) {
  const value = score ?? 50;
  const tone = value >= 75 ? 'high' : value >= 60 ? 'watch' : 'steady';
  return (
    <div className={`need-scale need-scale--${tone}`}>
      <div className="need-scale__track">
        <span style={{ left: `${Math.min(96, Math.max(2, value))}%` }} />
      </div>
      <div className="need-scale__labels">
        <span>Lower need</span>
        <span>Follicular baseline</span>
        <span>Higher need</span>
      </div>
    </div>
  );
}

export function PhaseChip({ phase }: { phase: Phase }) {
  return (
    <span className="phase-chip" style={{ color: PHASE_TEXT[phase], borderColor: `${PHASE_COLOR[phase]}55` }}>
      <i style={{ background: PHASE_COLOR[phase] }} />
      {PHASE_LABEL[phase]}
    </span>
  );
}

export function GlucoseValue({ mgdl, unit, className }: { mgdl: number | null; unit: 'mg/dL' | 'mmol/L'; className?: string }) {
  return (
    <span className={className}>
      {fmtGlucose(mgdl, unit)}
      <em>{unit === 'mmol/L' ? ' mmol/L' : ' mg/dL'}</em>
    </span>
  );
}

export function toUnit(mgdl: number, unit: 'mg/dL' | 'mmol/L'): number {
  return unit === 'mmol/L' ? toDisplayGlucose(mgdl, unit) : mgdl;
}
