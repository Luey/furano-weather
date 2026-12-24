// Live data shared by the designs.
import { metUrl, metToOpenMeteo } from '../met.js';
import resort from './resort.js';

export { resort };
export const LEVELS = [
  { id: 'top', name: 'Top', alt: 1074 },
  { id: 'mid', name: 'Mid', alt: 650 },
  { id: 'base', name: 'Base', alt: 250 },
];
export const CAMS = [
  { id: 'ropeway', name: 'Ropeway top', src: 'https://skiday.app/qjjomrGpZ2icbbkYBQxh/865036042048031/embed', kind: 'skiday', at: [43.3278, 142.3253] },
  { id: 'stake', name: 'Snow stake', src: 'https://skiday.app/qjjomrGpZ2icbbkYBQxh/869223047442841/embed', kind: 'skiday', at: [43.3278, 142.3253] },
  { id: 'zone', name: 'Furano zone', src: 'https://furano.panomax.com/', image: 'https://panodata.panomax.com/cams/10898/recent_default.jpg', kind: 'still', at: [43.3232, 142.3545] },
  { id: 'street', name: 'Kitanomine street', src: 'https://g3.ipcamlive.com/player/player.php?alias=rhythmfurano&skin=white&mute=1&disableautofullscreen=1&disabletimelapseplayer=1&disabledownloadbutton=1&disableplaybackspeedbutton=1&disableuserpause=1', kind: 'video', at: [43.3440, 142.3625] },
];

const LAT = 43.33, LON = 142.35;
const jst = (ms) => new Date(ms + 9 * 3600e3).toISOString();

// Keeps one copy of each source in the browser and asks again only when it is an hour old. After a
// failure, or while on the backup forecast, it waits 15 minutes, showing the last copy meanwhile.
const MINUTE = 60e3;
async function saved(key, ask) {
  let copy = null;
  try { copy = JSON.parse(localStorage.getItem(key)); } catch {}
  const age = (t) => Date.now() - t;
  if (copy && (age(copy.tried) < 15 * MINUTE || (!copy.value.backup && age(copy.at) < 60 * MINUTE))) return copy;
  try {
    const value = await ask();
    copy = { value, at: value.at ?? Date.now(), tried: Date.now() };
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
const nums = (a) => a.filter((v) => v != null);
const max = (a) => (nums(a).length ? Math.max(...nums(a)) : null);
const min = (a) => (nums(a).length ? Math.min(...nums(a)) : null);
const sum = (a) => (nums(a).length ? nums(a).reduce((s, v) => s + v, 0) : null);
// Rain is whatever precipitation isn't snow (Open-Meteo: 0.7 cm of snow per mm of water).
const rainAt = (H, i) => {
  if (H.precipitation[i] == null) return null;
  const r = H.precipitation[i] - (H.snowfall[i] || 0) / 0.7;
  return r < (H.snowfall[i] > 0 ? 0.15 : 0.05) ? 0 : r;
};

async function forecast() {
  const om = (alt) => `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: LAT, longitude: LON, elevation: alt, timezone: 'Asia/Tokyo', forecast_days: 8, past_days: 2,
    hourly: 'temperature_2m,apparent_temperature,precipitation,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height,snow_depth',
  })}`;
  try {
    const answers = await Promise.all(LEVELS.map((l) => fetch(om(l.alt))));
    const bad = answers.find((r) => !r.ok);
    if (bad) throw new Error(`${bad.status} from Open-Meteo`);
    // The app's service worker may answer with its own saved copy, stamped with its age.
    const at = Math.min(...answers.map((r) => Number(r.headers.get('x-saved-at')) || Date.now()));
    return { source: 'Open-Meteo', at, raw: await Promise.all(answers.map((r) => r.json())) };
  } catch (err) {
    console.warn('Open-Meteo unavailable, using MET Norway', err);
    return { source: 'MET Norway', backup: true, raw: (await Promise.all(LEVELS.map((l) => json(metUrl(LAT, LON, l.alt))))).map((m) => metToOpenMeteo(m)) };
  }
}

// Furano town's snow gauge (173 m), measured hourly by the Japan Meteorological Agency.
async function townDepth() {
  const latest = new Date((await (await fetch('https://www.jma.go.jp/bosai/amedas/data/latest_time.txt')).text()).trim()).getTime();
  for (const back of [0, 3, 6]) {
    const t = jst(latest - back * 3600e3);
    const file = `${t.slice(0, 10).replaceAll('-', '')}_${String(Math.floor(+t.slice(11, 13) / 3) * 3).padStart(2, '0')}`;
    const rows = await json(`https://www.jma.go.jp/bosai/amedas/data/point/12626/${file}.json`).catch(() => ({}));
    const row = Object.values(rows).reverse().find((r) => r.snow?.[0] != null);
    if (row) return { depth: row.snow[0], new24: row.snow24h?.[0] ?? null };
  }
  throw new Error('No snow depth from the Furano gauge');
}

export async function load() {
  const [{ value: fc, at: asked }, town] = await Promise.all([saved('designs-forecast', forecast), saved('designs-town', townDepth).then((c) => c.value, () => null)]);
  const H = Object.fromEntries(LEVELS.map((l, i) => [l.id, fc.raw[i].hourly]));
  const time = H.top.time;
  const nowIso = jst(Date.now());
  const now = Math.max(0, time.indexOf(`${nowIso.slice(0, 13)}:00`));
  const freeze = H.top.freezing_level_height;

  // One hour at one level.
  const hour = (id, i) => {
    const h = H[id];
    return { temp: h.temperature_2m[i], feels: h.apparent_temperature[i], snow: h.snowfall[i], rain: rainAt(h, i), wind: h.wind_speed_10m[i], gust: h.wind_gusts_10m[i] };
  };
  // Hourly precipitation is stamped at the end of its hour, so a day's total runs 01:00 to 24:00.
  const dates = [...new Set(time.map((t) => t.slice(0, 10)))].filter((d) => d >= nowIso.slice(0, 10)).slice(0, 7);
  const days = dates.map((date, n) => {
    const s = time.indexOf(`${date}T00:00`);
    const d = new Date(`${date}T00:00Z`);
    const f = freeze.slice(s, s + 24);
    const at = Object.fromEntries(LEVELS.map(({ id }) => {
      const h = H[id], day = (k) => h[k].slice(s, s + 24), lifts = (k) => h[k].slice(s + 8, s + 17);
      const wet = Array.from({ length: 24 }, (_, k) => s + 1 + k).filter((i) => i < time.length);
      return [id, {
        snow: sum(wet.map((i) => h.snowfall[i])), rain: sum(wet.map((i) => rainAt(h, i))),
        high: max(day('temperature_2m')), low: min(day('temperature_2m')),
        feels: min(lifts('apparent_temperature')), // coldest it feels while lifts run
        wind: max(lifts('wind_speed_10m')), gust: max(lifts('wind_gusts_10m')),
      }];
    }));
    return {
      date, start: s, at, freezeLow: min(f), freezeHigh: max(f), num: d.getUTCDate(),
      name: n === 0 ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }),
      month: d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
    };
  }).filter((d) => d.at.top.high != null);

  const total = (id, a, b) => sum(H[id].snowfall.slice(a, b));
  const recent = Object.fromEntries(LEVELS.map(({ id }) => [id, { last48: total(id, Math.max(0, now - 47), now + 1), next24: total(id, now + 1, now + 25) }]));
  return { source: fc.source, H, time, now, freeze, hour, days, recent, town, resort, updated: jst(asked).slice(11, 16) };
}

// ---------- wording ----------
export const n0 = (v) => (v == null ? '–' : String(Math.round(v)).replace('-', '−').replace(/^−0$/, '0'));
export const amt = (v) => (v == null ? '–' : v < 0.05 ? '0' : v < 1 ? v.toFixed(1) : String(Math.round(v)));
export const deg = (v) => (v == null ? '–' : `${n0(v)}°`);
export const m10 = (v) => (v == null ? '–' : (Math.round(v / 10) * 10).toLocaleString('en-GB'));
export const freezeRange = (d) => (d.freezeHigh == null ? '–' : d.freezeHigh <= 0 ? 'ground level' : m10(d.freezeLow) === m10(d.freezeHigh) ? `${m10(d.freezeHigh)} m` : `${m10(Math.max(0, d.freezeLow))}–${m10(d.freezeHigh)} m`);
export const statusDate = new Date(`${resort.date}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const liftState = (l) => (l.open ? l.hours : l.reason ? `closed, ${l.reason}` : 'closed');
// Where the lift and run status comes from and when it last changed, in Japan time.
export const statusSource = `<a href="${resort.url}" target="_blank" rel="noopener">Furapuri</a>, updated ${statusDate} ${resort.time}${resort.unreported.length ? `. Not reported: ${resort.unreported.join(', ')}` : ''}`;
export const openRuns = resort.runs.filter((r) => r.status !== 'closed').length;
export const openLifts = resort.lifts.filter((l) => l.open).length;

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

// Links between the map studies. Not part of any design.
export function switcher(current) {
  const nav = document.createElement('nav');
  nav.className = 'switcher';
  nav.setAttribute('aria-label', 'Designs');
  nav.innerHTML = [['map', 'First map'], ['map-poster', 'Poster'], ['map-poster-3d', 'Poster 3D']].map(([f, n]) => `<a href="${f}.html"${f === current ? ' aria-current="page"' : ''}>${n}</a>`).join('');
  document.body.append(nav);
}
