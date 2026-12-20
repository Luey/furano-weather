// Backup forecast from MET Norway (api.met.no), reshaped to look like an Open-Meteo response.
// It covers about 9 days: hourly for the first 2-3, then every 6 hours. It has no gusts, visibility,
// freezing level, snow depth or past hours, so those stay null and show as a dash.
const HOUR = 3600e3;
const JST = 9 * HOUR;
const PAST_DAYS = 2, DAYS = 18; // same time axis as the Open-Meteo request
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
  const t0 = Math.floor((now + JST) / (24 * HOUR)) * 24 * HOUR - JST - PAST_DAYS * 24 * HOUR;
  const empty = () => Array(n).fill(null);
  const H = {
    time: Array.from({ length: n }, (_, i) => new Date(t0 + i * HOUR + JST).toISOString().slice(0, 16)),
    temperature_2m: empty(), apparent_temperature: empty(), precipitation: empty(), snowfall: empty(),
    precipitation_probability: empty(), weather_code: empty(), wind_speed_10m: empty(), wind_gusts_10m: empty(),
    wind_direction_10m: empty(), visibility: empty(), freezing_level_height: empty(), snow_depth: empty(),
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
        H.wind_direction_10m[i] = a.wind_from_direction ?? null;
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

  const D = {
    time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], snowfall_sum: [], precipitation_sum: [],
    precipitation_probability_max: [], wind_speed_10m_max: [], wind_gusts_10m_max: [],
  };
  for (let d = 0; d < DAYS; d++) {
    const day = (key) => H[key].slice(d * 24, d * 24 + 24).filter((v) => v != null);
    const temps = day('temperature_2m');
    const ok = d === PAST_DAYS ? temps.length > 0 : temps.length >= 18; // today may be part gone; skip a stub last day
    const total = (key) => (ok ? day(key).reduce((s, v) => s + v, 0) : null);
    D.time.push(H.time[d * 24].slice(0, 10));
    D.weather_code.push(ok ? Math.max(...day('weather_code')) : null);
    D.temperature_2m_max.push(ok ? Math.max(...temps) : null);
    D.temperature_2m_min.push(ok ? Math.min(...temps) : null);
    D.snowfall_sum.push(total('snowfall'));
    D.precipitation_sum.push(total('precipitation'));
    D.precipitation_probability_max.push(null);
    D.wind_speed_10m_max.push(ok ? Math.max(...day('wind_speed_10m')) : null);
    D.wind_gusts_10m_max.push(null);
  }
  return { hourly: H, daily: D };
}
