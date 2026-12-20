import { TELOPS } from './jma-codes.js';
import { metUrl, metToOpenMeteo } from './met.js';

// ---------- config ----------
const RESORT = { lat: 43.330, lon: 142.350 };
const ELEV = { top: 1074, mid: 650, base: 250 };
const JMA_OFFICE = '012000';      // Kamikawa & Rumoi
const JMA_AREA = '012010';        // Kamikawa region (Furano is in it)
const AMEDAS = [
  { id: '12626', name: 'Furano', ja: '富良野', alt: 173 },
  { id: '12551', name: 'Biei', ja: '美瑛', alt: 256 },
  { id: '12691', name: 'Ikutora (Minami-Furano)', ja: '幾寅', alt: 349 },
];
const MODELS = [
  ['jma_seamless', 'JMA'],
  ['ecmwf_ifs025', 'ECMWF'],
  ['gfs_seamless', 'GFS (US)'],
  ['icon_seamless', 'ICON (DE)'],
];
const REFRESH_MS = 15 * 60 * 1000;

// ---------- tiny helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = (n) => (n == null || Number.isNaN(n) ? '–' : Math.round(n));
const r1 = (n) => (n == null || Number.isNaN(n) ? '–' : (Math.round(n * 10) / 10).toString());
const sum = (a) => a.reduce((s, v) => s + (v || 0), 0);
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Everything is shown in Japan time regardless of the device's zone.
function jstParts(d = new Date()) {
  const j = new Date(d.getTime() + 9 * 3600e3);
  return { y: j.getUTCFullYear(), m: j.getUTCMonth() + 1, d: j.getUTCDate(), h: j.getUTCHours(), mi: j.getUTCMinutes(), dow: j.getUTCDay() };
}
const pad = (n) => String(n).padStart(2, '0');
const jstDateStr = (d = new Date()) => { const p = jstParts(d); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; };
const jstHourStr = (d = new Date()) => { const p = jstParts(d); return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:00`; };
const parseYMD = (s) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }; };
const daysBetween = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) - Date.UTC(...a.split('-').map((v, i) => (i === 1 ? v - 1 : +v)))) / 864e5);
const fmtTimeJST = (d) => { const p = jstParts(d); return `${pad(p.h)}:${pad(p.mi)} JST`; };
const ago = (d) => {
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

// What went wrong during a load: 'offline', 'limited' (Open-Meteo's request cap) or 'error',
// set when the service worker had to fall back to a saved copy.
let fallback = null;
let limited = false;
let retryAt = null; // when Open-Meteo says the cap lifts
let savedAt = null; // age of the oldest Open-Meteo copy in use
async function get(url) {
  // MET Norway asks clients to honour its Expires header, so let the browser cache do its job there.
  const res = await fetch(url, { cache: url.includes('api.met.no') ? 'default' : 'no-cache' });
  if (res.status === 429) limited = true;
  const wait = Number(res.headers.get('x-retry-after') || (res.status === 429 && res.headers.get('retry-after')));
  if (wait) retryAt = new Date(Date.now() + wait * 1000);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const c = res.headers.get('x-sw-cache');
  if (c) fallback = fallback === 'offline' ? fallback : c;
  if (c === 'limited') limited = true;
  const t = Number(res.headers.get('x-saved-at'));
  if (t && url.includes('api.open-meteo.com')) savedAt = Math.min(savedAt ?? t, t);
  return res;
}
const getJSON = async (url) => (await get(url)).json();
const getText = async (url) => (await get(url)).text();
// Open-Meteo's cap is per internet connection, so other devices or apps on it count too.
const limitMsg = () => `Open-Meteo's request limit for this internet connection is used up${retryAt ? ` until about ${retryAt.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} your time` : ''}`;

// ---------- weather codes ----------
// Open-Meteo uses WMO codes.
function wmo(code) {
  const c = Number(code);
  if (c === 0) return ['☀️', 'Clear'];
  if (c === 1) return ['🌤️', 'Mostly clear'];
  if (c === 2) return ['⛅', 'Partly cloudy'];
  if (c === 3) return ['☁️', 'Overcast'];
  if (c === 45 || c === 48) return ['☁️', 'Fog'];
  if (c >= 51 && c <= 57) return ['🌦️', 'Drizzle'];
  if (c >= 61 && c <= 67) return ['🌧️', 'Rain'];
  if (c === 71) return ['🌨️', 'Light snow'];
  if (c === 73) return ['🌨️', 'Snow'];
  if (c === 75) return ['❄️', 'Heavy snow'];
  if (c === 77) return ['🌨️', 'Snow grains'];
  if (c === 80 || c === 81 || c === 82) return ['🌦️', 'Showers'];
  if (c === 85) return ['🌨️', 'Snow showers'];
  if (c === 86) return ['❄️', 'Heavy snow showers'];
  if (c >= 95) return ['⛈️', 'Thunderstorm'];
  return ['·', '—'];
}
const jmaIcon = (code) => {
  const t = TELOPS[code];
  return t ? `<img class="jma-ic" src="https://www.jma.go.jp/bosai/forecast/img/${t[0]}.svg" alt="" width="40" height="30" loading="lazy">` : '';
};
const jmaText = (code) => {
  const t = TELOPS[code];
  if (!t) return '';
  const s = t[1].toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// ---------- trip ----------
function defaultTrip() {
  const now = jstDateStr();
  let y = jstParts().y;
  if (now > `${y}-12-07`) y += 1;
  return { start: `${y}-12-02`, end: `${y}-12-07` };
}
function getTrip() {
  try { const t = JSON.parse(localStorage.getItem('trip')); if (t?.start && t?.end) return t; } catch {}
  return defaultTrip();
}
const inTrip = (date) => { const t = getTrip(); return date >= t.start && date <= t.end; };
function renderTripLine() {
  const t = getTrip();
  const today = jstDateStr();
  const a = parseYMD(t.start), b = parseYMD(t.end);
  const range = a.m === b.m ? `${a.d}–${b.d} ${MON[b.m - 1]} ${b.y}` : `${a.d} ${MON[a.m - 1]} – ${b.d} ${MON[b.m - 1]} ${b.y}`;
  let tail;
  if (today < t.start) { const n = daysBetween(today, t.start); tail = n === 1 ? 'tomorrow!' : `in ${n} days`; }
  else if (today <= t.end) tail = `day ${daysBetween(t.start, today) + 1} of ${daysBetween(t.start, t.end) + 1} 🎿`;
  else tail = 'done';
  $('#trip-line').textContent = `Trip ${range} · ${tail}`;
  const f = $('#trip-form');
  f.start.value = t.start; f.end.value = t.end;
}

// ---------- state ----------
const state = { elev: 'top', om: {}, source: 'om', models: null, jma: null, amedas: null, lastLoad: 0 };

// ---------- Open-Meteo ----------
function omUrl(elev) {
  const p = new URLSearchParams({
    latitude: RESORT.lat, longitude: RESORT.lon, elevation: ELEV[elev],
    hourly: 'temperature_2m,apparent_temperature,precipitation,snowfall,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,freezing_level_height,snow_depth',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max',
    timezone: 'Asia/Tokyo', forecast_days: 16, past_days: 2,
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}
const ELEVS = Object.keys(ELEV);
const STALE_MS = 6 * 3600e3;
// All elevations come from one source at a time: the mountain chart lines them up hour by hour.
async function loadForecast() {
  const om = await Promise.allSettled(ELEVS.map(async (e) => {
    const res = await get(omUrl(e));
    return { data: await res.json(), saved: res.headers.get('x-sw-cache') ? Number(res.headers.get('x-saved-at')) : Date.now() };
  }));
  if (om.every((r) => r.status === 'fulfilled' && Date.now() - r.value.saved < STALE_MS)) {
    ELEVS.forEach((e, i) => { state.om[e] = om[i].value.data; });
    state.source = 'om';
    return;
  }
  try {
    const met = await Promise.all(ELEVS.map((e) => getJSON(metUrl(RESORT.lat, RESORT.lon, ELEV[e]))));
    ELEVS.forEach((e, i) => { state.om[e] = metToOpenMeteo(met[i]); });
    state.source = 'met';
  } catch (err) {
    console.error(err);
    // No backup either: use whatever saved copies cover the same days.
    const got = om.map((r) => (r.status === 'fulfilled' ? r.value.data : null));
    const ref = got[ELEVS.indexOf(state.elev)] || got.find(Boolean);
    if (!ref) { if (Object.keys(state.om).length) return; throw om[0].reason; }
    state.om = {};
    ELEVS.forEach((e, i) => { if (got[i]?.hourly.time[0] === ref.hourly.time[0]) state.om[e] = got[i]; });
    if (!state.om[state.elev]) setElev(Object.keys(state.om)[0]);
    state.source = 'om';
  }
}
async function loadModels() {
  const p = new URLSearchParams({
    latitude: RESORT.lat, longitude: RESORT.lon, elevation: ELEV.top,
    daily: 'snowfall_sum', models: MODELS.map((m) => m[0]).join(','),
    timezone: 'Asia/Tokyo', forecast_days: 10,
  });
  state.models = await getJSON(`https://api.open-meteo.com/v1/forecast?${p}`);
}

function renderForecast() {
  const d = state.om[state.elev];
  if (!d) return;
  const H = d.hourly, D = d.daily;
  const nowKey = jstHourStr();
  let i0 = H.time.indexOf(nowKey);
  if (i0 < 0) i0 = H.time.findIndex((t) => t > nowKey);
  if (i0 < 0) i0 = 0;

  // now card
  const [ic, desc] = wmo(H.weather_code[i0]);
  const vis = H.visibility[i0];
  const F = freezeHours();
  const fz = F.freezing_level_height[i0];
  $('#now-card').innerHTML = `
    <header class="card-h"><h2>Now · ${state.elev === 'top' ? 'Summit' : state.elev === 'mid' ? 'Mid-mountain' : 'Base'} ${ELEV[state.elev]} m</h2><span class="muted small">model estimate</span></header>
    <div class="now-main">
      <div class="now-icon">${ic}</div>
      <div><div class="now-temp">${r0(H.temperature_2m[i0])}°</div><div class="now-desc">${desc} · feels ${r0(H.apparent_temperature[i0])}°</div></div>
    </div>
    <div class="kv">
      <div><span>Wind</span><b>${r0(H.wind_speed_10m[i0])} km/h</b></div>
      <div><span>Gusts</span><b>${r0(H.wind_gusts_10m[i0])} km/h</b></div>
      <div><span>Visibility</span><b>${vis == null ? '–' : vis >= 10000 ? '10+ km' : vis >= 1000 ? r1(vis / 1000) + ' km' : r0(vis) + ' m'}</b></div>
      <div><span>Freezing lvl</span><b>${fz == null ? '–' : fz <= 0 ? 'Surface' : r0(fz) + ' m'}</b></div>
    </div>`;

  // summary
  const next24 = sum(H.snowfall.slice(i0, i0 + 24));
  const next72 = sum(H.snowfall.slice(i0, i0 + 72));
  const past = H.snowfall.slice(Math.max(0, i0 - 48), i0);
  const past48 = past.filter((v) => v != null).length > 40 ? sum(past) : null; // the backup has no past hours
  $('#outlook-title').textContent = state.source === 'met' ? '9-day outlook' : '16-day outlook';
  $('#outlook-src').textContent = state.source === 'met' ? 'MET Norway (backup source)' : 'Open-Meteo best-match blend';
  const today = jstDateStr();
  const tripIdx = D.time.map((t, i) => (inTrip(t) ? i : -1)).filter((i) => i >= 0);
  const tripSnow = sum(tripIdx.map((i) => D.snowfall_sum[i]));
  let verdict, cls = '';
  if (next24 >= 20) verdict = `🔥 Powder alert: about ${r0(next24)} cm in the next 24 h`;
  else if (next72 >= 30) verdict = `❄️ A good refresh is coming: about ${r0(next72)} cm over 3 days`;
  else if (past48 >= 15) verdict = `✨ ${r0(past48)} cm in the last 48 h. Get on it early.`;
  else { verdict = next72 > 3 ? `🌨️ Light top-ups: ${r1(next72)} cm over 3 days` : '😎 Mostly dry for the next 3 days'; cls = 'meh'; }
  const tripNote = tripIdx.length
    ? `<p class="small" style="margin:10px 0 0"><b style="color:var(--trip)">Trip days in range:</b> ${tripIdx.length} days, ${r0(tripSnow)} cm forecast</p>`
    : `<p class="muted small" style="margin:10px 0 0">Your trip dates aren't within the forecast yet.</p>`;
  $('#summary-card').innerHTML = `
    <header class="card-h"><h2>Snowfall</h2><span class="muted small">${ELEV[state.elev]} m</span></header>
    <div class="sum-grid">
      <div><div class="lbl">Last 48 h</div><div class="big-stat">${r0(past48)}<small> cm</small></div></div>
      <div><div class="lbl">Next 24 h</div><div class="big-stat">${r0(next24)}<small> cm</small></div></div>
      <div><div class="lbl">Next 72 h</div><div class="big-stat">${r0(next72)}<small> cm</small></div></div>
    </div>
    <div class="verdict ${cls}">${verdict}</div>
    ${tripNote}`;

  renderMountain();

  // daily
  const start = D.time.indexOf(today);
  const maxSnow = Math.max(5, ...D.snowfall_sum.slice(start));
  $('#daily').innerHTML = D.time.slice(start).map((t, k) => {
    const i = start + k;
    if (D.temperature_2m_max[i] == null && D.snowfall_sum[i] == null) return '';
    const dd = parseYMD(t);
    const sn = D.snowfall_sum[i] || 0;
    const [ic] = wmo(D.weather_code[i]);
    const trip = inTrip(t);
    const pow = sn >= 15;
    let rain = 0, fHi = null;
    H.time.forEach((ht, j) => {
      if (!ht.startsWith(t)) return;
      rain += rainMm(H.precipitation[j], H.snowfall[j]);
      const f = F.freezing_level_height[j];
      if (f != null) fHi = Math.max(fHi ?? f, f);
    });
    return `<div class="day ${t === today ? 'today' : ''} ${trip ? 'trip' : ''}" title="${esc(wmo(D.weather_code[i])[1])}">
      ${trip ? '<span class="badge trip">TRIP</span>' : pow ? '<span class="badge pow">POW</span>' : ''}
      <div class="dname">${t === today ? 'Today' : DAY[dd.dow]}</div>
      <div class="ddate">${dd.d} ${MON[dd.m - 1]}</div>
      <div class="dicon">${ic}</div>
      <div class="dsnow ${sn < 0.5 ? 'zero' : ''}">${sn < 0.5 ? '—' : r0(sn) + ' cm'}</div>
      <div class="snowbar" style="width:${Math.round((sn / maxSnow) * 100)}%"></div>
      <div class="drain">${rain >= 0.5 ? `<i></i>${r0(rain)} mm rain` : ''}</div>
      <div class="dtemp"><span>${r0(D.temperature_2m_max[i])}°</span> / <span class="lo">${r0(D.temperature_2m_min[i])}°</span></div>
      <div class="dwind" title="Highest freezing level of the day">0° ${fHi == null ? '–' : fHi <= 0 ? 'at surface' : `at ${Math.round(fHi / 10) * 10} m`}</div>
      <div class="dwind">💨 ${r0(D.wind_speed_10m_max[i])} km/h</div>
    </div>`;
  }).join('');
}

// ---------- mountain forecast (snow / rain / freezing level) ----------
// Open-Meteo's `rain` and `showers` don't separate cleanly from snow (snow showers count as showers),
// so take rain as whatever precipitation isn't snow. Open-Meteo uses 0.7 cm of snow per mm of water.
function rainMm(precip, snow) {
  const r = (precip || 0) - (snow || 0) / 0.7;
  return r < (snow > 0 ? 0.15 : 0.05) ? 0 : r; // small remainders next to snow are rounding
}
// 'snow' | 'rain' | 'mix' | null, judged by each one's share of the water.
function precipKind(snow, rain) {
  const water = snow / 0.7 + rain;
  if (water < 0.1) return null;
  const share = rain / water;
  return share < 0.2 ? 'snow' : share > 0.8 ? 'rain' : 'mix';
}
// The freezing level belongs to the air mass, not to the chosen elevation, so always use one source.
const freezeHours = () => (state.om.top || state.om[state.elev]).hourly;
const ELEV_NAME = { top: 'Top', mid: 'Mid', base: 'Base' };

function forecastBlocks(H, i0, range) {
  const out = [];
  const hourAt = (i) => Number(H.time[i].slice(11, 13));
  let s = i0;
  if (range === '3h') while (s > 0 && hourAt(s) % 3) s--;
  else while (s > 0 && ![6, 12, 18].includes(hourAt(s))) s--;
  const count = range === '3h' ? 24 : 21;
  while (out.length < count) {
    const h = hourAt(s);
    const len = range === '3h' ? 3 : h === 18 ? 12 : 6;
    if (s + len >= H.time.length || H.temperature_2m[s + len] == null) break;
    out.push({
      s, e: s + len, date: H.time[s].slice(0, 10), hour: h,
      label: range === '3h' ? pad(h) : h === 6 ? 'AM' : h === 12 ? 'PM' : 'Night',
      span: `${pad(h)}–${pad((h + len) % 24)}`,
    });
    s += len;
  }
  return out;
}
function blockStats(H, b) {
  // Precipitation at hour T covers the hour before it, so a block's total runs from s+1 to e.
  let snow = 0, rain = 0;
  for (let i = b.s + 1; i <= b.e; i++) { snow += H.snowfall[i] || 0; rain += rainMm(H.precipitation[i], H.snowfall[i]); }
  const inBlock = (k) => H[k].slice(b.s, b.e).filter((v) => v != null);
  const wind = inBlock('wind_speed_10m');
  const wMax = Math.max(...wind);
  return {
    snow, rain, kind: precipKind(snow, rain),
    hi: Math.max(...inBlock('temperature_2m')), lo: Math.min(...inBlock('temperature_2m')),
    feels: Math.min(...inBlock('apparent_temperature')),
    wind: wMax, gust: H.wind_gusts_10m.slice(b.s, b.e).reduce((m, v) => (v == null ? m : Math.max(m ?? v, v)), null),
    dir: H.wind_direction_10m[b.s + H.wind_speed_10m.slice(b.s, b.e).indexOf(wMax)],
  };
}
function blockIcon(H, b, st) {
  const perHour = st.snow / (b.e - b.s);
  if (st.kind === 'mix') return ['🌨️', 'Snow and rain mixed'];
  if (st.kind === 'rain') return ['🌧️', 'Rain'];
  if (st.kind === 'snow') return perHour >= 1 ? ['❄️', 'Heavy snow'] : perHour >= 0.3 ? ['🌨️', 'Snow'] : ['🌨️', 'Light snow'];
  // Dry block: the most common sky condition.
  const n = {};
  for (const c of H.weather_code.slice(b.s, b.e)) if (c != null && c < 50) n[c] = (n[c] || 0) + 1;
  const code = Number(Object.keys(n).sort((x, y) => n[y] - n[x])[0] ?? 3);
  const [ic, text] = wmo(code);
  return [(b.hour >= 18 || b.hour < 6) && code <= 1 ? '🌙' : ic, text];
}
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (d) => (d == null ? '' : COMPASS[Math.round(d / 45) % 8]);
const amount = (v) => (v < 0.05 ? '–' : v < 10 ? r1(v) : r0(v));

const chart = { range: '3h', sel: 0, width: 0, select: null };
function renderMountain() {
  const H = state.om[state.elev]?.hourly;
  const box = $('#hourly-chart');
  if (!H) return;
  const nowKey = jstHourStr();
  const i0 = Math.max(0, H.time.findIndex((t) => t >= nowKey));
  const blocks = forecastBlocks(H, i0, chart.range);
  if (!blocks.length) { box.innerHTML = '<p class="muted">No forecast available.</p>'; return; }
  const F = freezeHours().freezing_level_height;
  const elevs = ['top', 'mid', 'base'].filter((e) => state.om[e]);
  for (const b of blocks) {
    b.at = Object.fromEntries(elevs.map((e) => [e, blockStats(state.om[e].hourly, b)]));
    b.st = b.at[state.elev];
    b.icon = blockIcon(H, b, b.st);
    const f = F.slice(b.s, b.e + 1).filter((v) => v != null);
    b.fLo = f.length ? Math.min(...f) : null;
    b.fHi = f.length ? Math.max(...f) : null;
  }

  // layout
  const labelW = 66;
  chart.width = box.clientWidth;
  const n = blocks.length;
  const cw = Math.max(44, Math.floor((chart.width - labelW) / n));
  const W = cw * n;
  const Y = { day: 14, time: 33, icon: 58, wind: 84, snow: 148, rain: 196, hi: 220, lo: 240, freeze: 266, top: 280, bottom: 490 };
  const height = Y.bottom + 2;
  const fMax = Math.max(0, ...blocks.map((b) => b.fHi ?? 0));
  const yMax = Math.min(3000, Math.max(1500, Math.ceil((fMax + 100) / 500) * 500));
  const ya = (m) => Y.bottom - (Math.min(yMax, Math.max(0, m)) / yMax) * (Y.bottom - Y.top);
  const snowMax = Math.max(3, ...blocks.map((b) => b.st.snow));
  const rainMax = Math.max(3, ...blocks.map((b) => b.st.rain));

  let g = `<defs>
    <pattern id="p-snow" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2.2" cy="2.2" r="1.5" fill="var(--snow)"/><circle cx="6.7" cy="6.7" r="1.5" fill="var(--snow)"/></pattern>
    <pattern id="p-rain" width="6" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(20)"><line x1="3" x2="3" y1="1" y2="7" stroke="var(--rain)" stroke-width="2" stroke-linecap="round"/></pattern>
    <pattern id="p-mix" width="14" height="12" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="6" r="1.6" fill="var(--snow)"/><line x1="11" x2="9" y1="2" y2="9" stroke="var(--rain)" stroke-width="2" stroke-linecap="round"/></pattern>
    <clipPath id="alt-clip"><rect x="0" y="${Y.top}" width="${W}" height="${Y.bottom - Y.top}"/></clipPath>
  </defs>`;
  g += `<rect id="col-hi" y="0" width="${cw}" height="${height}" fill="#fff" fill-opacity=".07"/>`;

  // altitude panel: mountain, above-zero air, then what falls at each elevation
  g += `<rect x="0" y="${Y.top}" width="${W}" height="${Y.bottom - Y.top}" fill="#0d1d33" fill-opacity=".6"/>`;
  const ridge = [[0, 420], [60, 610], [110, 540], [190, 860], [230, 800], [300, ELEV.top], [350, 900], [390, 960], [470, 600], [520, 680], [600, 420]];
  let hill = `M0,${Y.bottom}`;
  for (let x = 0; x < W; x += 600) hill += ridge.map(([dx, m]) => `L${x + dx},${ya(m).toFixed(1)}`).join('');
  g += `<g clip-path="url(#alt-clip)"><path d="${hill}V${Y.bottom}Z" fill="#1d3c62" fill-opacity=".75"/>`;
  const pts = [];
  blocks.forEach((b, k) => {
    for (let i = b.s; i < b.e + (k === n - 1 ? 1 : 0); i++) if (F[i] != null) pts.push([(k + (i - b.s) / (b.e - b.s)) * cw, ya(F[i])]);
  });
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  if (pts.length) g += `<path d="${line}L${pts.at(-1)[0]},${Y.bottom}L${pts[0][0]},${Y.bottom}Z" fill="var(--temp)" fill-opacity=".16"/>`;
  const BAND = { top: [(ELEV.top + ELEV.mid) / 2, ELEV.top + 130], mid: [(ELEV.mid + ELEV.base) / 2, (ELEV.top + ELEV.mid) / 2], base: [0, (ELEV.mid + ELEV.base) / 2] };
  blocks.forEach((b, k) => elevs.forEach((e) => {
    const s = b.at[e];
    if (!s.kind) return;
    const perHour = (s.snow / 0.7 + s.rain) / (b.e - b.s);
    const [lo, hi] = BAND[e];
    g += `<rect x="${k * cw + 3}" y="${ya(hi) + 1}" width="${cw - 6}" height="${ya(lo) - ya(hi) - 2}" rx="3" fill="url(#p-${s.kind})" opacity="${Math.min(1, 0.45 + perHour * 0.5).toFixed(2)}"/>`;
  }));
  g += '</g>';
  for (const e of ['top', 'mid', 'base']) {
    const on = e === state.elev;
    g += `<line x1="0" x2="${W}" y1="${ya(ELEV[e])}" y2="${ya(ELEV[e])}" stroke="${on ? 'var(--text)' : 'var(--line)'}" stroke-opacity="${on ? 0.55 : 1}"/>`;
  }
  for (let m = 1500; m < yMax; m += 500) g += `<line x1="0" x2="${W}" y1="${ya(m)}" y2="${ya(m)}" stroke="var(--line)" stroke-opacity=".6"/>`;
  if (pts.length) g += `<path d="${line}" fill="none" stroke="var(--temp)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;

  // rows
  g += `<line x1="0" x2="${W}" y1="${Y.snow}" y2="${Y.snow}" stroke="var(--line)"/><line x1="0" x2="${W}" y1="${Y.rain}" y2="${Y.rain}" stroke="var(--line)"/>`;
  const tint = (t) => (t > 0 ? `rgba(255,179,107,${Math.min(0.6, 0.2 + t / 15)})` : `rgba(57,135,229,${Math.min(0.6, 0.08 - t / 40)})`);
  const bar = (x, base, h, fill) => { const w = Math.min(24, cw - 16), r = Math.min(4, h); return `<path d="M${x - w / 2},${base}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z" fill="${fill}"/>`; };
  blocks.forEach((b, k) => {
    const x0 = k * cw, x = x0 + cw / 2, s = b.st;
    if (!k || b.date !== blocks[k - 1].date) {
      const p = parseYMD(b.date);
      const days = blocks.filter((o) => o.date === b.date).length;
      if (k) g += `<line x1="${x0}" x2="${x0}" y1="0" y2="${height}" stroke="var(--line)"/>`;
      g += `<text x="${x0 + 6}" y="${Y.day}" class="day-t ${inTrip(b.date) ? 'trip-t' : ''}">${DAY[p.dow]} ${p.d}${days > 1 ? ' ' + MON[p.m - 1] : ''}</text>`;
    }
    g += `<text x="${x}" y="${Y.time}" text-anchor="middle">${b.label}</text>`;
    g += `<text x="${x}" y="${Y.icon}" text-anchor="middle" class="ic-t">${b.icon[0]}</text>`;
    if (s.dir != null) g += `<path transform="translate(${x - 11},${Y.wind - 4}) rotate(${Math.round(s.dir + 180)})" d="M0,-6L4,5L0,2.5L-4,5Z" fill="var(--muted)"/>`;
    g += `<text x="${x - 2}" y="${Y.wind}" class="val ${s.wind >= 40 ? 'strong' : ''}">${r0(s.wind)}</text>`;
    for (const [v, max, base, room, fill] of [[s.snow, snowMax, Y.snow, 36, 'var(--snow)'], [s.rain, rainMax, Y.rain, 24, 'var(--rain)']]) {
      const h = v < 0.05 ? 0 : Math.max(2, (v / max) * room);
      if (h) g += bar(x, base, h, fill);
      g += `<text x="${x}" y="${base - h - 5}" text-anchor="middle" class="${h ? 'val strong' : ''}">${amount(v)}</text>`;
    }
    g += `<rect x="${x0 + 1}" y="${Y.hi - 14}" width="${cw - 2}" height="19" rx="3" fill="${tint(s.hi)}"/><text x="${x}" y="${Y.hi}" text-anchor="middle" class="val">${r0(s.hi)}°</text>`;
    g += `<rect x="${x0 + 1}" y="${Y.lo - 14}" width="${cw - 2}" height="19" rx="3" fill="${tint(s.feels)}"/><text x="${x}" y="${Y.lo}" text-anchor="middle" class="val">${r0(s.feels)}°</text>`;
    g += `<text x="${x}" y="${Y.freeze}" text-anchor="middle" class="${b.fHi > 0 ? 'val' : ''}">${b.fHi > 0 ? Math.round(b.fHi / 10) * 10 : '–'}</text>`;
    for (const e of elevs) {
      const y = ya(ELEV[e]);
      g += `<rect x="${x - 15}" y="${y - 8}" width="30" height="16" rx="4" fill="#0b1726" fill-opacity=".88"/><text x="${x}" y="${y + 4}" text-anchor="middle" class="val">${r0(b.at[e].hi)}°</text>`;
    }
  });

  // fixed labels on the left
  const lab = (y, t, sub = '', on = false) => `<text x="0" y="${y}" class="${on ? 'val strong' : ''}">${t}${sub ? `<tspan class="sub"> ${sub}</tspan>` : ''}</text>`;
  let l = lab(Y.wind, 'Wind', 'km/h') + lab(Y.snow - 5, 'Snow', 'cm') + lab(Y.rain - 5, 'Rain', 'mm') + lab(Y.hi, 'High', '°C') + lab(Y.lo, 'Feels', '°C') + lab(Y.freeze, '0° level', 'm');
  for (const e of ['top', 'mid', 'base']) l += lab(ya(ELEV[e]) + 4, ELEV_NAME[e], `${ELEV[e]} m`, e === state.elev);
  for (let m = 1500; m < yMax; m += 500) l += lab(ya(m) + 4, '', `${m} m`);

  const scroll = $('.mt-scroll', box)?.scrollLeft || 0;
  box.innerHTML = `<div class="mt"><svg class="mt-labels" width="${labelW}" height="${height}" aria-hidden="true">${l}</svg>
    <div class="mt-scroll" tabindex="0" role="group" aria-label="Mountain forecast. Use the left and right arrow keys to move between periods."><svg width="${W}" height="${height}" aria-hidden="true">${g}</svg></div></div>
    <div class="mt-read" aria-live="polite"></div>`;
  const sc = $('.mt-scroll', box);
  sc.scrollLeft = scroll;

  chart.select = (k, reveal) => {
    chart.sel = k = Math.max(0, Math.min(n - 1, k));
    $('#col-hi').setAttribute('x', k * cw);
    const b = blocks[k], s = b.st, p = parseYMD(b.date);
    const kinds = elevs.map((e) => {
      const a = b.at[e];
      const t = [a.snow >= 0.05 ? `${amount(a.snow)} cm snow` : '', a.rain >= 0.05 ? `${amount(a.rain)} mm rain` : ''].filter(Boolean).join(' + ') || 'dry';
      return `<span>${ELEV_NAME[e]} <b>${t}</b>, ${r0(a.lo)} to ${r0(a.hi)}°</span>`;
    }).join('');
    const fz = b.fHi == null ? 'no data' : b.fHi <= 0 ? 'below sea level' : `${Math.max(0, Math.round(b.fLo / 10) * 10)}–${Math.round(b.fHi / 10) * 10} m`;
    $('.mt-read', box).innerHTML = `<span><b>${DAY[p.dow]} ${p.d}, ${b.span}</b> ${b.icon[1]}</span>${kinds}<span>0° level <b>${fz}</b></span><span>Wind <b>${compass(s.dir)} ${r0(s.wind)}</b> km/h${s.gust == null ? '' : `, gusts ${r0(s.gust)}`}</span>`;
    if (reveal) {
      if (k * cw < sc.scrollLeft) sc.scrollLeft = k * cw;
      else if ((k + 1) * cw > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = (k + 1) * cw - sc.clientWidth;
    }
  };
  const pick = (ev) => chart.select(Math.floor((ev.clientX - sc.firstElementChild.getBoundingClientRect().left) / cw));
  sc.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse') pick(ev); });
  sc.addEventListener('click', pick);
  sc.addEventListener('keydown', (ev) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (d) { ev.preventDefault(); chart.select(chart.sel + d, true); }
  });
  chart.select(chart.sel);
}
$$('#range-seg button').forEach((b) => b.addEventListener('click', () => {
  chart.range = b.dataset.range;
  chart.sel = 0;
  $$('#range-seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  const sc = $('#hourly-chart .mt-scroll');
  if (sc) sc.scrollLeft = 0;
  renderMountain();
}));
new ResizeObserver(() => {
  const w = $('#hourly-chart').clientWidth;
  if (w && w !== chart.width) renderMountain();
}).observe($('#hourly-chart'));

function renderModels() {
  const d = state.models;
  if (!d) {
    if (state.lastLoad) $('#models').innerHTML = '<p class="muted small">The model comparison comes from Open-Meteo, which isn\'t available right now.</p>';
    return;
  }
  const days = d.daily.time.slice(0, 8);
  const heat = (v) => (v == null ? '' : `background: rgba(185,226,255,${Math.min(0.75, v / 25)}); color:${v > 12 ? '#0b1726' : 'inherit'}`);
  const rows = MODELS.map(([k, name]) => {
    const vals = d.daily[`snowfall_sum_${k}`] || [];
    const tot = sum(vals.slice(0, days.length));
    return `<tr><td>${name}</td>${days.map((_, i) => `<td class="heat" style="${heat(vals[i])}">${vals[i] == null ? '–' : r0(vals[i])}</td>`).join('')}<td><b>${r0(tot)}</b></td></tr>`;
  }).join('');
  $('#models').innerHTML = `<table><thead><tr><th></th>${days.map((t) => { const p = parseYMD(t); return `<th style="${inTrip(t) ? 'color:var(--trip)' : ''}">${DAY[p.dow]}<br>${p.d}</th>`; }).join('')}<th>Σ</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderModelDepth() {
  if (!ELEVS.some((e) => state.om[e]?.hourly.snow_depth.some((v) => v != null))) {
    $('#model-depth').innerHTML = '<p class="muted small">The snowpack estimate comes from Open-Meteo, which isn\'t available right now. The measured depths above are unaffected.</p>';
    return;
  }
  const parts = ['top', 'mid', 'base'].filter((e) => state.om[e]).map((e) => {
    const H = state.om[e].hourly;
    let i = H.time.indexOf(jstHourStr()); if (i < 0) i = 48;
    const now = H.snow_depth[i], d48 = H.snow_depth[Math.max(0, i - 48)];
    const in7 = H.snow_depth[Math.min(H.snow_depth.length - 1, i + 24 * 7)];
    return `<div><div class="lbl">${e === 'top' ? 'Summit' : e === 'mid' ? 'Mid' : 'Base'} · ${ELEV[e]} m</div>
      <div class="big-stat">${now == null ? '–' : r0(now * 100)}<small> cm</small></div>
      <div class="muted small">48 h ago ${d48 == null ? '–' : r0(d48 * 100)} cm · in 7 days ${in7 == null ? '–' : r0(in7 * 100)} cm</div></div>`;
  });
  $('#model-depth').innerHTML = `<div class="sum-grid">${parts.join('')}</div>`;
}

// ---------- JMA forecast ----------
async function loadJMA() {
  state.jma = await getJSON(`https://www.jma.go.jp/bosai/forecast/data/forecast/${JMA_OFFICE}.json`);
}
function renderJMA() {
  const d = state.jma;
  if (!d) return;
  const short = d[0];
  const ts0 = short.timeSeries[0];
  const area = ts0.areas.find((a) => a.area.code === JMA_AREA) || ts0.areas[0];
  const popTs = short.timeSeries[1];
  const popArea = popTs.areas.find((a) => a.area.code === JMA_AREA) || popTs.areas[0];
  const today = jstDateStr();
  const tomorrow = jstDateStr(new Date(Date.now() + 864e5));
  const days = ts0.timeDefines.map((t, i) => {
    const date = t.slice(0, 10);
    if (date < today) return '';
    const pops = popTs.timeDefines.map((pt, j) => (pt.slice(0, 10) === date ? popArea.pops[j] : null)).filter((v) => v !== null && v !== '');
    const p = parseYMD(date);
    const ja = (area.weathers[i] || '').replace(/\s+/g, ' ');
    return `<div class="jma-day ${inTrip(date) ? 'trip' : ''}">
      <div class="row between"><b>${date === today ? 'Today' : date === tomorrow ? 'Tomorrow' : DAY[p.dow]} <span class="muted small">${p.d} ${MON[p.m - 1]}</span></b>${jmaIcon(area.weatherCodes[i])}</div>
      <div class="en">${esc(jmaText(area.weatherCodes[i]))}</div>
      <div class="ja" lang="ja">${esc(ja)}</div>
      ${pops.length ? `<div class="pop">Precip chance ${pops.map((v) => v + '%').join(' · ')}</div>` : ''}
    </div>`;
  }).join('');

  // weekly
  const wk = d[1];
  let week = '';
  if (wk) {
    const w0 = wk.timeSeries[0], wa = w0.areas[0];
    const wt = wk.timeSeries[1]?.areas?.[0];
    const cols = w0.timeDefines.map((t, i) => ({ t: t.slice(0, 10), code: wa.weatherCodes[i], pop: wa.pops[i], rel: wa.reliabilities?.[i], lo: wt?.tempsMin?.[i], hi: wt?.tempsMax?.[i] }));
    week = `<div class="jma-week table-wrap"><table>
      <thead><tr><th>Week ahead</th>${cols.map((c) => { const p = parseYMD(c.t); return `<th style="${inTrip(c.t) ? 'color:var(--trip)' : ''}">${DAY[p.dow]} ${p.d}</th>`; }).join('')}</tr></thead>
      <tbody>
        <tr><td></td>${cols.map((c) => `<td title="${esc(jmaText(c.code))}">${jmaIcon(c.code)}</td>`).join('')}</tr>
        <tr><td class="muted">Precip %</td>${cols.map((c) => `<td>${c.pop || '–'}</td>`).join('')}</tr>
        <tr><td class="muted">Asahikawa °C</td>${cols.map((c) => `<td>${c.hi || '–'}<span class="muted">/</span><span style="color:var(--cold)">${c.lo || '–'}</span></td>`).join('')}</tr>
        <tr><td class="muted">Confidence</td>${cols.map((c) => `<td class="muted">${c.rel || ''}</td>`).join('')}</tr>
      </tbody></table>
      <p class="muted small" style="margin:6px 0 0">Confidence: A is high, C is low. Temperatures are for Asahikawa, about 50 km north. Furano is usually a degree or two colder.</p></div>`;
  }
  const issued = new Date(short.reportDatetime);
  $('#jma').innerHTML = `<div class="muted small" style="margin-bottom:8px">Kamikawa region · issued ${fmtTimeJST(issued)}, ${ago(issued)}</div><div class="jma-days">${days}</div>${week}`;
}

// ---------- AMeDAS snow depth ----------
function amedasKeyToDate(k) { // "20261219030000" JST
  return new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8), +k.slice(8, 10) - 9, +k.slice(10, 12)));
}
async function loadAmedas() {
  const latest = new Date((await getText('https://www.jma.go.jp/bosai/amedas/data/latest_time.txt')).trim());
  const blocks = [];
  const p = jstParts(latest);
  let base = Date.UTC(p.y, p.m - 1, p.d, Math.floor(p.h / 3) * 3); // JST wall time as UTC ms
  for (let k = 0; k < 24; k++) { // 72 h of 3-hour files
    const t = new Date(base - k * 3 * 3600e3);
    blocks.push(`${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}_${pad(t.getUTCHours())}`);
  }
  const out = await Promise.all(AMEDAS.map(async (st) => {
    const files = await Promise.all(blocks.map((b) => getJSON(`https://www.jma.go.jp/bosai/amedas/data/point/${st.id}/${b}.json`).catch(() => ({}))));
    const rows = Object.entries(Object.assign({}, ...files)).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ t: amedasKeyToDate(k), ...v }));
    return { ...st, rows };
  }));
  state.amedas = { latest, stations: out };
}
function val(row, key) { const v = row?.[key]; return Array.isArray(v) && v[1] === 0 ? v[0] : (Array.isArray(v) ? v[0] : null); }
function renderAmedas() {
  const a = state.amedas;
  if (!a) return;
  $('#amedas').innerHTML = a.stations.map((st) => {
    const withSnow = st.rows.filter((r) => val(r, 'snow') != null);
    const last = withSnow.at(-1);
    const lastT = [...st.rows].reverse().find((r) => val(r, 'temp') != null);
    const depth = val(last, 'snow');
    const new24 = val(last, 'snow24h');
    const new12 = val(last, 'snow12h');
    const day72 = withSnow[0] ? depth - val(withSnow[0], 'snow') : null;
    return `<article class="card station">
      <header class="card-h"><h2>${st.name} <span class="muted small" lang="ja">${st.ja}</span></h2><span class="muted small">${st.alt} m</span></header>
      <div class="depth">${depth ?? '–'}<small> cm</small></div>
      <div><span class="delta">${new24 != null ? `+${new24} cm` : '–'}</span> <span class="muted small">new snow 24 h</span>${new12 != null ? ` · <span class="muted small">12 h +${new12}</span>` : ''}</div>
      <div class="muted small" style="margin-top:6px">${lastT ? `${r1(val(lastT, 'temp'))}°C · ` : ''}${day72 != null ? `${day72 >= 0 ? '+' : ''}${day72} cm in 72 h · ` : ''}${last ? fmtTimeJST(last.t) : ''}</div>
    </article>`;
  }).join('');
  renderDepthChart();
}
function renderDepthChart() {
  const a = state.amedas;
  const series = a.stations.map((st) => st.rows.filter((r) => val(r, 'snow') != null).map((r) => [r.t.getTime(), val(r, 'snow')]));
  const all = series.flat();
  if (!all.length) { $('#depth-chart').innerHTML = '<p class="muted">No snow depth reported yet.</p>'; return; }
  const W = 640, h = 200, padL = 34, padR = 12, top = 10, bottom = 26;
  const t0 = Math.min(...all.map((p) => p[0])), t1 = Math.max(...all.map((p) => p[0]));
  const vmax = Math.max(20, Math.ceil(Math.max(...all.map((p) => p[1])) / 20) * 20);
  const x = (t) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
  const y = (v) => top + (h - top - bottom) * (1 - v / vmax);
  const colors = ['#b9e2ff', '#7ee0b2', '#ffd166'];
  let g = '';
  for (let v = 0; v <= vmax; v += vmax / 4) g += `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" stroke="#24476f" stroke-width=".6"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  // midnight ticks (JST)
  const firstMid = Math.ceil((t0 + 9 * 3600e3) / 864e5) * 864e5 - 9 * 3600e3;
  for (let t = firstMid; t <= t1; t += 864e5) { const p = jstParts(new Date(t)); g += `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${h - bottom}" stroke="#24476f"/><text x="${x(t) + 3}" y="${h - bottom + 14}">${DAY[p.dow]} ${p.d}</text>`; }
  series.forEach((s, i) => {
    if (!s.length) return;
    g += `<path d="${s.map((p, k) => `${k ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')}" fill="none" stroke="${colors[i]}" stroke-width="2"/>`;
  });
  const legend = a.stations.map((st, i) => `<span><i style="background:${colors[i]}"></i>${st.name}</span>`).join(' ');
  $('#depth-chart').innerHTML = `<svg viewBox="0 0 ${W} ${h}" width="100%" role="img" aria-label="Snow depth last 72 hours">${g}</svg><div class="legend" style="gap:12px">${legend}</div>`;
}

// ---------- webcams ----------
function mountCams(scope) {
  $$('.cam-frame', scope).forEach((el) => {
    if (el.querySelector('iframe')) return;
    el.innerHTML = '<div class="ph">Loading camera…</div>';
    const f = document.createElement('iframe');
    f.src = el.dataset.src;
    f.title = el.dataset.title;
    f.addEventListener('load', () => el.querySelector('.ph')?.remove());
    f.allow = 'fullscreen; autoplay';
    f.allowFullscreen = true;
    el.appendChild(f);
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-reload]');
  if (!b) return;
  const fr = b.closest('.card').querySelector('iframe');
  if (fr) { const s = fr.src; fr.src = 'about:blank'; setTimeout(() => (fr.src = s), 50); }
});

// ---------- tabs ----------
function showTab(name) {
  if (!$(`#tab-${name}`)) name = 'forecast';
  $$('.tab').forEach((t) => t.toggleAttribute('data-active', t.id === `tab-${name}`));
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  if (name === 'cams' || name === 'snow') mountCams($(`#tab-${name}`));
  if (location.hash.slice(1) !== name) history.replaceState(null, '', `#${name}`);
  window.scrollTo({ top: 0 });
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function setElev(elev) {
  state.elev = elev;
  $$('#elev-seg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.elev === elev)));
}
$$('#elev-seg button').forEach((b) => b.addEventListener('click', () => {
  // Stay put if this elevation has no data, so numbers aren't shown under another one's name.
  if (!state.om[b.dataset.elev]) { showStatus('No forecast for this elevation yet. Tap ↻ to try again.'); return; }
  setElev(b.dataset.elev);
  renderForecast();
  renderModelDepth();
}));

// ---------- status / load ----------
function showStatus(msg) {
  const s = $('#status');
  if (!msg) { s.hidden = true; return; }
  s.textContent = msg; s.hidden = false;
}
async function loadAll() {
  const btn = $('#refresh');
  btn.classList.add('spin');
  fallback = null; limited = false; savedAt = null; retryAt = null;
  const errors = [];
  const tasks = [
    loadForecast().then(renderForecast),
    loadModels(),
    loadJMA().then(renderJMA),
    loadAmedas().then(renderAmedas),
  ].map((p) => p.catch((e) => { console.error(e); errors.push(e); }));
  await Promise.all(tasks);
  state.lastLoad = Date.now();
  renderModels();
  renderModelDepth();
  renderForecast();
  btn.classList.remove('spin');
  $('#fc-updated').textContent = state.om[state.elev] ? `Updated ${fmtTimeJST(savedAt && state.source === 'om' ? new Date(savedAt) : new Date())}` : '';
  const have = state.om[state.elev];
  if (have && state.source === 'met' && navigator.onLine) showStatus(`${limited ? limitMsg() : "Open-Meteo isn't responding"}. Using MET Norway's forecast instead, which has less detail.`);
  else if (limited) showStatus(`${limitMsg()}. ${have ? 'Showing the last saved forecast.' : "The backup forecast didn't load either. Tap ↻ to try again."}`);
  else if (fallback === 'error') showStatus('A weather service had a problem. Showing the last saved data.');
  else if (!navigator.onLine || fallback) showStatus(`Offline: showing the last saved data${errors.length ? ', and some sections couldn\'t load' : ''}.`);
  else if (errors.length) showStatus(`${errors.length} source${errors.length > 1 ? 's' : ''} didn't respond. Tap ↻ to try again.`);
  else showStatus('');
}
$('#refresh').addEventListener('click', () => loadAll());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - state.lastLoad > 10 * 60 * 1000) { renderTripLine(); loadAll(); }
});
setInterval(() => { if (document.visibilityState === 'visible') loadAll(); }, REFRESH_MS);
window.addEventListener('online', () => loadAll());

// ---------- trip form ----------
$('#trip-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.end.value < f.start.value) { alert('The leave date must be on or after the arrival date.'); return; }
  localStorage.setItem('trip', JSON.stringify({ start: f.start.value, end: f.end.value }));
  renderTripLine(); renderForecast(); renderModels(); renderJMA();
});
$('#trip-reset').addEventListener('click', () => {
  localStorage.removeItem('trip');
  renderTripLine(); renderForecast(); renderModels(); renderJMA();
});

// ---------- PWA ----------
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); deferredPrompt = e;
  $('#install-hint').innerHTML = '<button class="btn" id="install-btn" style="margin-top:12px">Install app</button>';
  $('#install-btn').onclick = async () => { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('#install-hint').textContent = ''; };
});
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
  $('#install-hint').innerHTML = '<p style="margin-top:12px">To install on iPhone, open this page in Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>.</p>';
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed', e));
}

// ---------- boot ----------
renderTripLine();
showTab(location.hash.slice(1) || 'forecast');
loadAll();
