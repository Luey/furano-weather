import { TELOPS } from './jma-codes.js';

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

let fromCache = false;
async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  if (res.headers.get('x-sw-cache')) fromCache = true;
  return res.json();
}
async function getText(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  if (res.headers.get('x-sw-cache')) fromCache = true;
  return res.text();
}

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
const state = { elev: 'top', om: {}, models: null, jma: null, amedas: null, lastLoad: 0 };

// ---------- Open-Meteo ----------
function omUrl(elev) {
  const p = new URLSearchParams({
    latitude: RESORT.lat, longitude: RESORT.lon, elevation: ELEV[elev],
    hourly: 'temperature_2m,apparent_temperature,snowfall,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,visibility,freezing_level_height,snow_depth',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max',
    timezone: 'Asia/Tokyo', forecast_days: 16, past_days: 2,
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}
async function loadOM(elev) {
  state.om[elev] = await getJSON(omUrl(elev));
  return state.om[elev];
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
      <div><span>Freezing lvl</span><b>${H.freezing_level_height[i0] == null ? '–' : H.freezing_level_height[i0] <= 0 ? 'Surface' : r0(H.freezing_level_height[i0]) + ' m'}</b></div>
    </div>`;

  // summary
  const next24 = sum(H.snowfall.slice(i0, i0 + 24));
  const next72 = sum(H.snowfall.slice(i0, i0 + 72));
  const past48 = sum(H.snowfall.slice(Math.max(0, i0 - 48), i0));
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
    : `<p class="muted small" style="margin:10px 0 0">Your trip dates aren't within the 16-day forecast yet.</p>`;
  $('#summary-card').innerHTML = `
    <header class="card-h"><h2>Snowfall</h2><span class="muted small">${ELEV[state.elev]} m</span></header>
    <div class="sum-grid">
      <div><div class="lbl">Last 48 h</div><div class="big-stat">${r0(past48)}<small> cm</small></div></div>
      <div><div class="lbl">Next 24 h</div><div class="big-stat">${r0(next24)}<small> cm</small></div></div>
      <div><div class="lbl">Next 72 h</div><div class="big-stat">${r0(next72)}<small> cm</small></div></div>
    </div>
    <div class="verdict ${cls}">${verdict}</div>
    ${tripNote}`;

  renderHourly(H, i0);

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
    return `<div class="day ${t === today ? 'today' : ''} ${trip ? 'trip' : ''}" title="${esc(wmo(D.weather_code[i])[1])}">
      ${trip ? '<span class="badge trip">TRIP</span>' : pow ? '<span class="badge pow">POW</span>' : ''}
      <div class="dname">${t === today ? 'Today' : DAY[dd.dow]}</div>
      <div class="ddate">${dd.d} ${MON[dd.m - 1]}</div>
      <div class="dicon">${ic}</div>
      <div class="dsnow ${sn < 0.5 ? 'zero' : ''}">${sn < 0.5 ? '—' : r0(sn) + ' cm'}</div>
      <div class="snowbar" style="width:${Math.round((sn / maxSnow) * 100)}%"></div>
      <div class="dtemp"><span>${r0(D.temperature_2m_max[i])}°</span> / <span class="lo">${r0(D.temperature_2m_min[i])}°</span></div>
      <div class="dwind">💨 ${r0(D.wind_speed_10m_max[i])} km/h</div>
    </div>`;
  }).join('');
}

function renderHourly(H, i0) {
  const n = Math.min(72, H.time.length - i0);
  const colW = 14, padL = 30, padR = 30, top = 18, h = 200, bottom = 34;
  const W = padL + padR + n * colW, plotH = h - top - bottom;
  const snow = H.snowfall.slice(i0, i0 + n);
  const temp = H.temperature_2m.slice(i0, i0 + n);
  const smax = Math.max(1, Math.ceil(Math.max(...snow)));
  const tmin = Math.floor(Math.min(...temp) - 1), tmax = Math.ceil(Math.max(...temp) + 1);
  const ys = (v) => top + plotH - (v / smax) * plotH;
  const yt = (v) => top + plotH - ((v - tmin) / (tmax - tmin)) * plotH;
  let g = '';
  // zero-degree line
  if (tmin < 0 && tmax > 0) g += `<line x1="${padL}" x2="${W - padR}" y1="${yt(0)}" y2="${yt(0)}" stroke="#ffb36b" stroke-opacity=".25" stroke-dasharray="3 4"/>`;
  for (let k = 0; k < n; k++) {
    const t = H.time[i0 + k];
    const hr = Number(t.slice(11, 13));
    const x = padL + k * colW;
    if (hr === 0) {
      const dd = parseYMD(t.slice(0, 10));
      g += `<line x1="${x}" x2="${x}" y1="${top - 6}" y2="${h - bottom}" stroke="#24476f"/>`;
      g += `<text x="${x + 4}" y="${top - 6}" style="fill:${inTrip(t.slice(0, 10)) ? 'var(--trip)' : 'var(--text)'};font-weight:600">${DAY[dd.dow]} ${dd.d}</text>`;
    }
    if (hr % 6 === 0) g += `<text x="${x + colW / 2}" y="${h - bottom + 14}" text-anchor="middle">${pad(hr)}</text>`;
    const s = snow[k] || 0;
    if (s > 0) g += `<rect x="${x + 2}" y="${ys(s)}" width="${colW - 4}" height="${top + plotH - ys(s)}" rx="2" fill="#b9e2ff"><title>${t.slice(11)} · ${r1(s)} cm</title></rect>`;
  }
  const path = temp.map((v, k) => `${k ? 'L' : 'M'}${padL + k * colW + colW / 2},${yt(v)}`).join('');
  g += `<path d="${path}" fill="none" stroke="#ffb36b" stroke-width="2" stroke-linejoin="round"/>`;
  // axes labels
  g += `<text x="${padL - 6}" y="${top + 4}" text-anchor="end">${smax}</text><text x="${padL - 6}" y="${top + plotH}" text-anchor="end">0</text>`;
  g += `<text x="${W - padR + 6}" y="${yt(tmax) + 4}" style="fill:#ffb36b">${tmax}°</text><text x="${W - padR + 6}" y="${yt(tmin)}" style="fill:#ffb36b">${tmin}°</text>`;
  const total = sum(snow);
  g += `<text x="${padL}" y="${h - 4}">Total ${r0(total)} cm over ${n} h · times JST</text>`;
  $('#hourly-chart').innerHTML = `<svg width="100%" style="min-width:${W}px;max-height:260px" viewBox="0 0 ${W} ${h}" role="img" aria-label="Hourly snowfall and temperature">${g}</svg>`;
}

function renderModels() {
  const d = state.models;
  if (!d) return;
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

$$('#elev-seg button').forEach((b) => b.addEventListener('click', async () => {
  state.elev = b.dataset.elev;
  $$('#elev-seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  if (!state.om[state.elev]) { try { await loadOM(state.elev); } catch (e) { showStatus('Could not load the forecast for this elevation.'); } }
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
  fromCache = false;
  const errors = [];
  const tasks = [
    loadOM(state.elev).then(renderForecast),
    ...['top', 'mid', 'base'].filter((e) => e !== state.elev).map((e) => loadOM(e)),
    loadModels().then(renderModels),
    loadJMA().then(renderJMA),
    loadAmedas().then(renderAmedas),
  ].map((p) => p.catch((e) => { console.error(e); errors.push(e); }));
  await Promise.all(tasks);
  renderModelDepth();
  renderForecast();
  state.lastLoad = Date.now();
  btn.classList.remove('spin');
  $('#fc-updated').textContent = `Updated ${fmtTimeJST(new Date())}`;
  if (!navigator.onLine || fromCache) showStatus(`Offline: showing the last saved data${errors.length ? ', and some sections couldn\'t load' : ''}.`);
  else if (errors.length) showStatus(`${errors.length} source${errors.length > 1 ? 's' : ''} didn't respond. Pull to refresh or tap ↻ to try again.`);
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
