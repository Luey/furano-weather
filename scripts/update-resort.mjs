// Copies Furano's lift, run and snow depth status into designs/resort.js.
// The source is the file behind https://furapuri.com/ski/, the New Furano Prince Hotel's status page.
// It isn't a documented API and browsers can't read it from another site, so a GitHub job runs this.
// Anything unexpected throws, which leaves the last good copy in place.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const SOURCE = 'https://furapuri.com/ski/data.json';
const TARGET = new URL('../designs/resort.js', import.meta.url);

const LIFTS = [
  { code: 'A', id: 'ropeway', name: 'Ropeway', zone: 'Furano' },
  { code: 'B', id: 'dh1', name: 'Downhill 1', zone: 'Furano' },
  { code: 'D', id: 'dh2', name: 'Downhill 2', zone: 'Furano' },
  { code: 'E', id: 'dh3', name: 'Downhill 3', zone: 'Furano' },
  { code: 'C', id: 'prince', name: 'Prince', zone: 'Furano' },
  { code: 'H', id: 'link', name: 'Link', zone: 'Kitanomine' },
  { code: 'K', id: 'gondola', name: 'Gondola', zone: 'Kitanomine' },
  { code: 'F', id: 'kita1', name: 'Kitanomine 1', zone: 'Kitanomine' },
  { code: 'G', id: 'kita2', name: 'Kitanomine 2', zone: 'Kitanomine' },
];
const REASONS = { 2: 'high wind', 3: 'fault', 4: 'maintenance' };

// 1 beginner, 2 intermediate, 3 advanced.
const RUNS = {
  D1: 1, D2: 1, B1: 1, B2: 1, C1: 1, E2: 2, D3: 2, A2: 2, A1: 2, C2: 2, H1: 2, E1: 3, A4: 3, A3: 3,
  G1: 1, F1: 1, F4: 1, F5: 1, F6: 1, F7: 1, G2: 2, F2: 2, K1: 2, G3: 2, K2: 3, K4: 3, K3: 3, PZ: 3,
};
const CLOSED = 3; // the other run codes are 0 groomed, 1 not groomed and 2 night skiing

const check = (ok, message) => { if (!ok) throw new Error(`Unexpected lift data: ${message}`); };

export function toResort(data, modified) {
  check(!Number.isNaN(modified.getTime()), 'no modified time');
  const [date, time] = new Date(modified.getTime() + 9 * 3600e3).toISOString().slice(0, 16).split('T'); // Japan time

  const lifts = LIFTS.map(({ code, ...lift }) => {
    const row = data.lgrs?.find((l) => l.id === code);
    check(Number.isInteger(row?.status), `lift ${code} is missing`);
    const open = row.status === 0, hours = row.operating_hours?.trim() ?? '';
    check(!open || /^\d{1,2}:\d\d-\d{1,2}:\d\d$/.test(hours), `hours for lift ${code}`);
    return { ...lift, open, ...(open ? { hours: hours.replace('-', '–') } : { reason: REASONS[row.status] }) };
  });

  // Runs are reported in sections: A1-1, A1-2 and so on.
  const unreported = [];
  const runs = Object.entries(RUNS).map(([id, level]) => {
    const parts = (data.courses ?? []).filter((c) => c.id.split('-')[0] === id);
    check(parts.every((c) => Number.isInteger(c.status)), `run ${id}`);
    if (!parts.length) unreported.push(id);
    const shut = parts.filter((c) => c.status === CLOSED).length;
    return { id, level, status: shut === parts.length ? 'closed' : shut ? 'part' : 'open' };
  });
  check(unreported.length < 5, `no status for runs ${unreported.join(', ')}`);

  const depth = (name) => {
    const cm = Number(data.weathers?.find((w) => w.name_en === name)?.snowbase || NaN);
    check(cm >= 0 && cm < 1000, `${name} snow depth`);
    return cm;
  };
  return { date, time, url: 'https://furapuri.com/ski/', depth: { top: depth('Top'), base: depth('Bottom') }, lifts, runs, unreported };
}

const toFile = (resort) => `// Written by scripts/update-resort.mjs. Don't edit by hand.\nexport default ${JSON.stringify(resort, null, 2)};\n`;

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20e3) });
  if (!res.ok) throw new Error(`${res.status} from ${SOURCE}`);
  const resort = toResort(await res.json(), new Date(res.headers.get('last-modified')));
  const next = toFile(resort), changed = next !== await readFile(TARGET, 'utf8').catch(() => '');
  if (changed) await writeFile(TARGET, next);
  console.log(`${changed ? 'Updated' : 'No change'}: ${resort.date} ${resort.time}, ${resort.lifts.filter((l) => l.open).length} lifts open`);
}
