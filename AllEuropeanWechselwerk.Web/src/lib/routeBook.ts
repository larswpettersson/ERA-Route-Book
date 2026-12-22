import type { Destination, Log, PathPoint, PointProperty, RouteResult, TrackEntry } from './types.ts';
import { displayOf } from './types.ts';
import { D2_ROWS, d2RowsByProperty } from './d2Catalog.ts';
import { compareD2Rows, compareText, formatUtc, htmlEncode as E, mapLimit, pairKey } from './util.ts';
import type { SectionProperty } from './era.ts';

// PascalCase keys keep the JSON identical to the WPF app's export.
export interface D2Value { Row: string; Property: string; Label: string; Value: string; Source: string }
export interface RouteBookPoint { No: number; Uri: string; Name: string; Signature: string; CumulativeKm: number; Values: D2Value[] }
export interface RouteBookSection { No: number; FromName: string; ToName: string; LegKm: number; Values: D2Value[] }
/**
 * Status: "complete", "partial", "missing" (RINF holds no value, the IM must supply it), "could not be fetched"
 * (a request failed, so nothing is known) or "not fetched" (the app does not ask for it).
 */
export interface D2Coverage { Row: string; Property: string; Label: string; Level: string; Found: number; Expected: number; Status: string }
/** Requests that failed: numbers (No) of operational points, and whether the section request failed. */
export interface FetchFailures { points: number[]; sections: boolean }
const NO_FAILURES: FetchFailures = { points: [], sections: false };
export const NOT_FETCHABLE = 'could not be fetched';

/** 1, 2, 3, 7 -> "1\u20133, 7". */
function numberRanges(numbers: number[]): string {
  const runs: [number, number][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}\u2013${b}`)).join(', ');
}

/** Sentence describing failed requests, or '' when everything was fetched. */
export function describeFailures(f: FetchFailures, pointCount: number): string {
  const parts: string[] = [];
  if (f.points.length > 0 && f.points.length === pointCount) parts.push(`details for all ${pointCount} operational points`);
  else if (f.points.length > 0) parts.push(`details for ${f.points.length} of ${pointCount} operational points (no. ${numberRanges(f.points)})`);
  if (f.sections) parts.push('data for the sections of line');
  return parts.length === 0 ? '' : `RINF data could not be fetched: ${parts.join(' and ')}.`;
}

export interface RouteBookDocument {
  From: string;
  To: string;
  DistanceKm: number;
  GeneratedUtc: string;
  Source: string;
  Points: RouteBookPoint[];
  Sections: RouteBookSection[];
  Coverage: D2Coverage[];
  /** Not part of the JSON contract; routeBookJson reports it in Source. */
  Failed: FetchFailures;
}

export interface RouteBookSource {
  getPointDetails(uri: string, signal?: AbortSignal): Promise<PointProperty[]>;
  getSectionD2Properties(path: PathPoint[], eraProperties: string[], signal?: AbortSignal): Promise<SectionProperty[]>;
}

export const RINF_SOURCE = 'ERA Register of Infrastructure (RINF) Knowledge Graph';

/** Builds the D2-structured route book model from RINF data for a calculated route. */
export async function buildRouteBook(
  era: RouteBookSource, from: Destination, to: Destination, route: RouteResult, path: PathPoint[],
  entries: TrackEntry[], log: Log, signal?: AbortSignal, now = new Date(),
): Promise<RouteBookDocument> {
  const failed: FetchFailures = { points: [], sections: false };
  let done = 0;
  const points = await mapLimit(path, 4, async (p, i): Promise<RouteBookPoint> => {
    signal?.throwIfAborted();
    let details: PointProperty[] = [];
    try {
      details = await era.getPointDetails(p.uri, signal);
    } catch (e) {
      signal?.throwIfAborted();
      failed.points.push(i + 1);
      log(`  details failed for ${p.name}: ${(e as Error).message}`);
    }
    const values: D2Value[] = [];
    for (const d of details)
      for (const row of d2RowsByProperty(d.property, 'Point'))
        values.push({ Row: row.row, Property: row.property, Label: row.label, Value: d.value, Source: 'RINF' });
    done++;
    if (done % 10 === 0 || done === path.length) log(`Route book: operational points ${done}/${path.length}`);
    return {
      No: i + 1,
      Uri: p.uri,
      Name: p.name,
      Signature: entries.find((e) => e.uri === p.uri)?.signature ?? '',
      CumulativeKm: p.cumulativeKm,
      Values: values.sort((a, b) => compareD2Rows(a.Row, b.Row)),
    };
  });

  const sectionRows = D2_ROWS.filter((r) => r.level === 'Section');
  log('Route book: fetching section data...');
  let raw: Awaited<ReturnType<RouteBookSource['getSectionD2Properties']>> = [];
  try {
    raw = await era.getSectionD2Properties(path, sectionRows.map((r) => r.property), signal);
  } catch (e) {
    signal?.throwIfAborted();
    failed.sections = path.length > 1;
    log(`  section data failed: ${(e as Error).message}`);
  }
  failed.points.sort((a, b) => a - b);
  const byLeg = new Map<string, PointProperty[]>();
  for (const r of raw) {
    const key = pairKey(r.from, r.to);
    const list = byLeg.get(key) ?? [];
    list.push(r.property);
    byLeg.set(key, list);
  }

  const sections: RouteBookSection[] = [];
  for (let i = 1; i < path.length; i++) {
    const values: D2Value[] = [];
    const seen = new Set<string>();
    for (const p of byLeg.get(pairKey(path[i - 1].uri, path[i].uri)) ?? []) {
      const key = `${p.property}\u0000${p.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const row of d2RowsByProperty(p.property, 'Section'))
        values.push({ Row: row.row, Property: row.property, Label: row.label, Value: p.value, Source: 'RINF' });
    }
    sections.push({
      No: i,
      FromName: path[i - 1].name,
      ToName: path[i].name,
      LegKm: path[i].legKm,
      Values: values.sort((a, b) => compareD2Rows(a.Row, b.Row) || compareText(a.Value, b.Value)),
    });
  }

  return {
    From: displayOf(from),
    To: displayOf(to),
    DistanceKm: route.distanceKm,
    GeneratedUtc: now.toISOString(),
    Source: RINF_SOURCE,
    Points: points,
    Sections: sections,
    Coverage: coverage(points, sections, failed),
    Failed: failed,
  };
}

export function coverage(points: RouteBookPoint[], sections: RouteBookSection[], failed = NO_FAILURES): D2Coverage[] {
  return D2_ROWS.map((r) => {
    const base = { Row: r.row, Property: r.property, Label: r.label, Level: r.level };
    if (r.level === 'Element') return { ...base, Found: 0, Expected: 0, Status: 'not fetched' };
    const items = r.level === 'Point' ? points : sections;
    const found = items.filter((it) => it.Values.some((v) => v.Row === r.row && v.Property === r.property)).length;
    const anyFailed = r.level === 'Point' ? failed.points.length > 0 : failed.sections;
    const status = found === 0 ? (anyFailed ? NOT_FETCHABLE : 'missing') : found === items.length ? 'complete' : 'partial';
    return { ...base, Found: found, Expected: items.length, Status: status };
  });
}

/** The field names are a contract with the WPF app, so failed requests are reported in the free-text Source field. */
export function routeBookJson({ Failed, ...doc }: RouteBookDocument): string {
  const problem = describeFailures(Failed, doc.Points.length);
  return JSON.stringify(problem ? { ...doc, Source: `${doc.Source}. ${problem}` } : doc, null, 2);
}

/** Print-ready HTML of the route book (use "Print to PDF" for PDF). */
export function routeBookHtml(d: RouteBookDocument): string {
  const out: string[] = [];
  out.push(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Route Book</title><style>',
    'body{font:11pt Calibri,Arial,sans-serif;margin:24px;color:#222}h1{color:#1F3864}h2{color:#1F3864;margin-top:28px}',
    'h3{color:#2F5496;margin:16px 0 4px}table{border-collapse:collapse;width:100%;margin:6px 0}',
    'th,td{border:1px solid #bfbfbf;padding:3px 6px;font-size:9.5pt;text-align:left;vertical-align:top}',
    'th{background:#1F3864;color:#fff}.note{color:#595959;font-style:italic;font-size:9pt}',
    '.complete{background:#e2f0d9}.partial{background:#fff2cc}.missing{background:#fbe5d6}.nf{background:#eee}.failed{background:#e4dfec}',
    '.warn{border:2px solid #7F6000;padding:6px 10px;font-weight:bold}',
    '@media print{section{break-inside:avoid}h2{break-after:avoid}}</style></head><body>',
  );
  out.push('<h1>Route Book (draft)</h1>');
  out.push(`<p>${E(d.From)} &rarr; ${E(d.To)}</p>`);
  out.push(
    '<p class="note">Generated from RINF data only, structured after TSI OPE Appendix D2. It supports, but does not ' +
      'replace, the information the infrastructure manager must supply (Reg. (EU) 2019/773, 4.2.1.2.2 and Appendix D2). ' +
      'Rows marked missing must be obtained from the infrastructure manager. The route is the shortest registered ' +
      'distance and has not been checked against a specific train.</p>',
  );
  const problem = describeFailures(d.Failed, d.Points.length);
  if (problem) out.push(`<p class="warn">${E(problem)} This does not mean that RINF lacks the data. Export again when ERA can be reached.</p>`);
  out.push(
    `<table><tr><th>Distance</th><td>${d.DistanceKm.toFixed(1)} km</td></tr>`,
    `<tr><th>Operational points</th><td>${d.Points.length}</td></tr>`,
    `<tr><th>Generated (UTC)</th><td>${formatUtc(d.GeneratedUtc)}</td></tr>`,
    `<tr><th>Source</th><td>${E(d.Source)}</td></tr></table>`,
  );

  out.push('<h2>1. D2 coverage</h2><table><tr><th>D2 row</th><th>Item</th><th>ERA property</th><th>Found</th><th>Status</th></tr>');
  for (const c of [...d.Coverage].sort((a, b) => compareD2Rows(a.Row, b.Row))) {
    const css = c.Status === 'not fetched' ? 'nf' : c.Status === NOT_FETCHABLE ? 'failed' : c.Status;
    const lost = c.Level === 'Point' ? d.Failed.points.length : c.Level === 'Section' && d.Failed.sections ? c.Expected : 0;
    const found = c.Status === 'not fetched' ? '-' : `${c.Found} / ${c.Expected}${lost ? ` (${lost} ${NOT_FETCHABLE})` : ''}`;
    out.push(`<tr><td>${E(c.Row)}</td><td>${E(c.Label)}</td><td>era:${E(c.Property)}</td><td>${found}</td><td class="${E(css)}">${E(c.Status)}</td></tr>`);
  }
  out.push('</table>');

  out.push('<h2>2. Operational points</h2>');
  for (const p of d.Points) {
    out.push(`<section><h3>${p.No}. ${E(p.Name)} <small>${E(p.Signature)} &middot; ${p.CumulativeKm.toFixed(2)} km</small></h3>`);
    valueTable(out, p.Values, d.Failed.points.includes(p.No));
    out.push('</section>');
  }

  out.push('<h2>3. Sections of line</h2>');
  for (const s of d.Sections) {
    out.push(`<section><h3>${s.No}. ${E(s.FromName)} &rarr; ${E(s.ToName)} <small>${s.LegKm.toFixed(2)} km</small></h3>`);
    valueTable(out, s.Values, d.Failed.sections);
    out.push('</section>');
  }
  out.push('</body></html>');
  return out.join('');
}

function valueTable(out: string[], values: D2Value[], failed: boolean) {
  if (values.length === 0) {
    out.push(`<p class="note">${failed ? 'RINF data could not be fetched.' : 'No D2 data in RINF.'}</p>`);
    return;
  }
  out.push('<table><tr><th style="width:70px">D2</th><th style="width:35%">Item</th><th>Value</th></tr>');
  for (const v of values) out.push(`<tr><td>${E(v.Row)}</td><td>${E(v.Label)}</td><td>${E(v.Value)}</td></tr>`);
  out.push('</table>');
}
