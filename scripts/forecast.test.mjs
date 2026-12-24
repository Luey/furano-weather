import test from 'node:test';
import assert from 'node:assert/strict';
import { freezingAt, rainAt, toDays, windAt } from '../forecast.js';
import { metToOpenMeteo } from '../met.js';

// One hour of air: [pressure, altitude, temperature, wind].
const hour = (...rows) => Object.assign({ wind_speed_10m: [10] }, ...rows.map(([p, alt, t, w]) => ({
  [`geopotential_height_${p}hPa`]: [alt], [`temperature_${p}hPa`]: [t], [`wind_speed_${p}hPa`]: [w],
})));

test('freezing altitude is read between the two heights either side of 0°', () => {
  assert.equal(freezingAt(hour([1000, 100, 4], [950, 500, 1], [925, 700, -1]), 0), 600);
});
test('a warm layer above cold ground counts, because snow melts in it', () => {
  assert.equal(freezingAt(hour([1000, 100, -2], [950, 500, 2], [925, 900, -2]), 0), 700);
});
test('freezing altitude is 0 when all the air is freezing, and unknown without readings', () => {
  assert.equal(freezingAt(hour([1000, 100, -1], [950, 500, -4]), 0), 0);
  assert.equal(freezingAt(hour(), 0), null);
});
test('freezing altitude skips heights JMA leaves out after three days', () => {
  assert.equal(freezingAt(hour([1000, 100, 2], [950, null, null], [925, 700, -1]), 0), 500);
});
test('summit wind is read between the heights either side of it', () => {
  assert.equal(windAt(hour([925, 800, 0, 20], [900, 1000, 0, 40], [850, 1400, 0, 60]), 0, 1100), 45);
});
test('summit wind falls back to the ground wind without readings from higher up', () => {
  assert.equal(windAt(hour(), 0, 1074), 10);
});
test('rain is what is left after the snow, ignoring rounding crumbs', () => {
  const at = (precipitation, snowfall) => rainAt({ precipitation: [precipitation], snowfall: [snowfall] }, 0);
  assert.equal(at(2, 0), 2);
  assert.equal(at(1, 0.7), 0);
  assert.equal(at(0.1, 0), 0.1);
  assert.equal(at(3, 0.7), 2);
  assert.equal(at(null, null), null);
});

const LEVELS = [{ id: 'top', alt: 1074 }, { id: 'mid', alt: 650 }];
function twoDays() {
  const fill = (v) => Array(48).fill(v);
  const time = fill().map((_, i) => `2026-12-${24 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`);
  return { time, temperature_2m: fill(-5), apparent_temperature: fill(-10), precipitation: fill(0), snowfall: fill(0), wind_speed_10m: fill(5) };
}
test('high, feels and wind ignore the hours when lifts are shut', () => {
  const H = twoDays();
  H.temperature_2m[0] = 3; H.apparent_temperature[17] = -30; H.wind_speed_10m[7] = 90;
  H.temperature_2m[8] = -2; H.apparent_temperature[16] = -15; H.wind_speed_10m[12] = 25;
  const { top } = toDays({ top: H, mid: H }, LEVELS, '2026-12-24')[0].at;
  assert.deepEqual([top.high, top.feels, top.wind], [-2, -15, 25]);
});
test('freezing altitude covers the whole day and says when it peaks', () => {
  const H = twoDays(), falling = H.time.map((_, i) => 4 - i / 4); // 0° at 100 m by 16:00
  Object.assign(H, { temperature_1000hPa: falling, geopotential_height_1000hPa: H.time.map(() => 100), temperature_850hPa: falling.map((t) => t - 10), geopotential_height_850hPa: H.time.map(() => 1100) });
  const [day] = toDays({ top: H, mid: H }, LEVELS, '2026-12-24');
  assert.deepEqual([day.freezeHigh, day.freezePeak, day.freezeLow], [500, 0, 0]);
  assert.deepEqual([day.freezing.length, day.freezing[8], day.freezing[16]], [24, 300, 0]);
});
test('snow stamped at midnight belongs to the day that just ended', () => {
  const H = twoDays();
  H.snowfall[0] = 9; H.snowfall[1] = 1; H.snowfall[24] = 2; H.snowfall[25] = 4;
  assert.deepEqual(toDays({ top: H, mid: H }, LEVELS, '2026-12-24').map((d) => d.at.top.snow), [3, 4]);
});
test('days that have passed are dropped', () => {
  const H = twoDays();
  assert.deepEqual(toDays({ top: H, mid: H }, LEVELS, '2026-12-25').map((d) => d.date), ['2026-12-25']);
});
test('the MET Norway backup gives daily figures with no freezing altitude', () => {
  const start = Date.parse('2026-12-23T15:00Z'); // midnight in Japan
  const timeseries = Array.from({ length: 25 }, (_, i) => ({ time: new Date(start + i * 3600e3).toISOString(), data: {
    instant: { details: { air_temperature: -5, apparent_air_temperature: -9, wind_speed: 10 } },
    next_1_hours: { summary: { symbol_code: 'snow' }, details: { precipitation_amount: 1 } },
  } }));
  const { hourly } = metToOpenMeteo({ properties: { timeseries } }, start);
  const [day] = toDays({ top: hourly, mid: hourly }, LEVELS, '2026-12-24');
  assert.equal(day.freezeHigh, null);
  assert.equal(Math.round(day.at.top.snow * 10), 168);
  assert.deepEqual([day.at.top.high, day.at.top.rain, day.at.top.wind], [-5, 0, 36]);
});
