/**
 * Imports the checked-in vendor-format fixtures and asserts the importer's
 * contract. The fixtures are synthetic, not patient data.
 *
 * Run: bun run verify:fixtures
 */
import { readFileSync } from 'node:fs';
import { parseImport } from '../src/lib/csv';

const root = new URL('../fixtures/', import.meta.url);
let failures = 0;

function check(label: string, condition: boolean, detail = ''): void {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function fixture(name: string): string {
  return readFileSync(new URL(name, root), 'utf8');
}

console.log('Dexcom Clarity fixture');
{
  const result = parseImport(fixture('dexcom-clarity-sample.csv'));
  check('reads glucose readings', result.glucose.length === 22, `got ${result.glucose.length}`);
  check('reads bolus and basal doses', result.insulin.length === 6, `got ${result.insulin.length}`);
  check('classifies long-acting as basal', result.insulin.filter((dose) => dose.kind === 'basal').length === 2);
  check('ignores calibration rows without a value', result.glucose.every((reading) => reading.mgdl > 20));
  check('keeps readings in mg/dL', result.glucose.every((reading) => reading.source === 'cgm') && result.glucose[0].mgdl === 128);
  check('reports a date span', result.firstDate === '2026-11-02' && result.lastDate === '2026-11-03', `${result.firstDate} → ${result.lastDate}`);
  check('does not flag mmol conversion', !result.warnings.some((warning) => warning.includes('mmol')));
}

console.log('LibreView fixture');
{
  const result = parseImport(fixture('libreview-sample.csv'));
  check('skips the preamble and reads glucose', result.glucose.length === 21, `got ${result.glucose.length}`);
  check('reads rapid and long acting insulin', result.insulin.length === 5, `got ${result.insulin.length}`);
  check('classifies long-acting as basal', result.insulin.filter((dose) => dose.kind === 'basal').length === 2);
  check('reads scan glucose when historic is empty', result.glucose.some((reading) => reading.mgdl === 138));
  check('day-month-year timestamps stay local', result.firstDate === '2026-11-02', String(result.firstDate));
}

console.log('Generic mmol/L fixture');
{
  const result = parseImport(fixture('generic-mmol-sample.csv'));
  check('reads mmol glucose', result.glucose.length === 14, `got ${result.glucose.length}`);
  check('converts to mg/dL', result.glucose[0].mgdl === 106, String(result.glucose[0]?.mgdl));
  check('records the conversion warning', result.warnings.some((warning) => warning.includes('mmol')));
  check("reads bolus units", result.insulin.length === 4, `got ${result.insulin.length}`);
}

console.log('Rejects unusable input');
{
  const result = parseImport('a,b,c\n1,2,3');
  check('explains a missing header', result.warnings.some((warning) => warning.includes('header')));
}

if (failures > 0) {
  console.error(`\n${failures} fixture check${failures === 1 ? '' : 's'} failed.`);
  process.exit(1);
}
console.log('\nAll fixture checks passed.');
