# React version of All European Wechselwerk

A static web app (Vite + React + TypeScript) that does the same job as the WPF app in `../AllEuropeanWechselwerk`.
It finds the shortest rail route between two operational points in the ERA Knowledge Graph (RINF), shows it on a
map and a timeline, and exports a Route Book (Word) and a D2 route book (JSON + HTML).

There is no backend. Everything runs in the browser, so the app can be hosted on GitHub Pages:

- `src/lib/` – the logic ported from the WPF app (ERA client, Dijkstra, route book builder/writer, D2 catalogue).
- `src/export/` – the Word export (`docx`) and the line diagram.
- `src/browserApi.ts` – what used to be the ASP.NET API: status/log, countries, points, details, route and exports.
- `src/api.ts` – browser wiring. The published cache is read from `./data/`, and a cache refreshed in the browser is
  kept in IndexedDB.
- `src/routeMap.ts` – the Leaflet map logic (geocoding, rail routing, point placement).
- `src/tokens.css` – colours generated from `../tokens.json` with `npm run tokens`; do not edit by hand.
- `server/devServer.ts` – dev/preview only: serves `/data` from `../AllEuropeanWechselwerk/Data` and proxies `/sparql`.
- `scripts/refresh-cache.ts` – refreshes the RINF cache from ERA (used by GitHub Actions).

## Run

Requires Node.js 22.18 or later. No .NET is needed.

    npm install
    npm run dev          # http://localhost:5173

| Command | What it does |
| --- | --- |
| `npm run dev` / `npm run preview` | Dev server or preview of the build, with `/data` and the `/sparql` proxy |
| `npm run build` | Static site in `dist/`; the RINF cache is copied to `dist/data/` |
| `npm test` | Unit tests (Node's built-in test runner) |
| `npm run tokens` | Regenerates `src/tokens.css` after a change in `../tokens.json` |
| `npm run typecheck` | TypeScript check |
| `npm run refresh-cache` | Fetches everything from ERA again and writes `../AllEuropeanWechselwerk/Data` |

## Data and refresh

The RINF cache (`../AllEuropeanWechselwerk/Data`, about 12 MB of JSON) is shared with the WPF app and is published
with the site, so routes and the map work without any SPARQL call. There are two ways to refresh it:

- **GitHub Actions** (`.github/workflows/refresh.yml`): runs weekly or manually. It commits a changed cache and
  redeploys the site.
- **Refresh from ERA** in the app: in dev it writes back to the data folder. On the static site the result is stored
  in this browser's IndexedDB, and **Use published cache** discards it.

On the static site the browser calls ERA directly. If ERA does not allow cross-origin requests (CORS), routes and the
map still work. Point details, track lookups and in-browser refresh are unavailable in that case, and the app says
so; use the Actions refresh instead.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `ERA_DATA_DIR` | `../AllEuropeanWechselwerk/Data` | Cache folder for dev/preview, the build and `refresh-cache` |
| `ERA_SPARQL_ENDPOINT` | `https://rinf.data.era.europa.eu/api/v1/sparql/rinf` | ERA endpoint for the `/sparql` proxy and `refresh-cache` |
| `HTTPS_PROXY` / `HTTP_PROXY` | – | Corporate proxy for the `/sparql` proxy and `refresh-cache` |
| `VITE_SPARQL_URL` | `/sparql` in dev, the ERA endpoint in builds | SPARQL URL the browser calls |

## Deploy

`.github/workflows/pages.yml` tests, builds and deploys `dist/` to GitHub Pages on every push to `main`
(Settings → Pages → Source: GitHub Actions). The build uses relative paths, so it works under `/<repo>/`.

Published at https://larswpettersson.github.io/ERA-Route-Book/ from https://github.com/larswpettersson/ERA-Route-Book.
