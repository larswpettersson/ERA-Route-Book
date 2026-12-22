# ERA Route Book

Shortest rail routes across Europe from ERA's open RINF data: map, timeline, and Word and TSI OPE D2 route book
exports. Runs entirely in the browser.

- **App:** https://larswpettersson.github.io/ERA-Route-Book/
- **Source:** https://github.com/larswpettersson/ERA-Route-Book

## Contents

| Folder | What it is |
| --- | --- |
| `AllEuropeanWechselwerk.Web/` | The static web app (Vite + React + TypeScript), published to GitHub Pages. See its [README](AllEuropeanWechselwerk.Web/README.md). |
| `AllEuropeanWechselwerk/` | The original Windows desktop app (WPF, .NET). `Data/` holds the RINF cache shared by both apps. |
| `docs/` | [Design principles](docs/designprinciper.en.md), [requirements](docs/kravunderlag-wechselwerk.en.md) and [token workflow](docs/tokens.en.md). Every document is in English (`*.en.md`) and Swedish (`*.md`). |
| `tokens.json`, `scripts/` | Design tokens, and scripts that validate them, generate CSS and sync them with Penpot. |
| `.claude/skills/` | Agent skills that check token colours for WCAG contrast and colour blindness, and keep `docs/` in Swedish and English. |
| `RouteBook_Template_D2.md` | Route book template aligned to TSI OPE Appendix D2 and RINF. |
| `.github/workflows/` | `pages.yml` builds and deploys the site; `refresh.yml` refreshes the RINF cache from ERA weekly. |

## Quick start

    cd AllEuropeanWechselwerk.Web
    npm install
    npm run dev          # http://localhost:5173

## Data sources

- Railway infrastructure: [ERA RINF Knowledge Graph](https://data-interop.era.europa.eu/) (public SPARQL endpoint).
- Map: Esri World Light Gray tiles; geocoding and rail routing from OpenStreetMap (Nominatim, Photon, Overpass,
  OpenRailRouting).
