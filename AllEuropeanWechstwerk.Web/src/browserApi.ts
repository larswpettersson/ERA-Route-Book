import { EraService, pathFromSteps } from './lib/era.ts';
import { countryName, toIso2 } from './lib/countries.ts';
import { PointIndex, type SearchResult } from './lib/pointSearch.ts';
import { buildRouteBook, describeFailures, routeBookHtml, routeBookJson } from './lib/routeBook.ts';
import type { Destination, NearbyPoint, PathPoint as LibPathPoint, RouteResult, TrackEntry } from './lib/types.ts';
import { distinct, safeName, stamp } from './lib/util.ts';

export interface Country { code: string; name: string; count: number }
export interface PointItem { name: string }
export interface Place { name: string; country: string }
export interface PathPoint {
  uri: string; name: string; lat: number | null; lon: number | null; legKm: number; cumulativeKm: number;
  country: string; signature: string; track: string; km: string; line: string;
}
export interface ExtraPoint { uri: string; name: string; lat: number; lon: number }
export interface RouteDto {
  routeId: string; distanceKm: number; summary: string; from: Place; to: Place; path: PathPoint[]; extra: ExtraPoint[];
  /** False when the running tracks could not be looked up in ERA. */
  tracksFetched: boolean;
}
export interface Status {
  busy: boolean; ready: boolean; fraction: number; elapsedSeconds: number; error: string | null; logs: string[]; next: number;
}
export interface PropertyValue { property: string; value: string }
export interface Selection { country: string; name: string }
export interface Download { blob: Blob; name: string }
/** What could not be fetched during an export; empty when everything was. */
export type FetchProblem = string;

/** Cache files written by a refresh in this browser (they override the published files until cleared). */
export interface LocalCache {
  names(): Promise<string[]>;
  clear(): Promise<void>;
}

const MAX_ROUTES = 20;

interface RouteState { from: Destination; to: Destination; route: RouteResult; path: LibPathPoint[]; entries: TrackEntry[] }

/**
 * Runs what used to be the ASP.NET API (EraService.cs) in the browser, with the same calls and shapes so the UI
 * is unchanged. Everything is computed locally from the published RINF cache and, when reachable, ERA SPARQL.
 */
export class BrowserApi {
  private readonly logs: string[] = [];
  private busy = false;
  private ready = false;
  private fraction = 0;
  private error: string | null = null;
  private started = 0;
  private stopped = 0;
  private readonly routes = new Map<string, RouteState>();
  private searchIndex: PointIndex | null = null;
  private readonly era: EraService;
  private readonly localCache: LocalCache | null;

  constructor(era: EraService, localCache: LocalCache | null = null) {
    this.era = era;
    this.localCache = localCache;
    era.log = (m) => this.append(m);
    era.progress = (f) => { this.fraction = f; };
  }

  private append(m: string) {
    this.logs.push(`[${new Date().toLocaleTimeString('sv-SE')}] ${m}`);
  }

  /** Loads the cache (or everything from ERA when force is set); errors are reported through status(). */
  async load(force: boolean) {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    this.fraction = 0;
    this.started = performance.now();
    try {
      this.searchIndex = null;
      await this.era.load(force);
      this.append(`${this.era.countryCounts.length} countries available. Expand a country to pick a point.`);
      this.ready = true;
    } catch (e) {
      this.error = explain(e as Error);
      this.append('ERROR: ' + this.error);
    } finally {
      this.stopped = performance.now();
      this.busy = false;
    }
  }

  async status(after: number): Promise<Status> {
    after = Math.min(Math.max(after, 0), this.logs.length);
    const end = this.busy ? performance.now() : this.stopped;
    return {
      busy: this.busy, ready: this.ready, fraction: this.fraction, elapsedSeconds: (end - this.started) / 1000,
      error: this.error, logs: this.logs.slice(after), next: this.logs.length,
    };
  }

  async refresh() {
    void this.load(true);
  }

  localCacheFiles(): Promise<string[]> {
    return this.localCache ? this.localCache.names() : Promise.resolve([]);
  }

  /** Drops this browser's refreshed cache and reloads the published one. */
  async resetLocalCache() {
    if (!this.localCache) return;
    await this.localCache.clear();
    this.append('Cleared the cache stored in this browser; reloading the published cache.');
    await this.load(false);
  }

  async countries(): Promise<Country[]> {
    return this.era.countryCounts.map(([code, count]) => ({ code, name: countryName(code), count }));
  }

  async points(code: string): Promise<PointItem[]> {
    return this.era.readCountry(code).map((d) => ({ name: d.name }));
  }

  /** Points in every country whose name contains the text, ignoring case and accents. */
  async searchPoints(query: string, limit: number): Promise<SearchResult> {
    this.searchIndex ??= new PointIndex(this.era.countryCounts.flatMap(([country]) =>
      this.era.readCountry(country).map((d) => ({ country, name: d.name }))));
    return this.searchIndex.search(query, limit);
  }

  async details(uri: string): Promise<PropertyValue[]> {
    try {
      const rows = await this.era.getPointDetails(uri);
      return rows.map((r) => ({ property: r.property, value: r.value }));
    } catch (e) {
      throw new Error(explain(e as Error));
    }
  }

  // Same sequence as the WPF "Find shortest route" button.
  async route(fromSel: Selection, toSel: Selection): Promise<RouteDto> {
    const from = this.era.readCountry(fromSel.country).find((d) => d.name === fromSel.name);
    const to = this.era.readCountry(toSel.country).find((d) => d.name === toSel.name);
    if (!from) throw new Error('Unknown start point.');
    if (!to) throw new Error('Unknown end point.');

    const display = (d: Destination) => `${d.name} (${d.country})`;
    this.append(`Search: ${display(from)} -> ${display(to)}`);
    const route = this.era.findShortestRoute(from, to);
    if (!route) {
      this.append('No connected rail route found in the ERA Knowledge Graph.');
      throw new Error('No connected rail route found in the ERA Knowledge Graph.');
    }
    const summary = `Shortest rail distance: ${route.distanceKm.toFixed(1)} km, summed over ${route.steps.length - 1} ` +
      `sections between operational points (${display(from)} -> ${display(to)}).`;
    this.append(summary);

    let path: LibPathPoint[];
    try {
      this.append("Resolving names and coordinates of the route's operational points...");
      path = await this.era.resolvePath(route);
      path.forEach((p, i) =>
        this.append(`  ${String(i + 1).padStart(3)}. ${p.name}  +${p.legKm.toFixed(2)} km  (total ${p.cumulativeKm.toFixed(2)} km)`));
    } catch (e) {
      this.append(`Could not resolve route points from ERA (${explain(e as Error)}); using names from the cache.`);
      path = pathFromSteps(route, (uri) => this.era.cachedPointInfo(uri));
    }

    let entries: TrackEntry[] = [];
    try {
      this.append('Looking up the running track at each operational point (N/O = one direction, no suffix = both)...');
      entries = await this.era.describeTracks(path);
      for (const en of entries) this.append(en.line);
    } catch (e) {
      this.append('Could not look up tracks: ' + (e as Error).message);
    }

    let extra: NearbyPoint[] = [];
    try {
      const cs = distinct(path.map((p) => p.country).filter((c) => c !== ''));
      if (cs.length > 0) {
        this.append("Looking up operational points with coordinates along the route's countries...");
        extra = await this.era.getCoordinatePoints(cs);
        this.append(`  ${extra.length} candidate points.`);
      }
    } catch (e) {
      this.append('Could not look up additional points: ' + (e as Error).message);
    }

    const routeId = crypto.randomUUID();
    if (this.routes.size >= MAX_ROUTES) this.routes.delete(this.routes.keys().next().value!);
    this.routes.set(routeId, { from, to, route, path, entries });

    const round = (v: number, n: number) => Math.round(v * 10 ** n) / 10 ** n;
    return {
      routeId, distanceKm: route.distanceKm, summary, tracksFetched: entries.length > 0,
      from: { name: from.name, country: toIso2(from.country) },
      to: { name: to.name, country: toIso2(to.country) },
      path: path.map((p, i) => {
        const e = i < entries.length ? entries[i] : undefined;
        return {
          uri: p.uri, name: p.name, lat: p.lat, lon: p.lon, legKm: round(p.legKm, 3), cumulativeKm: round(p.cumulativeKm, 3),
          country: p.country, signature: e?.signature ?? '', track: e?.track ?? '', km: e?.km ?? '', line: e?.line ?? '',
        };
      }),
      extra: extra.map((e) => ({ uri: e.uri, name: e.name, lat: round(e.lat, 5), lon: round(e.lon, 5) })),
    };
  }

  private get(id: string): RouteState {
    const s = this.routes.get(id);
    if (!s) throw new Error('Unknown route; search again.');
    return s;
  }

  /** Word route book built in the browser; mapPng is an optional screenshot of the map. */
  async exportWord(id: string, mapPng: Uint8Array | null): Promise<Download & { problem: FetchProblem }> {
    const s = this.get(id);
    const { exportWordRouteBook } = await import('./export/wordExport.ts');
    const { blob, failed } = await exportWordRouteBook({ era: this.era, ...s, mapPng, log: (m) => this.append(m) });
    const name = `RouteBook_${safeName(s.from.name)}_${safeName(s.to.name)}_${stamp()}.docx`;
    this.append('Route book saved: ' + name);
    return { blob, name, problem: describeFailures({ points: failed, sections: false }, s.path.length) };
  }

  /** D2 route book as JSON and HTML. */
  async exportD2(id: string): Promise<{ json: Download; html: Download; problem: FetchProblem }> {
    const s = this.get(id);
    const doc = await buildRouteBook(this.era, s.from, s.to, s.route, s.path, s.entries, (m) => this.append(m));
    const name = `RouteBookD2_${stamp()}`;
    this.append(`D2 route book saved: ${name}.json and ${name}.html`);
    return {
      json: { blob: new Blob([routeBookJson(doc)], { type: 'application/json;charset=utf-8' }), name: `${name}.json` },
      html: { blob: new Blob([routeBookHtml(doc)], { type: 'text/html;charset=utf-8' }), name: `${name}.html` },
      problem: describeFailures(doc.Failed, doc.Points.length),
    };
  }
}

/** Adds a hint when the browser could not reach ERA, which on a static site usually means CORS. */
export function explain(e: Error): string {
  const msg = e.message;
  if (!/Could not reach the SPARQL endpoint|Failed to fetch|NetworkError|Load failed/i.test(msg)) return msg;
  return `${msg} ERA could not be reached from the browser (network or CORS). Routes, the map and the published ` +
    'cache still work; refresh the cache with the "Refresh ERA cache" GitHub Actions workflow instead.';
}
