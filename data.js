// Live forecast, lift status and camera data for the map.
import { FREEZE_LEVELS, WIND_LEVELS, toDays } from './forecast.js';
import { metUrl, metToOpenMeteo } from './met.js';
import resort from './resort.js';

export { resort };
const SUMMIT = [43.3278, 142.3253]; // the ropeway's top station
// The forecast has one square for the upper mountain, so mid differs from the top only in temperature and wind.
export const LEVELS = [
  { id: 'top', name: 'Top', alt: 1074, at: SUMMIT },
  { id: 'mid', name: 'Mid', alt: 650, at: SUMMIT },
  { id: 'base', name: 'Base', alt: 250, at: [43.3434, 142.3624] },
];
// The other positions are Panomax's own figure for its camera, and the Rhythm shop's.
export const CAMS = [
  { id: 'ropeway', name: 'Ropeway top', short: 'Summit', src: 'https://skiday.app/qjjomrGpZ2icbbkYBQxh/865036042048031/embed', kind: 'skiday', at: SUMMIT },
  { id: 'stake', name: 'Snow stake', short: 'Stake', src: 'https://skiday.app/qjjomrGpZ2icbbkYBQxh/869223047442841/embed', kind: 'skiday', at: SUMMIT },
  { id: 'zone', name: 'Furano zone', short: 'Slopes', src: 'https://furano.panomax.com/', image: 'https://panodata.panomax.com/cams/10898/recent_default.jpg', kind: 'still', at: [43.32343, 142.35388] },
  { id: 'street', name: 'Kitanomine street', short: 'Street', src: 'https://g3.ipcamlive.com/player/player.php?alias=rhythmfurano&skin=white&mute=1&disableautofullscreen=1&disabletimelapseplayer=1&disabledownloadbutton=1&disableplaybackspeedbutton=1&disableuserpause=1', kind: 'video', at: [43.34326, 142.36244] },
];

const jst = (ms) => new Date(ms + 9 * 3600e3).toISOString();

// Keeps one copy of the forecast in the browser and asks again only when it is an hour old. After a
// failure, or while on the backup forecast, it waits 15 minutes, showing the last copy meanwhile.
const MINUTE = 60e3;
async function saved(key, ask) {
  let copy = null;
  try { copy = JSON.parse(localStorage.getItem(key)); } catch {}
  const age = (t) => Date.now() - t;
  if (copy && (age(copy.tried) < 15 * MINUTE || (!copy.value.backup && age(copy.at) < 60 * MINUTE))) return copy;
  try {
    const value = await ask();
    copy = { value, at: Date.now(), tried: Date.now() };
  } catch (err) {
    if (!copy) throw err;
    console.warn(`${key}: using the last saved copy`, err);
    copy.tried = Date.now();
  }
  try { localStorage.setItem(key, JSON.stringify(copy)); } catch {}
  return copy;
}
const json = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).hostname}`);
  return res.json();
};

// The Japan Meteorological Agency's model, which Open-Meteo serves in a form browsers can read.
async function forecast() {
  const each = (pick) => LEVELS.map(pick).join();
  const url = `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: each((l) => l.at[0]), longitude: each((l) => l.at[1]), elevation: each((l) => l.alt),
    models: 'jma_seamless', timezone: 'Asia/Tokyo', forecast_days: 8,
    hourly: [
      'temperature_2m', 'apparent_temperature', 'precipitation', 'snowfall', 'weather_code', 'wind_speed_10m',
      ...FREEZE_LEVELS.flatMap((p) => [`temperature_${p}hPa`, `geopotential_height_${p}hPa`]),
      ...WIND_LEVELS.map((p) => `wind_speed_${p}hPa`),
    ],
  })}`;
  try {
    return { source: 'JMA, through Open-Meteo', raw: await json(url) };
  } catch (err) {
    console.warn('JMA forecast unavailable, using MET Norway', err);
    const raw = await Promise.all(LEVELS.map((l) => json(metUrl(...l.at, l.alt)).then((m) => metToOpenMeteo(m))));
    return { source: 'MET Norway', backup: true, raw };
  }
}

export async function load() {
  const { value: fc, at: asked } = await saved('forecast-jma', forecast);
  const H = Object.fromEntries(LEVELS.map((l, i) => [l.id, fc.raw[i].hourly]));
  const days = toDays(H, LEVELS, jst(Date.now()).slice(0, 10)).map((day, n) => {
    const d = new Date(`${day.date}T00:00Z`);
    const part = (options) => d.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
    return { ...day, num: d.getUTCDate(), name: n === 0 ? 'Today' : part({ weekday: 'short' }), month: part({ month: 'short' }) };
  });
  return { source: fc.source, H, days, updated: jst(asked).slice(11, 16) };
}

// ---------- wording ----------
export const n0 = (v) => (v == null ? '–' : String(Math.round(v)).replace('-', '−').replace(/^−0$/, '0'));
export const amt = (v) => (v == null ? '–' : v < 0.05 ? '0' : v < 1 ? v.toFixed(1) : String(Math.round(v)));
export const deg = (v) => (v == null ? '–' : `${n0(v)}°`);
export const m10 = (v) => (v == null ? '–' : (Math.round(v / 10) * 10).toLocaleString('en-GB'));
export const statusDate = new Date(`${resort.date}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const liftState = (l) => (l.open ? l.hours : l.reason ? `closed, ${l.reason}` : 'closed');
// Where the lift and run status comes from and when it last changed, in Japan time.
export const statusSource = `<a href="${resort.url}" target="_blank" rel="noopener">Furapuri</a>, updated ${statusDate} ${resort.time}${resort.unreported.length ? `. Not reported: ${resort.unreported.join(', ')}` : ''}`;
export const openRuns = resort.runs.filter((r) => r.status !== 'closed').length;

// ---------- cameras ----------
// Cropped to the picture; the name opens the full camera page.
function camHtml(c) {
  return `<figure class="cam"><div class="cam-view ${c.kind}">${c.image ? `<img src="${c.image}?x=${Math.floor(Date.now() / 6e5)}" alt="${c.name} camera, latest picture">` : `<iframe src="${c.src.replaceAll('&', '&amp;')}" title="${c.name} live camera" loading="lazy" allow="autoplay; fullscreen"></iframe>`}</div>
    <figcaption><a href="${c.src.replaceAll('&', '&amp;')}" target="_blank" rel="noopener">${c.name}</a></figcaption></figure>`;
}

// The picture is about 490 px wide on a 636 px camera page.
export function mountCams(el) {
  el.innerHTML = CAMS.map(camHtml).join('');
  const fit = new ResizeObserver((all) => all.forEach(({ target, contentRect: r }) => target.style.setProperty('--fit', r.width / 488)));
  el.querySelectorAll('.skiday').forEach((v) => fit.observe(v));
}
