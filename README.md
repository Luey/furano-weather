# Furano Snow

An installable web app (PWA) for Furano Ski Resort, Hokkaido: one 3D map of the mountain, on desktop and mobile. It shows:

- **Forecast**: 7 days of new snow, rain, temperature, feels-like and wind for the top (1074 m), mid and base, with a blue shade across the mountain at the freezing level.
- **Lifts and runs**: what's open, with lift hours.
- **Snow depth**: top and base, from the resort.
- **Webcams**: ropeway summit, snow stake, Furano zone and Kitanomine street.
- **SnowJapan's daily report**, opened from the map.

It's all static files with no build step and no backend.

## Data

| What | Source | How often |
|---|---|---|
| Forecast | JMA's model through Open-Meteo, or MET Norway (`met.js`) when that's down | On opening, at most once an hour |
| Lifts, runs, depth at top and base | [Furapuri](https://furapuri.com/ski/) | Every 2 hours, by a GitHub job |

Browsers can't read Furapuri's file from another site, so the `Update lift status` job copies it into `resort.js`. The file
isn't a documented API. If its format changes, the job fails and the last good copy stays, with its date.

- Update it by hand: `node scripts/update-resort.mjs`
- Test the script and the forecast calculations: `node --test scripts/`

`forecast.js` works out the daily figures. Snow, rain and the freezing altitude cover the whole day, because a warm
night melts the snow too. Everything else covers 08:00 to 16:00, when lifts run. The freezing altitude comes from JMA's temperatures at several heights, and the top's wind from its
winds at summit height. JMA has no gusts. One forecast square covers the top and mid, so they share a snow figure.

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
