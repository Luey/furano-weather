import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { toResort } from './update-resort.mjs';

const sample = () => JSON.parse(readFileSync(new URL('./furapuri.sample.json', import.meta.url)));
const at = new Date('2026-12-24T02:21:05Z');
const lift = (r, id) => r.lifts.find((l) => l.id === id);
const run = (r, id) => r.runs.find((x) => x.id === id).status;

test('reads lifts, runs and depths', () => {
  const r = toResort(sample(), at);
  assert.deepEqual([r.date, r.time, r.depth], ['2026-12-24', '11:21', { top: 100, base: 60 }]);
  assert.equal(r.lifts.filter((l) => l.open).length, 8);
  assert.equal(lift(r, 'link').hours, '9:00–15:10');
  assert.equal(lift(r, 'gondola').open, false);
});
test('a run is part open when only some sections are closed', () => {
  const r = toResort(sample(), at);
  assert.deepEqual(['A1', 'F4', 'A3'].map((id) => run(r, id)), ['open', 'part', 'closed']);
});
test('an ungroomed section still counts as open', () => assert.equal(run(toResort(sample(), at), 'E1'), 'open'));
test('a run missing from the report is closed and listed', () => {
  const r = toResort(sample(), at);
  assert.equal(run(r, 'K4'), 'closed');
  assert.deepEqual(r.unreported, ['K4']);
});
test('says why a lift is closed', () => {
  const d = sample(); d.lgrs.find((l) => l.id === 'A').status = 2;
  assert.equal(lift(toResort(d, at), 'ropeway').reason, 'high wind');
});
for (const [name, spoil] of Object.entries({
  'a missing lift': (d) => d.lgrs.shift(),
  'odd hours': (d) => { d.lgrs[0].operating_hours = '<b>soon</b>'; },
  'no runs': (d) => { d.courses = []; },
  'no depth': (d) => { d.weathers[0].snowbase = ''; },
  'an empty file': (d) => { for (const k in d) delete d[k]; },
})) test(`refuses ${name}`, () => { const d = sample(); spoil(d); assert.throws(() => toResort(d, at), /Unexpected lift data/); });
test('refuses a missing modified time', () => assert.throws(() => toResort(sample(), new Date('')), /modified/));
