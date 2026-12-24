// Turns hourly forecasts into the daily figures on the map. No fetching or page code here.
const FIRST = 8, LAST = 16; // lifts run from about 08:00 to 16:00
export const FREEZE_LEVELS = [1000, 950, 925, 900, 850, 700]; // hPa, from about 100 m up to 3,000 m
export const WIND_LEVELS = [925, 900, 850]; // hPa, either side of the summit

const nums = (a) => a.filter((v) => v != null);
const max = (a) => (nums(a).length ? Math.max(...nums(a)) : null);
const min = (a) => (nums(a).length ? Math.min(...nums(a)) : null);
const sum = (a) => (nums(a).length ? nums(a).reduce((s, v) => s + v, 0) : null);

// One hour's readings from the air above the mountain, lowest first. JMA has fewer heights after three days.
const column = (H, i, levels, name) => levels
  .map((p) => ({ alt: H[`geopotential_height_${p}hPa`]?.[i], value: H[`${name}_${p}hPa`]?.[i] }))
  .filter((r) => r.alt != null && r.value != null);
const between = (a, b, share) => a + (b - a) * share;

// The highest altitude where the air drops to 0 °C, or 0 when even the lowest reading is freezing.
export function freezingAt(H, i) {
  const air = column(H, i, FREEZE_LEVELS, 'temperature');
  if (!air.length) return null;
  const warm = air.findLastIndex((r) => r.value > 0);
  if (warm < 0) return 0;
  const a = air[warm], b = air[warm + 1];
  return b ? between(a.alt, b.alt, a.value / (a.value - b.value)) : a.alt;
}

// Wind in the open air at one altitude. Forecast models flatten the mountain, so their ground wind is too
// low for the summit. The backup forecast has only the ground wind.
export function windAt(H, i, alt) {
  const air = column(H, i, WIND_LEVELS, 'wind_speed');
  const up = air.findIndex((r) => r.alt >= alt);
  if (up < 1) return H.wind_speed_10m[i];
  const a = air[up - 1], b = air[up];
  return between(a.value, b.value, (alt - a.alt) / (b.alt - a.alt));
}

// Rain is whatever precipitation isn't snow (Open-Meteo: 0.7 cm of snow per mm of water).
export function rainAt(H, i) {
  if (H.precipitation[i] == null) return null;
  const r = H.precipitation[i] - (H.snowfall[i] || 0) / 0.7;
  return r < (H.snowfall[i] > 0 ? 0.15 : 0.05) ? 0 : r;
}

// `H` holds each level's hourly forecast by id, and `today` is the date in Japan.
export function toDays(H, levels, today) {
  const { time } = H.top;
  const dates = [...new Set(time.map((t) => t.slice(0, 10)))].filter((d) => d >= today).slice(0, 7);
  return dates.map((date) => {
    const start = time.indexOf(`${date}T00:00`);
    const lifts = Array.from({ length: LAST - FIRST + 1 }, (_, k) => start + FIRST + k);
    // Hourly precipitation is stamped at the end of its hour, so a day's total runs 01:00 to 24:00.
    const wet = Array.from({ length: 24 }, (_, k) => start + 1 + k).filter((i) => i < time.length);
    const at = Object.fromEntries(levels.map(({ id, alt }) => {
      const h = H[id];
      return [id, {
        snow: sum(wet.map((i) => h.snowfall[i])), rain: sum(wet.map((i) => rainAt(h, i))),
        high: max(lifts.map((i) => h.temperature_2m[i])),
        feels: min(lifts.map((i) => h.apparent_temperature[i])),
        wind: max(lifts.map((i) => (id === 'top' ? windAt(h, i, alt) : h.wind_speed_10m[i]))),
      }];
    }));
    // The whole day, because a warm night melts the snow too.
    const freezing = time.slice(start, start + 24).map((_, k) => freezingAt(H.top, start + k));
    const freezeHigh = max(freezing);
    return {
      date, start, at,
      freezing, freezeHigh, freezeLow: min(freezing), freezePeak: freezing.indexOf(freezeHigh), // the hour it is highest
    };
  }).filter((d) => d.at.top.high != null);
}
