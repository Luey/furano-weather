# Furano Snow

An installable web app (PWA) for Furano Ski Resort, Hokkaido. It works on desktop and mobile:

- **Forecast**: current conditions and a 16-day outlook for the top (1074 m), mid and base, a mountain chart showing the freezing level and where snow turns to rain (3 or 7 days), plus snowfall from the JMA, ECMWF, GFS and ICON models side by side, and JMA's official forecast for the Kamikawa region.
- **Snow depth**: live JMA AMeDAS snow depth for Furano, Biei and Ikutora, a 72-hour chart, modelled snowpack on the mountain, and the summit snow-stake camera.
- **Webcams**: the resort's official ropeway-summit and snow-stake cameras, the Panomax panorama of the Furano zone, and Rhythm Japan's street camera in Kitanomine.
- **Sources**: links to snow-forecast.com, SnowJapan, SnowStash and JMA, plus your trip dates (trip days are highlighted).

It's all static files with no build step and no backend. Data comes straight from the browser:
JMA (`www.jma.go.jp/bosai/…`) and Open-Meteo, with MET Norway (`met.js`) as the backup
when Open-Meteo is down or its per-connection request limit is used up. All three allow cross-origin requests. snow-forecast.com,
SnowJapan and SnowStash block other sites from reading their data, so the app links to them instead.
The service worker keeps the last-loaded data for offline use, which helps on the lift with no signal.

## Run locally

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765.

## Deploy

Installing a PWA needs HTTPS, so host the folder on any static host, for example:

- **GitHub Pages**: push this folder to a repo, then Settings → Pages → deploy from branch.
- **Netlify / Cloudflare Pages**: drag and drop the folder, or connect the repo.

On iPhone: open the site in Safari, tap Share, then Add to Home Screen. On Android or desktop Chrome: use the
install button in the address bar, or the one on the Sources tab.

After changing the app's files, bump `VERSION` in `sw.js`.
