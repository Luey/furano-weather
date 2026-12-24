// Backup forecast from MET Norway (api.met.no), reshaped to look like an Open-Meteo response.
// It covers about 9 days: hourly for the first 2-3, then every 6 hours. It has no gusts, freezing level
// or past hours, so those stay null and show as a dash.
const HOUR = 3600e3;
const JST = 9 * HOUR;
const DAYS = 8; // same time axis as the Open-Meteo request
const SNOW_CM_PER_MM = 0.7; // Open-Meteo's ratio, so both sources are comparable

export const metUrl = (lat, lon, altitude) =>
  `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat}&lon=${lon}&altitude=${altitude}`;

// Share of precipitation falling as snow: all at or below 0 °C, none from 2 °C.
const snowShare = (t) => Math.min(1, Math.max(0, (2 - t) / 2));

function wmoCode(symbol, temp) {
  const s = (symbol || '').replace(/_(day|night|polartwilight)$/, '');
  if (s === 'clearsky') return 0;
  if (s === 'fair') return 1;
  if (s === 'partlycloudy') return 2;
  if (s === 'cloudy' || !s) return 3;
  if (s === 'fog') return 45;
  if (s.includes('thunder')) return 95;
  const level = s.startsWith('light') ? 0 : s.startsWith('heavy') ? 2 : 1;
  return (snowShare(temp) >= 0.5 ? [71, 73, 75] : [61, 63, 65])[level];
}

export function metToOpenMeteo(met, now = Date.now()) {
  const n = DAYS * 24;
  const t0 = Math.floor((now + JST) / (24 * HOUR)) * 24 * HOUR - JST;
  const empty = () => Array(n).fill(null);
  const H = {
    time: Array.from({ length: n }, (_, i) => new Date(t0 + i * HOUR + JST).toISOString().slice(0, 16)),
    temperature_2m: empty(), apparent_temperature: empty(), precipitation: empty(), snowfall: empty(),
    weather_code: empty(), wind_speed_10m: empty(), wind_gusts_10m: empty(), freezing_level_height: empty(),
  };
  const series = met.properties.timeseries;
  series.forEach((row, r) => {
    const at = Math.round((Date.parse(row.time) - t0) / HOUR);
    const a = row.data.instant.details;
    const next = series[r + 1];
    const b = next?.data.instant.details ?? a;
    const step = next ? Math.round((Date.parse(next.time) - Date.parse(row.time)) / HOUR) : 1;
    const period = step === 1 && row.data.next_1_hours ? [row.data.next_1_hours, 1]
      : row.data.next_6_hours ? [row.data.next_6_hours, 6] : row.data.next_1_hours ? [row.data.next_1_hours, 1] : null;
    for (let k = 0; k < step; k++) {
      const i = at + k;
      const mix = (key) => (a[key] == null || b[key] == null ? a[key] ?? null : a[key] + (b[key] - a[key]) * (k / step));
      const temp = mix('air_temperature');
      if (i >= 0 && i < n) {
        H.temperature_2m[i] = temp;
        H.apparent_temperature[i] = mix('apparent_air_temperature');
        H.wind_speed_10m[i] = mix('wind_speed') * 3.6; // m/s to km/h
        H.weather_code[i] = wmoCode(period?.[0].summary?.symbol_code, temp);
      }
      // MET gives the amount for the hours ahead; Open-Meteo files it under the end of each hour.
      if (period && i + 1 >= 0 && i + 1 < n) {
        const mm = (period[0].details.precipitation_amount ?? 0) / period[1];
        H.precipitation[i + 1] = mm;
        H.snowfall[i + 1] = mm * snowShare(temp) * SNOW_CM_PER_MM;
      }
    }
  });

  return { hourly: H };
}
