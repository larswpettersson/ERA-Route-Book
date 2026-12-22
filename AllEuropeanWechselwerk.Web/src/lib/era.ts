import type { Destination, Log, NearbyPoint, PathPoint, PointProperty, Progress, RouteResult, TrackEntry } from './types.ts';
import { displayOf } from './types.ts';
import { SparqlClient, type Row } from './sparql.ts';
import { addBorderLinks, buildGraph, findShortestRoute, type Graph, type Section } from './graph.ts';
import { ERA_NAMESPACE } from './d2Catalog.ts';
import {
  chunk, clean, compareText, compareTextIgnoreCase, displayValue, distinct, lastSegment, localName, pairKey, parseWktPoint,
} from './util.ts';

const OP_URI_PREFIX = 'http://data.europa.eu/949/operationalPoint/';
const COUNTRY_URI_PREFIX = 'http://publications.europa.eu/resource/authority/country/';
const RDFS_LABEL = '<http://www.w3.org/2000/01/rdf-schema#label>';

export const shorten = (uri: string) => (uri.startsWith(OP_URI_PREFIX) ? uri.slice(OP_URI_PREFIX.length) : uri);
export const expand = (id: string) => (id.includes('://') ? id : OP_URI_PREFIX + id);

/** Cache file formats, shared with the WPF app (AllEuropeanWechselwerk/Data). */
export interface DestinationDto { n: string; u: string[] }
export interface BorderDto { op: string; ref: string }
export type DestinationsFile = Record<string, DestinationDto[]>;

export const FILES = {
  destinations: 'operationalpoints-all.json',
  sections: 'sections.json',
  borders: 'borderpoints.json',
  coords: (alpha3: string) => `op-coords-${alpha3}.json`,
};

/** Where the RINF cache files are read from and written to. */
export interface CacheStore {
  /** Human-readable location, used in log messages. */
  readonly label: string;
  /** Raw file text, or null when the file is missing. */
  read(name: string): Promise<string | null>;
  /** Throws when the file could not be stored. */
  write(name: string, text: string): Promise<void>;
}

/** Cache files over HTTP: GET from the data folder, PUT through the dev/preview server (fails on static hosting). */
export function httpStore(dataBase: string, fetchFn: typeof fetch = (input, init) => fetch(input, init)): CacheStore {
  const base = dataBase.endsWith('/') ? dataBase : dataBase + '/';
  return {
    label: base,
    async read(name) {
      try {
        const resp = await fetchFn(base + name);
        return resp.ok ? await resp.text() : null;
      } catch {
        return null;
      }
    },
    async write(name, text) {
      const resp = await fetchFn(base + name, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: text });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    },
  };
}

export interface EraServiceOptions {
  /** Base URL of the cache files, e.g. "./data/". Ignored when store is given. */
  dataBase?: string;
  /** Overrides the default HTTP cache store built from dataBase. */
  store?: CacheStore;
  sparql: SparqlClient;
  fetchFn?: typeof fetch;
  log?: Log;
  progress?: Progress;
}

export interface SectionProperty { from: string; to: string; property: PointProperty }

/**
 * Queries the ERA Knowledge Graph (RINF) over SPARQL, uses the JSON cache files when present, and computes the
 * shortest rail path with Dijkstra over SectionOfLine edges.
 */
export class EraService {
  readonly sparql: SparqlClient;
  private readonly store: CacheStore;
  private logFn: Log;
  private progressFn: Progress;
  private destinations: DestinationsFile = {};
  private graph: Graph | null = null;
  private readonly coordCache = new Map<string, NearbyPoint[]>();
  private readonly detailCache = new Map<string, Promise<PointProperty[]>>();
  countryCounts: [code: string, count: number][] = [];

  constructor(opts: EraServiceOptions) {
    if (!opts.store && opts.dataBase === undefined) throw new Error('EraService needs a dataBase or a store.');
    this.store = opts.store ?? httpStore(opts.dataBase!, opts.fetchFn);
    this.sparql = opts.sparql;
    this.logFn = opts.log ?? (() => {});
    this.progressFn = opts.progress ?? (() => {});
    this.sparql.log = (m) => this.logFn(m);
    this.sparql.progress = (f) => this.progressFn(f);
  }

  set log(fn: Log) { this.logFn = fn; }
  set progress(fn: Progress) { this.progressFn = fn; }
  get graphNodeCount() { return this.graph?.size ?? 0; }

  // ---------- Cache files ----------

  /** Reads a cache file; null when it is missing or not JSON (e.g. an SPA fallback page). */
  async readJson<T>(name: string): Promise<T | null> {
    try {
      const text = await this.store.read(name);
      return text === null ? null : (JSON.parse(text) as T);
    } catch {
      return null;
    }
  }

  /** Stores a cache file in the cache store; when that fails the data is kept in memory only. */
  async saveJson(name: string, value: unknown): Promise<boolean> {
    try {
      await this.store.write(name, JSON.stringify(value));
      this.logFn(`Saved ${name} to ${this.store.label}.`);
      return true;
    } catch (e) {
      this.logFn(`Could not save ${name}: ${(e as Error).message}; kept in memory only.`);
    }
    return false;
  }

  // ---------- Loading (JSON cache first, otherwise ERA Knowledge Graph) ----------

  async load(forceRefresh: boolean, signal?: AbortSignal): Promise<void> {
    if (!forceRefresh) {
      const t0 = performance.now();
      this.logFn(`Loading cached JSON from ${this.store.label}...`);
      let [dests, sections] = await Promise.all([
        this.readJson<DestinationsFile>(FILES.destinations),
        this.readJson<Section[]>(FILES.sections),
      ]);
      if (sections && !dests) dests = await this.refetchAllOperationalPoints(signal);
      if (dests && sections) {
        this.setModel(dests, sections.map((s) => ({ a: expand(s.a), b: expand(s.b), km: s.km })));
        const borders = await this.readJson<BorderDto[]>(FILES.borders);
        if (borders) this.linkBorders(borders.map((b) => [expand(b.op), b.ref]));
        else {
          this.logFn('No border point cache found; fetching border points from ERA...');
          await this.fetchBorderPoints(signal);
        }
        this.progressFn(1);
        this.logFn(
          `Loaded ${this.countryCounts.length} countries (${this.countryCounts.reduce((a, [, n]) => a + n, 0)} destinations) and ` +
            `${this.graphNodeCount} graph nodes from cache in ${((performance.now() - t0) / 1000).toFixed(1)}s.`,
        );
        return;
      }
      this.logFn('No complete cache found; fetching everything from ERA.');
    }
    await this.fetchFromEra(signal);
  }

  private setModel(dests: DestinationsFile, sections: Section[]) {
    this.destinations = dests;
    this.pointIndex = null;
    this.countryCounts = Object.keys(dests)
      .sort()
      .map((c) => [c, dests[c].length]);
    this.graph = buildGraph(sections);
  }

  private linkBorders(borders: [string, string][]) {
    const { links, shared } = addBorderLinks(this.graph!, borders);
    this.logFn(`Linked ${links} border-point pairs across ${shared} shared border points.`);
  }

  private async fetchBorderPoints(signal?: AbortSignal) {
    const pattern = '?op era:referenceBorderPoint ?r .';
    const count = await this.sparql.count(pattern, signal);
    const rows = await this.sparql.paged('Border points', 'DISTINCT ?op ?r', pattern, '?op ?r', count, 0, 1, signal);
    const seen = new Set<string>();
    const borders: [string, string][] = [];
    for (const r of rows) {
      const pair: [string, string] = [r.op, lastSegment(r.r)];
      const key = pair.join('\u0000');
      if (!seen.has(key)) {
        seen.add(key);
        borders.push(pair);
      }
    }
    await this.saveJson(FILES.borders, borders.map(([op, ref]) => ({ op: shorten(op), ref })));
    this.linkBorders(borders);
  }

  private async fetchFromEra(signal?: AbortSignal) {
    this.logFn(`Endpoint: ${this.sparql.endpoint}`);
    const opPattern = '?op a era:OperationalPoint ; era:opName ?name ; era:inCountry ?country .';
    const secPattern = '?s a era:SectionOfLine ; era:opStart ?a ; era:opEnd ?b ; era:lengthOfSectionOfLine ?len .';
    const opCount = await this.sparql.count(opPattern, signal);
    const secCount = await this.sparql.count(secPattern, signal);
    this.logFn(`Expecting ${opCount} destination rows and ${secCount} sections of line.`);

    const split = opCount / Math.max(1, opCount + secCount);
    const opRows = await this.sparql.paged('Destinations', '?op ?name ?country', opPattern, '?op ?name ?country', opCount, 0, split, signal);
    const secRows = await this.sparql.paged('Sections of line', '?s ?a ?b ?len', secPattern, '?s', secCount, split, 1, signal);

    const dests = groupDestinations(opRows);
    const sections: Section[] = [];
    for (const r of secRows) {
      const km = Number(r.len);
      if (Number.isFinite(km) && km >= 0) sections.push({ a: r.a, b: r.b, km });
    }
    await this.saveJson(FILES.destinations, dests);
    await this.saveJson(FILES.sections, sections.map((s) => ({ a: shorten(s.a), b: shorten(s.b), km: s.km })));
    this.setModel(dests, sections);
    await this.fetchBorderPoints(signal);
    this.logFn(`Built ${this.countryCounts.length} countries and ${this.graphNodeCount} graph nodes.`);
  }

  // The sections cache exists but the operational points are missing: refetch all operational points only.
  private async refetchAllOperationalPoints(signal?: AbortSignal): Promise<DestinationsFile> {
    this.logFn('Operational point cache is missing; fetching ALL operational points from ERA...');
    const opPattern = '?op a era:OperationalPoint ; era:opName ?name ; era:inCountry ?country .';
    const count = await this.sparql.count(opPattern, signal);
    const rows = await this.sparql.paged('Operational points', '?op ?name ?country', opPattern, '?op ?name ?country', count, 0, 1, signal);
    const dests = groupDestinations(rows);
    await this.saveJson(FILES.destinations, dests);
    return dests;
  }

  /** One country's destinations (sorted by name). */
  readCountry(country: string): Destination[] {
    return (this.destinations[country] ?? []).map((d) => ({ name: d.n, country, uris: d.u.map(expand) }));
  }

  private pointIndex: Map<string, { name: string; country: string }> | null = null;

  /** Name and ERA country URI of an operational point from the loaded cache (no SPARQL), for offline fallbacks. */
  cachedPointInfo(uri: string): { name: string; lat: null; lon: null; country: string } | undefined {
    if (!this.pointIndex) {
      this.pointIndex = new Map();
      for (const [code, list] of Object.entries(this.destinations))
        for (const d of list)
          for (const u of d.u) this.pointIndex.set(expand(u), { name: d.n, country: COUNTRY_URI_PREFIX + code });
    }
    const hit = this.pointIndex.get(uri);
    return hit && { ...hit, lat: null, lon: null };
  }

  // ---------- Routing ----------

  findShortestRoute(from: Destination, to: Destination): RouteResult | null {
    if (!this.graph) throw new Error('Data has not been loaded yet.');
    this.logFn(
      `Computing shortest path ${displayOf(from)} -> ${displayOf(to)} ` +
        `(${from.uris.length} start point(s), ${distinct(to.uris).length} end point(s))...`,
    );
    return findShortestRoute(this.graph, from.uris, to.uris);
  }

  /** Looks up names and coordinates of the route's operational points so each leg can be listed and drawn. */
  async resolvePath(route: RouteResult, signal?: AbortSignal): Promise<PathPoint[]> {
    const info = new Map<string, { name: string; lat: number | null; lon: number | null; country: string }>();
    for (const part of chunk(distinct(route.steps.map((s) => s.uri)), 150)) {
      const values = part.map((u) => `<${u}>`).join(' ');
      const rows = await this.sparql.query(
        'PREFIX gsp: <http://www.opengis.net/ont/geosparql#> ' +
          'SELECT ?op (SAMPLE(?n) AS ?name) (SAMPLE(?w) AS ?wkt) (SAMPLE(?c) AS ?country) WHERE { VALUES ?op { ' + values + ' } ' +
          'OPTIONAL { ?op era:opName ?n } OPTIONAL { ?op gsp:hasGeometry/gsp:asWKT ?w } OPTIONAL { ?op era:inCountry ?c } } GROUP BY ?op',
        signal,
      );
      for (const r of rows) {
        const pt = parseWktPoint(r.wkt);
        info.set(r.op, { name: r.name ? clean(r.name) : '', lat: pt?.lat ?? null, lon: pt?.lon ?? null, country: r.country ?? '' });
      }
    }
    return pathFromSteps(route, (uri) => info.get(uri));
  }

  /**
   * Describes, per operational point on the route, which running track the train uses. ERA records tracks per
   * section of line (with an N/O/B running direction) and per operational point (running tracks and sidings). The
   * through track is the one present in both the arriving and the departing section; sidings are only counted.
   */
  async describeTracks(path: PathPoint[], signal?: AbortSignal): Promise<TrackEntry[]> {
    const running = new Map<string, Set<string>>();
    const sidings = new Map<string, number>();
    const signatures = new Map<string, string>();
    for (const part of chunk(distinct(path.map((p) => p.uri)), 150)) {
      const values = part.map((u) => `<${u}>`).join(' ');
      for (const r of await this.sparql.query(
        'SELECT DISTINCT ?op ?id WHERE { VALUES ?op { ' + values + ' } ?op era:hasPart ?t . ?t a era:RunningTrack . ' +
          'OPTIONAL { ?t era:trackId ?i } OPTIONAL { ?t ' + RDFS_LABEL + ' ?l } BIND(COALESCE(?i, ?l) AS ?id) }', signal)) {
        if (!r.id) continue;
        let set = running.get(r.op);
        if (!set) running.set(r.op, (set = new Set()));
        set.add(clean(r.id));
      }
      for (const r of await this.sparql.query(
        'SELECT ?op (SAMPLE(?u) AS ?sig) WHERE { VALUES ?op { ' + values + ' } ?op era:uopid ?u } GROUP BY ?op', signal))
        signatures.set(r.op, r.sig ?? '');
      for (const r of await this.sparql.query(
        'SELECT ?op (COUNT(DISTINCT ?t) AS ?n) WHERE { VALUES ?op { ' + values + ' } ?op era:hasPart ?t . ?t a era:Siding } GROUP BY ?op', signal))
        sidings.set(r.op, parseInt(r.n, 10) || 0);
    }

    // Tracks of each leg; the section may be stored in either direction.
    const legs = new Map<string, Map<string, string>>();
    for (const part of chunk(legPairs(path), 60)) {
      const values = part.flatMap(([a, b]) => [`(<${a}> <${b}>)`, `(<${b}> <${a}>)`]).join(' ');
      for (const r of await this.sparql.query(
        'SELECT DISTINCT ?a ?b ?id ?d WHERE { VALUES (?a ?b) { ' + values + ' } ?s a era:SectionOfLine ; era:opStart ?a ; era:opEnd ?b ; era:hasPart ?t . ' +
          'OPTIONAL { ?t era:trackId ?i } OPTIONAL { ?t ' + RDFS_LABEL + ' ?l } BIND(COALESCE(?i, ?l) AS ?id) ' +
          'OPTIONAL { ?t era:trackDirection ?d } }', signal)) {
        if (!r.id) continue;
        const key = pairKey(r.a, r.b);
        let d = legs.get(key);
        if (!d) legs.set(key, (d = new Map()));
        const dir = r.d ? lastSegment(r.d) : '30';
        d.set(clean(r.id), dir === '10' ? 'N' : dir === '20' ? 'O' : 'B');
      }
    }
    return buildTrackEntries(path, legs, running, sidings, signatures);
  }

  /** All triples of one operational point; object URIs are shown by their label when ERA has one. Cached per point. */
  getPointDetails(uri: string, signal?: AbortSignal): Promise<PointProperty[]> {
    let p = this.detailCache.get(uri);
    if (!p) {
      p = this.sparql
        .query(
          'PREFIX skos: <http://www.w3.org/2004/02/skos/core#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> ' +
            `SELECT ?p ?o (SAMPLE(?l) AS ?lab) WHERE { <${uri}> ?p ?o . OPTIONAL { ?o skos:prefLabel ?l FILTER(lang(?l) IN ("en", "")) } ` +
            'OPTIONAL { ?o rdfs:label ?l } } GROUP BY ?p ?o',
          signal,
        )
        .then((rows) =>
          rows
            .map((r) => ({ property: localName(r.p), value: displayValue(r.o, r.lab), rawProperty: r.p, rawValue: r.o }))
            .sort((a, b) => compareText(a.property, b.property) || compareText(a.value, b.value)),
        );
      this.detailCache.set(uri, p);
      p.catch(() => this.detailCache.delete(uri));
    }
    return p;
  }

  /**
   * D2 properties of the sections between consecutive route points. They sit on the section itself, on its tracks,
   * or on the contact line system / ETCS node of a track.
   */
  async getSectionD2Properties(path: PathPoint[], eraProperties: string[], signal?: AbortSignal): Promise<SectionProperty[]> {
    const props = distinct(eraProperties).map((p) => `<${ERA_NAMESPACE}${p}>`).join(' ');
    const result: SectionProperty[] = [];
    for (const part of chunk(legPairs(path), 40)) {
      const values = part.flatMap(([a, b]) => [`(<${a}> <${b}>)`, `(<${b}> <${a}>)`]).join(' ');
      const rows = await this.sparql.query(
        'PREFIX skos: <http://www.w3.org/2004/02/skos/core#> ' +
          'SELECT DISTINCT ?a ?b ?p ?o ?lab WHERE { VALUES (?a ?b) { ' + values + ' } VALUES ?p { ' + props + ' } ' +
          '?s a era:SectionOfLine ; era:opStart ?a ; era:opEnd ?b . ' +
          '{ ?s ?p ?o } UNION { ?s era:hasPart ?t . ?t ?p ?o } ' +
          'UNION { ?s era:hasPart ?t . ?t era:contactLineSystem ?c . ?c ?p ?o } ' +
          'UNION { ?s era:hasPart ?t . ?t era:etcs ?c . ?c ?p ?o } ' +
          'OPTIONAL { ?o skos:prefLabel ?lab FILTER(lang(?lab) IN ("en", "")) } }',
        signal,
      );
      for (const r of rows)
        result.push({
          from: r.a,
          to: r.b,
          property: { property: localName(r.p), value: displayValue(r.o, r.lab), rawProperty: r.p, rawValue: r.o },
        });
    }
    return result;
  }

  /**
   * All operational points with coordinates in the given countries (ERA country URIs), cached per country. The map
   * uses them to show points that the drawn track passes but that are not part of the computed ERA section chain.
   */
  async getCoordinatePoints(countryUris: string[], signal?: AbortSignal): Promise<NearbyPoint[]> {
    const result: NearbyPoint[] = [];
    for (const country of distinct(countryUris.filter((c) => c.length > 0))) {
      const code = lastSegment(country);
      let points = this.coordCache.get(code);
      if (!points) {
        let cached = await this.readJson<string[][]>(FILES.coords(code));
        if (!Array.isArray(cached)) {
          this.logFn(`Fetching coordinates of all operational points in ${code} (cached afterwards)...`);
          const pattern =
            `?op a era:OperationalPoint ; era:opName ?name ; era:inCountry <${country}> ; ` +
            '<http://www.opengis.net/ont/geosparql#hasGeometry>/<http://www.opengis.net/ont/geosparql#asWKT> ?wkt .';
          const count = await this.sparql.count(pattern, signal);
          const rows = await this.sparql.paged('Point coordinates', '?op ?name ?wkt', pattern, '?op ?name ?wkt', count, 0, 1, signal);
          cached = [];
          for (const r of rows) {
            const pt = parseWktPoint(r.wkt);
            if (pt) cached.push([r.op, clean(r.name), String(pt.lat), String(pt.lon)]);
          }
          await this.saveJson(FILES.coords(code), cached);
        }
        points = [];
        for (const c of cached) {
          const lat = Number(c[2]);
          const lon = Number(c[3]);
          if (c.length === 4 && Number.isFinite(lat) && Number.isFinite(lon)) points.push({ uri: c[0], name: c[1], lat, lon });
        }
        this.coordCache.set(code, points);
      }
      for (const p of points) result.push(p);
    }
    return result;
  }
}

export function groupDestinations(rows: Row[]): DestinationsFile {
  const byCountry = new Map<string, Map<string, string[]>>();
  for (const r of rows) {
    const country = lastSegment(r.country);
    const name = clean(r.name);
    let names = byCountry.get(country);
    if (!names) byCountry.set(country, (names = new Map()));
    let uris = names.get(name);
    if (!uris) names.set(name, (uris = []));
    if (!uris.includes(r.op)) uris.push(r.op);
  }
  const out: DestinationsFile = {};
  for (const country of [...byCountry.keys()].sort()) {
    out[country] = [...byCountry.get(country)!.entries()]
      .sort(([a], [b]) => compareTextIgnoreCase(a, b))
      .map(([n, u]) => ({ n, u: u.map(shorten) }));
  }
  return out;
}

/** Path points from route steps; unknown names fall back to the last segment of the URI. */
export function pathFromSteps(
  route: RouteResult,
  info: (uri: string) => { name: string; lat: number | null; lon: number | null; country: string } | undefined,
): PathPoint[] {
  let prevKm = 0;
  return route.steps.map((s) => {
    const i = info(s.uri);
    const p: PathPoint = {
      uri: s.uri,
      name: i?.name || lastSegment(s.uri),
      lat: i?.lat ?? null,
      lon: i?.lon ?? null,
      legKm: s.cumulativeKm - prevKm,
      cumulativeKm: s.cumulativeKm,
      country: i?.country ?? '',
    };
    prevKm = s.cumulativeKm;
    return p;
  });
}

function legPairs(path: PathPoint[]): [string, string][] {
  const seen = new Set<string>();
  const out: [string, string][] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1].uri;
    const b = path[i].uri;
    if (a === b) continue;
    const key = `${a}\u0000${b}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push([a, b]);
    }
  }
  return out;
}

/** Combines the track lookups into one timeline row per point (pure, see describeTracks). */
export function buildTrackEntries(
  path: PathPoint[],
  legs: Map<string, Map<string, string>>,
  running: Map<string, Set<string>>,
  sidings: Map<string, number>,
  signatures: Map<string, string>,
): TrackEntry[] {
  const leg = (i: number, j: number) => (i < 0 || j >= path.length ? undefined : legs.get(pairKey(path[i].uri, path[j].uri)));
  const fmt = (t: Map<string, string>) =>
    [...t.entries()]
      .sort(([a], [b]) => compareText(a, b))
      .map(([k, v]) => (v === 'B' ? k : `${k} (${v})`))
      .join(', ');

  return path.map((p, i) => {
    const inLeg = leg(i - 1, i);
    const outLeg = leg(i, i + 1);
    let used: string;
    if (inLeg && outLeg) {
      const both = [...inLeg.keys()].filter((k) => outLeg.has(k)).sort(compareText);
      used = both.length > 0 ? `track ${both.join(', ')}` : `arrives on ${fmt(inLeg)}; leaves on ${fmt(outLeg)}`;
    } else if (outLeg) used = `departs on ${fmt(outLeg)}`;
    else if (inLeg) used = `arrives on ${fmt(inLeg)}`;
    else used = 'no track data on the adjacent sections';

    const set = running.get(p.uri);
    const rt = set && set.size > 0 ? [...set].sort(compareText).join(', ') : 'none registered';
    const sd = sidings.get(p.uri) ?? 0;
    return {
      uri: p.uri,
      name: p.name,
      signature: signatures.get(p.uri) ?? '',
      track: used,
      km: `${p.cumulativeKm.toFixed(1)} km`,
      line: `  ${String(i + 1).padStart(3)}. ${p.name}: ${used}  [running tracks at point: ${rt}; sidings: ${sd}]`,
    };
  });
}
