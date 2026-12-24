# Furano Snow

An installable web app (PWA) for Furano Ski Resort, Hokkaido: one 3D map of the mountain, on desktop and mobile. It shows:

- **Forecast**: 7 days of new snow, rain, temperature, feels-like and wind for the top (1074 m), mid and base, with the freezing level drawn across the mountain.
- **Lifts and runs**: what's open, with lift hours.
- **Snow depth**: top and base from the resort, plus the town's gauge.
- **Webcams**: ropeway summit, snow stake, Furano zone and Kitanomine street.
- **SnowJapan's daily report**, opened from the map.

It's all static files with no build step and no backend.

## Data

| What | Source | How often |
|---|---|---|
| Forecast | Open-Meteo, or MET Norway (`met.js`) when that's down | On opening, at most once an hour |
| Town snow depth | JMA AMeDAS station 12626 | On opening, at most once an hour |
| Lifts, runs, depth at top and base | [Furapuri](https://furapuri.com/ski/) | Every 2 hours, by a GitHub job |

Browsers can't read Furapuri's file from another site, so the `Update lift status` job copies it into `resort.js`. The file
isn't a documented API. If its format changes, the job fails and the last good copy stays, with its date.

- Update it by hand: `node scripts/update-resort.mjs`
- Test the script: `node --test scripts/`

`terrain.js` holds the ground heights, lift lines and runs. The last-loaded data is kept for use without a signal.

## Run locally

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765.

## Deploy

GitHub Pages serves the `main` branch at https://luey.github.io/furano-weather/.

On iPhone: open the site in Safari, tap Share, then Add to Home Screen. On Android or desktop Chrome: use the
install button in the address bar.

After adding or renaming a file, update the list in `sw.js` and bump its cache version.
