import L from 'leaflet';
import type { RouteDto } from './api';
import type { Theme } from './theme';

export type LL = [number, number];

// One operational point of the route. src records how a missing ERA coordinate was found.
interface Pt {
  lat: number | null;
  lon: number | null;
  name: string;
  legKm: number;
  cumKm: number;
  uri: string;
  sig: string;
  track: string;
  src?: 'name' | 'osm' | 'geo';
  /** The RINF coordinate contradicts the rail distances: shown, but not used for drawing. */
  rejected?: boolean;
}

interface Extra { lat: number; lon: number; name: string; uri: string }
interface Piece { line: LL[]; ok: boolean; unreachable?: boolean; from: string; to: string }
interface Wp { ll: LL; name: string }
interface Place { name: string; country: string }

export interface MapHandlers {
  log(message: string): void;
  busy(busy: boolean): void;
  pointClicked(uri: string): void;
}

// State of one drawing run; a newer search cancels the previous one.
interface Run {
  cancelled: boolean;
  places: Place[];
  label: string;
  allpts: Pt[];
  extra: Extra[];
  usedExtra: Record<string, boolean>;
  osm: [number, number, string][];
  finalPass: boolean;
  guessOf: ((p: Pt) => LL) | null;
}

/** Outline of the marker for a RINF coordinate that contradicts the rail distances, in a 16 x 16 box. */
export const REJECTED_PATH = 'M8 1 L15 8 L8 15 L1 8 Z M5.5 5.5 L10.5 10.5 M10.5 5.5 L5.5 10.5';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

// Lower-case, accent-free name without a trailing central-station marker, so 'Lund c' matches 'Lund Central'.
function nameKey(s: string): string {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/ (c|central|centralstation|hbf|hb)$/, '');
}

function bbox(line: LL[]): { lo: LL; hi: LL } {
  const lo: LL = [1e9, 1e9], hi: LL = [-1e9, -1e9];
  line.forEach(c => {
    lo[0] = Math.min(lo[0], c[0]); lo[1] = Math.min(lo[1], c[1]);
    hi[0] = Math.max(hi[0], c[0]); hi[1] = Math.max(hi[1], c[1]);
  });
  return { lo, hi };
}

// Overpass request over the mirror list; some are blocked or too slow behind corporate proxies.
async function overpass(q: string, timeoutMs: number): Promise<{ lat: number; lon: number; tags: Record<string, string> }[] | null> {
  for (const mirror of MIRRORS) {
    try {
      const ctl = new AbortController();
      const tm = setTimeout(() => ctl.abort(), timeoutMs);
      const r = await fetch(mirror, {
        method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ctl.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      clearTimeout(tm);
      if (r.ok) return (await r.json()).elements;
    } catch { /* try the next mirror */ }
  }
  return null;
}

// Place search: Nominatim first, Photon (also OpenStreetMap data) when Nominatim is blocked or fails.
// Returns a list of [lat,lon], or null when no service could be reached. box = [minLon,minLat,maxLon,maxLat] or null.
async function geoSearch(q: string, box: number[] | null, cc: string | null): Promise<LL[] | null> {
  try {
    const u = 'https://nominatim.openstreetmap.org/search?format=json&limit=10&q=' + encodeURIComponent(q)
      + (box ? '&bounded=1&viewbox=' + box[0] + ',' + box[3] + ',' + box[2] + ',' + box[1] : '')
      + (cc ? '&countrycodes=' + cc.toLowerCase() : '');
    const r = await fetch(u);
    if (r.ok) return (await r.json()).map((x: { lat: string; lon: string }) => [parseFloat(x.lat), parseFloat(x.lon)] as LL);
  } catch { /* fall back to Photon */ }
  try {
    const u2 = 'https://photon.komoot.io/api/?limit=10&q=' + encodeURIComponent(q) + (box ? '&bbox=' + box.join(',') : '');
    const r2 = await fetch(u2);
    if (r2.ok) {
      return (await r2.json()).features
        .filter((f: PhotonFeature) => !cc || !f.properties.countrycode || f.properties.countrycode.toLowerCase() === cc.toLowerCase())
        .map((f: PhotonFeature) => [f.geometry.coordinates[1], f.geometry.coordinates[0]] as LL);
    }
  } catch { /* no service reachable */ }
  return null;
}

interface PhotonFeature {
  properties: { countrycode?: string; name?: string };
  geometry: { coordinates: [number, number] };
}

export class RouteMap {
  private map: L.Map;
  private ptLayer: L.LayerGroup;
  private nearLayer: L.LayerGroup;
  private routeLayer: L.LayerGroup;
  private readonly tiles: Record<'Base' | 'Reference', L.TileLayer>;
  private theme: Theme | null = null;
  private controls: L.Control[] = [];
  private run: Run | null = null;
  private lastBad = -1;
  /** The latest rail router request got no usable answer (network error, rate limit or server error). */
  private unreachable = false;
  private readonly still: boolean;

  constructor(el: HTMLElement, private h: MapHandlers) {
    const still = this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Roughly the area of the ERA member states (Europe); panning and zooming out are limited to it.
    const bounds = L.latLngBounds([34, -25], [72, 45]);
    this.map = L.map(el, { maxBounds: bounds, maxBoundsViscosity: 1.0, minZoom: 4,
      zoomAnimation: !still, fadeAnimation: !still, markerZoomAnimation: !still, inertia: !still }).setView([50, 10], 4);
    const tiles = { maxZoom: 18, maxNativeZoom: 16, minZoom: 4, bounds };
    this.tiles = {
      Base: L.tileLayer('', { ...tiles, attribution: 'Tiles &copy; Esri | Routing &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, OpenRailRouting | Data: ERA RINF' }),
      Reference: L.tileLayer('', tiles),
    };
    this.routeLayer = L.layerGroup().addTo(this.map);
    this.ptLayer = L.layerGroup().addTo(this.map);
    this.nearLayer = L.layerGroup().addTo(this.map);
  }

  destroy() {
    if (this.run) this.run.cancelled = true;
    this.map.remove();
  }

  /** Switches the background map. Resolves when the new tiles are shown, or after 8 s so that a slow tile server blocks nothing. */
  async setTheme(theme: Theme): Promise<void> {
    if (theme === this.theme) return;
    this.theme = theme;
    const shade = theme === 'dark' ? 'Dark' : 'Light';
    const loaded = Object.entries(this.tiles).map(([part, layer]) => new Promise<void>(done => {
      layer.once('load', () => done());
      layer.setUrl(`https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${shade}_Gray_${part}/MapServer/tile/{z}/{y}/{x}`);
      layer.addTo(this.map);
    }));
    await Promise.race([Promise.all(loaded), sleep(8000)]);
    await sleep(300); // Leaflet fades new tiles in for 200 ms.
  }

  invalidate() { this.map.invalidateSize(); }

  private clear() {
    if (this.run) this.run.cancelled = true;
    this.routeLayer.clearLayers();
    this.ptLayer.clearLayers();
    this.nearLayer.clearLayers();
    this.controls.forEach(c => c.remove());
    this.controls = [];
  }

  private note(text: string) {
    this.h.log(text);
    const c = new L.Control({ position: 'topright' });
    c.onAdd = () => {
      const d = L.DomUtil.create('div', 'map-note');
      d.setAttribute('role', 'status');
      d.textContent = text;
      return d;
    };
    c.addTo(this.map);
    this.controls.push(c);
  }

  // Operational points with ERA coordinates that the drawn track passes (within 300 m) but that are not part of the ERA section chain.
  private plotNearby(run: Run, line: LL[]) {
    this.nearLayer.clearLayers();
    if (!run.extra.length || line.length < 2) return;
    const Z = 15, proj = line.map(c => this.map.project(L.latLng(c[0], c[1]), Z));
    const { lo, hi } = bbox(line);
    const known: Record<string, boolean> = {};
    run.allpts.forEach(p => { known[p.uri] = true; });
    const pad = 0.01;
    run.extra.forEach(e => {
      if (known[e.uri] || run.usedExtra[e.uri] || e.lat < lo[0] - pad || e.lat > hi[0] + pad || e.lon < lo[1] - pad || e.lon > hi[1] + pad) return;
      const pp = this.map.project(L.latLng(e.lat, e.lon), Z);
      const mpp = 156543.03 * Math.cos(e.lat * Math.PI / 180) / Math.pow(2, Z), lim = 300 / mpp;
      let best = 1e18;
      for (let i = 1; i < proj.length && best > lim; i++) {
        const d = L.LineUtil.pointToSegmentDistance(pp, proj[i - 1], proj[i]);
        if (d < best) best = d;
      }
      if (best > lim) return;
      L.circleMarker([e.lat, e.lon], { radius: 4, className: 'm-nearby' }).addTo(this.nearLayer)
        .bindTooltip(e.name + '<br>on the drawn track, not in the ERA section chain');
    });
  }

  // Railway stations, halts and yards within 400 m of the drawn track (one Overpass request per 100 track points).
  private async osmStations(line: LL[]): Promise<[number, number, string][]> {
    const thin: LL[] = [];
    let last: LL | null = null;
    line.forEach(c => { if (!last || this.map.distance(last, c) > 1500) { thin.push(c); last = c; } });
    const out: [number, number, string][] = [];
    for (let s = 0; s < thin.length; s += 99) {
      const part = thin.slice(s, s + 100);
      if (part.length < 2) break;
      const q = '[out:json][timeout:60];node(around:400,' + part.map(c => c[0].toFixed(5) + ',' + c[1].toFixed(5)).join(',') + ')'
        + '[railway~"^(station|halt|yard|stop|service_station|junction)$"][name];out body;';
      const els = await overpass(q, 20000);
      els?.forEach(e => out.push([e.lat, e.lon, e.tags.name]));
    }
    return out;
  }

  // Points still without coordinates are looked up by name, restricted to the area of the drawn track and accepted only
  // when the hit lies within 2.5 km of the track. Runs in the background (1 request per second) and redraws as
  // results arrive; hits and misses are cached in localStorage.
  private async geocodeMissing(run: Run, line: LL[]) {
    const { lo, hi } = bbox(line);
    const Z = 15, proj = line.map(c => this.map.project(L.latLng(c[0], c[1]), Z));
    const trackDist = (ll: LL) => {
      const pp = this.map.project(L.latLng(ll[0], ll[1]), Z), mpp = 156543.03 * Math.cos(ll[0] * Math.PI / 180) / Math.pow(2, Z);
      let d = 1e18;
      for (let i = 1; i < proj.length; i++) {
        const x = L.LineUtil.pointToSegmentDistance(pp, proj[i - 1], proj[i]);
        if (x < d) d = x;
      }
      return d * mpp;
    };
    let hits = 0;
    for (const p of run.allpts) {
      if (run.cancelled) return;
      if (p.lat != null) continue;
      const g = run.guessOf ? run.guessOf(p) : [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2] as LL;
      const key = 'wechselwerkgeo3|' + nameKey(p.name) + '|' + g[0].toFixed(1) + ',' + g[1].toFixed(1);
      let res: LL | null = null, cached = false;
      try {
        const cv = localStorage.getItem(key);
        if (cv !== null) { cached = true; res = JSON.parse(cv); }
      } catch { /* storage unavailable */ }
      if (!cached) {
        const base = nameKey(p.name), variants = [p.name, base + ' station', base];
        let reached = false;
        const box = [g[1] - 1, g[0] - 0.6, g[1] + 1, g[0] + 0.6];
        for (let vi = 0; vi < variants.length && !res; vi++) {
          const rr = await geoSearch(variants[vi], box, null);
          let bd = 1e18;
          if (rr) {
            reached = true;
            rr.forEach(ll => {
              const d = trackDist(ll);
              if (d <= 2500 && d < bd) { bd = d; res = ll; }
            });
          }
          await sleep(1100);
          if (run.cancelled) return;
        }
        // Do not cache a miss when no search service could be reached.
        if (res || reached) { try { localStorage.setItem(key, JSON.stringify(res)); } catch { /* ignore */ } }
      }
      if (res) {
        p.lat = (res as LL)[0]; p.lon = (res as LL)[1]; p.src = 'geo'; hits++;
        if (hits % 4 === 0) this.placePoints(run, line);
      }
    }
    if (hits) { this.placePoints(run, line); this.plotNearby(run, line); }
  }

  private async geocode(p: Place): Promise<LL | null> {
    // Prefer an OpenStreetMap railway station/halt with exactly this name in the country: the router needs a point on the rail net.
    const n = p.name.replace(/[^\p{L}\p{N} .-]/gu, '.');
    const els = await overpass('[out:json][timeout:25];area["ISO3166-1"="' + p.country + '"]->.a;node(area.a)[railway~"^(station|halt|stop|yard)$"][name~"^' + n + '$",i];out body;', 10000);
    if (els && els.length) {
      const st = els.filter(e => e.tags.railway === 'station');
      const e0 = (st.length ? st : els)[0];
      return [e0.lat, e0.lon];
    }
    // Photon restricted to railway stations / halts.
    for (let ti = 0; ti < 2; ti++) {
      try {
        const pr = await fetch('https://photon.komoot.io/api/?limit=10&q=' + encodeURIComponent(p.name) + '&osm_tag=' + (ti === 0 ? 'railway:station' : 'railway:halt'));
        if (!pr.ok) continue;
        const fs: PhotonFeature[] = (await pr.json()).features
          .filter((f: PhotonFeature) => f.properties.countrycode && f.properties.countrycode.toLowerCase() === p.country.toLowerCase());
        const exact = fs.filter(f => nameKey(f.properties.name || '') === nameKey(p.name));
        const f0 = (exact.length ? exact : fs)[0];
        if (f0) return [f0.geometry.coordinates[1], f0.geometry.coordinates[0]];
      } catch { /* next */ }
    }
    let r = await geoSearch(p.name + ' station', null, p.country);
    if (!r || !r.length) r = await geoSearch(p.name, null, p.country);
    return r && r.length ? r[0] : null;
  }

  // Nearest railway station, halt or stop within 8 km, or null.
  private async snapToRail(ll: LL): Promise<LL | null> {
    const els = await overpass('[out:json][timeout:25];node(around:8000,' + ll[0].toFixed(5) + ',' + ll[1].toFixed(5) + ')[railway~"^(station|halt|stop)$"];out body;', 10000);
    if (!els || !els.length) return null;
    let best: LL | null = null, bd = 1e18;
    els.forEach(e => {
      const d = this.map.distance(ll, [e.lat, e.lon]);
      if (d < bd) { bd = d; best = [e.lat, e.lon]; }
    });
    return best;
  }

  // Follows the real tracks using the OpenRailRouting service (OpenStreetMap railway data).
  private async railRoute(wps: LL[], quiet = false): Promise<{ line: LL[]; km: number } | null> {
    const u = 'https://routing.openrailrouting.org/route?profile=all_tracks&points_encoded=false'
      + wps.map(w => '&point=' + w[0].toFixed(5) + ',' + w[1].toFixed(5)).join('');
    this.lastBad = -1;
    this.unreachable = true;
    // Network errors, rate limiting (429) and server errors (5xx) are retried; a real 'no route' answer (4xx) is not.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const resp = await fetch(u);
        if (resp.status === 429 || resp.status >= 500) {
          if (!quiet) this.h.log('rail router HTTP ' + resp.status + ', retrying');
          await sleep(1500 * (attempt + 1));
          continue;
        }
        const r = await resp.json();
        this.unreachable = false;
        if (r.paths && r.paths.length) {
          return { line: r.paths[0].points.coordinates.map((c: number[]) => [c[1], c[0]] as LL), km: r.paths[0].distance / 1000 };
        }
        const mm = /Cannot find point (\d+)/.exec(r.message || '');
        if (mm) this.lastBad = +mm[1];
        if (!quiet) this.h.log('rail router HTTP ' + resp.status + ' for ' + wps.length + ' waypoints: ' + (r.message || JSON.stringify(r).slice(0, 200)));
        return null;
      } catch (e) {
        if (!quiet) this.h.log('rail router request failed: ' + e + ' (' + wps.length + ' waypoints)');
        await sleep(1500 * (attempt + 1));
      }
    }
    return null;
  }

  // When the router cannot locate an end point on the rail net, tries points in growing rings around it (400 m - 5 km).
  private async probeRoute(a: LL, b: LL) {
    let cur: LL[] = [a, b];
    const radii = [400, 1000, 2500, 5000];
    for (let round = 0; round < 2; round++) {
      const r = await this.railRoute(cur, true);
      if (r) return r;
      const i = this.lastBad;
      if (i < 0 || i > 1) return null;
      let fixed = false;
      for (let ri = 0; ri < radii.length && !fixed; ri++) {
        for (let k = 0; k < 8 && !fixed; k++) {
          const ang = k * Math.PI / 4, d = radii[ri] / 111320;
          const trial = cur.slice() as LL[];
          trial[i] = [cur[i][0] + d * Math.sin(ang), cur[i][1] + d * Math.cos(ang) / Math.cos(cur[i][0] * Math.PI / 180)];
          const r2 = await this.railRoute(trial, true);
          if (r2) return r2;
          if (this.lastBad >= 0 && this.lastBad !== i) { cur = trial; fixed = true; }
        }
      }
      if (!fixed) return null;
    }
    return null;
  }

  // Points whose RINF coordinates contradict the rail distances (straight-line distance can never exceed the rail
  // distance) are treated as erroneous: a point is kept when it is consistent with most of the other points.
  private splitConsistent(pts: Pt[]) {
    const ok: Pt[] = [], bad: Pt[] = [];
    pts.forEach((p, i) => {
      let agree = 0, total = 0;
      pts.forEach((q, j) => {
        if (i === j) return;
        total++;
        if (this.map.distance([p.lat!, p.lon!], [q.lat!, q.lon!]) <= Math.abs(p.cumKm - q.cumKm) * 1000 * 1.1 + 300) agree++;
      });
      if (total === 0 || agree * 2 >= total) ok.push(p); else bad.push(p);
    });
    return { ok, bad };
  }

  // Routes a list of waypoints. If the router rejects them, the list is split in half and each half is retried, so a
  // bad point only breaks its own hop, for which no track is drawn (never a straight line) and a notice is shown.
  private async routeSeg(w: Wp[]): Promise<Piece[]> {
    const first = w[0], last = w[w.length - 1];
    const r = await this.railRoute(w.map(x => x.ll));
    if (r) return [{ line: r.line, ok: true, from: first.name, to: last.name }];
    if (w.length <= 2) {
      // A point that is not on the rail net is moved to the nearest station and routed once more.
      const a = await this.snapToRail(first.ll), b = await this.snapToRail(last.ll);
      if (a && b) {
        const r2 = await this.railRoute([a, b]);
        if (r2) return [{ line: r2.line, ok: true, from: first.name, to: last.name }];
      }
      const r3 = await this.probeRoute(first.ll, last.ll);
      if (r3) return [{ line: r3.line, ok: true, from: first.name, to: last.name }];
      return [{ line: [], ok: false, unreachable: this.unreachable, from: first.name, to: last.name }];
    }
    const m = w.length >> 1;
    return (await this.routeSeg(w.slice(0, m + 1))).concat(await this.routeSeg(w.slice(m)));
  }

  // Draws a calculated route: end points, rail track, operational points (refined in the background).
  async draw(route: RouteDto | null) {
    this.clear();
    if (!route) return;
    const run: Run = {
      cancelled: false,
      places: [route.from, route.to],
      label: route.distanceKm.toFixed(1) + ' km by rail',
      allpts: route.path.map(p => ({
        lat: p.lat, lon: p.lon, name: p.name, legKm: p.legKm, cumKm: p.cumulativeKm, uri: p.uri, sig: p.signature, track: p.track,
      })),
      extra: route.extra,
      usedExtra: {}, osm: [], finalPass: true, guessOf: null,
    };
    this.run = run;
    this.h.busy(true);
    try { await this.drawRun(run); }
    catch (e) { this.h.log('map drawing failed: ' + e); }
    finally { if (this.run === run) this.h.busy(false); }
  }

  private async drawRun(run: Run) {
    const { places, label } = run;
    let all: LL[] = [];
    const ends: LL[] = [];
    for (let i = 0; i < places.length; i++) {
      let c = await this.geocode(places[i]);
      if (run.cancelled) return;
      // A same-named point with ERA coordinates is more reliable than a free-text name search.
      const k = nameKey(places[i].name), cand = run.extra.filter(e => nameKey(e.name) === k);
      if (cand.length) {
        let best = cand[0];
        if (c) cand.forEach(e => { if (this.map.distance(c!, [e.lat, e.lon]) < this.map.distance(c!, [best.lat, best.lon])) best = e; });
        if (!c || this.map.distance(c, [best.lat, best.lon]) > 3000) c = [best.lat, best.lon];
      }
      if (!c) {
        const ep = i === 0 ? run.allpts[0] : run.allpts[run.allpts.length - 1];
        if (ep && ep.lat != null) c = [ep.lat, ep.lon!];
      }
      if (!c) this.note('No map position found for ' + places[i].name + ', so no rail route can be drawn.');
      this.h.log('end point ' + places[i].name + ' (' + places[i].country + ') -> ' + (c ? c[0].toFixed(5) + ',' + c[1].toFixed(5) : 'not found'));
      if (c) { ends.push(c); L.marker(c, {
        zIndexOffset: 1000,
        title: (i === 0 ? 'Start: ' : 'Destination: ') + places[i].name,
        icon: L.divIcon({ className: 'end-pin ' + (i === 0 ? 'start' : 'dest'), html: i === 0 ? 'A' : 'B', iconSize: [22, 22], iconAnchor: [11, 11] }),
      }).addTo(this.routeLayer).bindPopup(places[i].name + '<br>' + label); }
    }
    if (ends.length === 2) {
      const withCoords = run.allpts.filter(p => p.lat != null);
      const sp = this.splitConsistent(withCoords);
      sp.bad.forEach(p => { p.rejected = true; });
      const wps: Wp[] = [{ ll: ends[0], name: places[0].name }]
        .concat(sp.ok.map(p => ({ ll: [p.lat!, p.lon!] as LL, name: p.name })), [{ ll: ends[1], name: places[1].name }]);
      let line: LL[] = [];
      const missing: string[] = [], unreached: string[] = [];
      // Windows of 12 waypoints (overlapping by one) keep each request small.
      for (let s = 0; s < wps.length - 1; s += 11) {
        const pieces = await this.routeSeg(wps.slice(s, Math.min(s + 12, wps.length)));
        if (run.cancelled) return;
        pieces.forEach(pc => {
          line = line.concat(pc.line);
          if (pc.ok) L.polyline(pc.line, { className: 'm-route' }).addTo(this.routeLayer).bindTooltip(label + ' (ERA); ' + pc.from + ' - ' + pc.to, { sticky: true });
          else { (pc.unreachable ? unreached : missing).push(pc.from + ' - ' + pc.to); }
        });
      }
      if (unreached.length) this.note('The rail routing service could not be reached, so no track is drawn for: ' + unreached.join('; ') + '. The distance and the list of points are not affected.');
      if (missing.length) this.note('The rail net could not be connected for: ' + missing.join('; ') + '. No track is drawn for these parts.');
      all = all.concat(line);
      this.placePoints(run, line.length ? line : null);
      try { this.plotNearby(run, line); } catch { /* optional layer */ }
      this.h.busy(false);
      // Refine positions with OpenStreetMap stations once they arrive; the points are already visible by now.
      try {
        if (line.length > 1) {
          run.osm = await this.osmStations(line);
          if (run.cancelled) return;
          if (run.osm.length) { this.placePoints(run, line); this.plotNearby(run, line); }
          await this.geocodeMissing(run, line);
          if (run.cancelled) return;
        }
      } catch { /* refinement is best effort */ }
      run.finalPass = true;
      this.placePoints(run, line.length ? line : null);
    } else this.placePoints(run, null);
    all = all.concat(ends);
    if (all.length > 1) this.map.fitBounds(all, { padding: [40, 40], animate: !this.still });
    else if (all.length === 1) this.map.setView(all[0], 9);
  }

  // Draws every operational point of the route. Points without coordinates in ERA are placed on the track line
  // by their ERA distance from the start, anchored to the points whose coordinates are known (approximate position).
  private placePoints(run: Run, line: LL[] | null) {
    this.ptLayer.clearLayers();
    const allpts = run.allpts;
    if (!allpts.length) return;
    const cum = [0];
    let total2 = 0;
    if (line) for (let i = 1; i < line.length; i++) { total2 += this.map.distance(line[i - 1], line[i]); cum.push(total2); }
    const nearestDist = (ll: LL) => {
      let b = 0, bd = 1e18;
      for (let i = 0; i < line!.length; i++) { const d = this.map.distance(ll, line![i]); if (d < bd) { bd = d; b = i; } }
      return cum[b];
    };
    const at = (d: number): LL => {
      let lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
      const f = cum[hi] > cum[lo] ? (d - cum[lo]) / (cum[hi] - cum[lo]) : 0;
      return [line![lo][0] + (line![hi][0] - line![lo][0]) * f, line![lo][1] + (line![hi][1] - line![lo][1]) * f];
    };
    let anchors: [number, number][] = [];
    const buildAnchors = () => {
      anchors = [];
      if (!line) return;
      const total = allpts[allpts.length - 1].cumKm;
      anchors.push([0, 0]);
      allpts.forEach(p => {
        if (p.lat != null && !p.rejected) {
          const d = nearestDist([p.lat, p.lon!]);
          if (d >= anchors[anchors.length - 1][1]) anchors.push([p.cumKm, d]);
        }
      });
      anchors.push([total, total2]);
    };
    const approxPos = (p: Pt): LL => {
      let a = anchors[0], b = anchors[anchors.length - 1];
      for (let i = 0; i < anchors.length - 1; i++) {
        if (p.cumKm >= anchors[i][0] && p.cumKm <= anchors[i + 1][0]) { a = anchors[i]; b = anchors[i + 1]; break; }
      }
      const f = b[0] > a[0] ? (p.cumKm - a[0]) / (b[0] - a[0]) : 0;
      return at(a[1] + (b[1] - a[1]) * f);
    };
    buildAnchors();
    run.guessOf = approxPos;

    // Points without ERA coordinates: use a same-named operational point that has coordinates, lies on the drawn track
    // (within 500 m) and is near the interpolated position. This is far more accurate than interpolation alone.
    if (line && run.extra.length) {
      const byName: Record<string, Extra[]> = {};
      run.extra.forEach(e => { const k = e.name.toLowerCase(); (byName[k] = byName[k] || []).push(e); });
      const Z = 15, proj = line.map(c => this.map.project(L.latLng(c[0], c[1]), Z));
      let matched = false;
      allpts.forEach(p => {
        if (p.lat != null) return;
        const cands = byName[String(p.name).toLowerCase()];
        if (!cands) return;
        const guess = approxPos(p);
        let best: Extra | null = null, bd = 1e18;
        cands.forEach(e => {
          if (this.map.distance(guess, [e.lat, e.lon]) > 80000) return;
          const pp = this.map.project(L.latLng(e.lat, e.lon), Z), lim = 500 / (156543.03 * Math.cos(e.lat * Math.PI / 180) / Math.pow(2, Z));
          let d = 1e18;
          for (let i = 1; i < proj.length && d > lim; i++) {
            const x = L.LineUtil.pointToSegmentDistance(pp, proj[i - 1], proj[i]);
            if (x < d) d = x;
          }
          if (d <= lim && d < bd) { bd = d; best = e; }
        });
        if (best) {
          const b = best as Extra;
          p.lat = b.lat; p.lon = b.lon; p.src = 'name'; run.usedExtra[b.uri] = true; matched = true;
        }
      });
      if (matched) buildAnchors();
    }

    // Still without coordinates: match by name against OpenStreetMap railway stations, halts and yards along the track.
    if (line && run.osm.length) {
      const osmBy: Record<string, [number, number, string][]> = {};
      run.osm.forEach(o => { const k = nameKey(o[2]); (osmBy[k] = osmBy[k] || []).push(o); });
      let matched2 = false;
      allpts.forEach(p => {
        if (p.lat != null) return;
        const cands = osmBy[nameKey(p.name)];
        if (!cands) return;
        const guess = approxPos(p);
        let best: [number, number, string] | null = null, bd = 1e18;
        cands.forEach(o => { const d = this.map.distance(guess, [o[0], o[1]]); if (d < bd) { bd = d; best = o; } });
        if (best) { p.lat = best[0]; p.lon = best[1]; p.src = 'osm'; matched2 = true; }
      });
      if (matched2) buildAnchors();
    }

    allpts.forEach(p => {
      let pos: LL | null = p.lat != null ? [p.lat, p.lon!] : null, approx = false;
      if (!pos && line) { if (!run.finalPass) return; pos = approxPos(p); approx = true; }
      if (!pos) return;
      const m = p.rejected
        ? L.marker(pos, { keyboard: false, icon: L.divIcon({ className: '', iconSize: [16, 16], iconAnchor: [8, 8],
          html: `<svg width="16" height="16" viewBox="0 0 16 16"><path class="m-rejected" d="${REJECTED_PATH}"/></svg>` }) }).addTo(this.ptLayer)
        : L.circleMarker(pos, { radius: 5, className: approx ? 'm-approx' : 'm-point' }).addTo(this.ptLayer);
      const tip = (p.sig ? p.sig + '  ' : '') + p.name + (p.track ? '<br>' + p.track : '') + '<br>' + p.cumKm + ' km'
        + (approx ? ' (position approximate)' : '')
        + (p.rejected ? '<br>RINF coordinates inconsistent with the rail distance, not used for the route' : '')
        + (p.src === 'name' ? ' (position of the same-named point in ERA)' : '')
        + (p.src === 'osm' ? ' (position from OpenStreetMap station of the same name)' : '')
        + (p.src === 'geo' ? ' (position found by name search along the track)' : '');
      m.bindTooltip(tip);
      m.on('click', () => this.h.pointClicked(p.uri));
    });
  }
}
