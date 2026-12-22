import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EraService, buildTrackEntries, expand, type DestinationsFile } from './era.ts';
import { SparqlClient } from './sparql.ts';
import { pairKey } from './util.ts';
import type { PathPoint } from './types.ts';

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../AllEuropeanWechselwerk/Data');

type Responder = (query: string) => Record<string, string>[] | null;

/** Fake fetch: GET/PUT of /data/* against a file map, POST /sparql answered by the responder. */
function fakeFetch(files: Map<string, string>, respond: Responder, puts: Map<string, string>, queries: string[] = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.startsWith('/data/')) {
      const name = url.slice('/data/'.length);
      if (method === 'PUT') {
        puts.set(name, String(init!.body));
        return new Response(null, { status: 204 });
      }
      const body = files.get(name);
      return body === undefined ? new Response('Not found', { status: 404 }) : new Response(body);
    }
    const query = new URLSearchParams(String(init!.body)).get('query')!;
    queries.push(query);
    if (query.includes('ASK {}')) return Response.json({ head: {}, boolean: true });
    const rows = respond(query);
    if (!rows) return new Response('unexpected query', { status: 500 });
    return Response.json({ results: { bindings: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { value: v }]))) } });
  }) as typeof fetch;
}

function service(files: Map<string, string>, respond: Responder, puts = new Map<string, string>(), queries: string[] = [], logs: string[] = []) {
  const fetchFn = fakeFetch(files, respond, puts, queries);
  const sparql = new SparqlClient({ endpoint: '/sparql', fetchFn });
  return new EraService({ dataBase: '/data/', sparql, fetchFn, log: (m) => logs.push(m) });
}

const realFiles = () =>
  new Map(['operationalpoints-all.json', 'sections.json', 'borderpoints.json', 'op-coords-SWE.json'].map((f) => [f, fs.readFileSync(path.join(dataDir, f), 'utf8')]));

const pick = (era: EraService, country: string, name: string) => {
  const d = era.readCountry(country).find((x) => x.name === name);
  assert.ok(d, `${name} (${country}) not found`);
  return d;
};

test('loads the shared RINF cache and routes across a border without SPARQL', async () => {
  const queries: string[] = [];
  const era = service(realFiles(), () => null, new Map(), queries);
  await era.load(false);
  assert.equal(era.countryCounts.length, 27);
  assert.ok(era.graphNodeCount > 30000);

  const gbg = pick(era, 'SWE', 'Göteborgs Central');
  const malmo = pick(era, 'SWE', 'Malmö central');
  const cph = pick(era, 'DNK', 'København H');

  const domestic = era.findShortestRoute(gbg, malmo)!;
  assert.ok(domestic.distanceKm > 220 && domestic.distanceKm < 400, `Göteborg-Malmö ${domestic.distanceKm} km`);
  assert.equal(domestic.steps[0].cumulativeKm, 0);

  const cross = era.findShortestRoute(malmo, cph)!;
  assert.ok(cross, 'Malmö - København should be connected');
  assert.ok(cross.distanceKm > 20 && cross.distanceKm < 80, `Malmö-København ${cross.distanceKm} km`);
  assert.equal(queries.length, 0);
});

test('fetches everything from ERA when the cache is missing and saves it in the shared format', async () => {
  const puts = new Map<string, string>();
  const op = (id: string) => `http://data.europa.eu/949/operationalPoint/${id}`;
  const respond: Responder = (q) => {
    if (q.includes('COUNT(*)') && q.includes('era:OperationalPoint')) return [{ n: '3' }];
    if (q.includes('COUNT(*)') && q.includes('era:SectionOfLine')) return [{ n: '2' }];
    if (q.includes('COUNT(*)') && q.includes('referenceBorderPoint')) return [{ n: '1' }];
    if (q.includes('?op ?name ?country'))
      return [
        { op: op('SE1'), name: 'Beta  stad', country: 'http://publications.europa.eu/resource/authority/country/SWE' },
        { op: op('SE2'), name: 'alfa', country: 'http://publications.europa.eu/resource/authority/country/SWE' },
        { op: op('NO1'), name: 'Gamma', country: 'http://publications.europa.eu/resource/authority/country/NOR' },
      ];
    if (q.includes('?s ?a ?b ?len'))
      return [
        { s: 's1', a: op('SE1'), b: op('SE2'), len: '4.5' },
        { s: 's2', a: op('SE2'), b: op('NO1'), len: 'x' },
      ];
    if (q.includes('DISTINCT ?op ?r')) return [{ op: op('SE2'), r: 'http://data.europa.eu/949/borderPoint/EU00001' }];
    return null;
  };
  const era = service(new Map(), respond, puts);
  await era.load(false);

  assert.deepEqual(era.countryCounts, [['NOR', 1], ['SWE', 2]]);
  const dests = JSON.parse(puts.get('operationalpoints-all.json')!) as DestinationsFile;
  assert.deepEqual(dests.SWE, [{ n: 'alfa', u: ['SE2'] }, { n: 'Beta stad', u: ['SE1'] }]);
  assert.deepEqual(JSON.parse(puts.get('sections.json')!), [{ a: 'SE1', b: 'SE2', km: 4.5 }]);
  assert.deepEqual(JSON.parse(puts.get('borderpoints.json')!), [{ op: 'SE2', ref: 'EU00001' }]);
  assert.equal(era.readCountry('SWE')[0].uris[0], expand('SE2'));
  assert.equal(era.findShortestRoute(era.readCountry('SWE')[1], era.readCountry('SWE')[0])!.distanceKm, 4.5);
});

test('coordinate points use the cache file, otherwise ERA, and are saved', async () => {
  const puts = new Map<string, string>();
  const queries: string[] = [];
  const files = new Map([['op-coords-SWE.json', '[]']]);
  const respond: Responder = (q) => {
    if (q.includes('COUNT(*)')) return [{ n: '2' }];
    if (q.includes('?op ?name ?wkt'))
      return [
        { op: 'u1', name: 'Bjørnfjell ', wkt: 'POINT(18.1 68.4)' },
        { op: 'u2', name: 'Bad', wkt: 'LINESTRING(1 2, 3 4)' },
      ];
    return null;
  };
  const era = service(files, respond, puts, queries);
  const country = 'http://publications.europa.eu/resource/authority/country/';
  const pts = await era.getCoordinatePoints([`${country}SWE`, `${country}NOR`, `${country}NOR`, '']);
  assert.deepEqual(pts, [{ uri: 'u1', name: 'Bjørnfjell', lat: 68.4, lon: 18.1 }]);
  assert.deepEqual(JSON.parse(puts.get('op-coords-NOR.json')!), [['u1', 'Bjørnfjell', '68.4', '18.1']]);
  assert.ok(!queries.some((q) => q.includes('SWE')));
  const before = queries.length;
  await era.getCoordinatePoints([`${country}NOR`]);
  assert.equal(queries.length, before);
});

test('track entries name the through track, otherwise arrival and departure tracks', () => {
  const p = (uri: string, km: number): PathPoint => ({ uri, name: uri.toUpperCase(), lat: null, lon: null, legKm: 0, cumulativeKm: km, country: '' });
  const path = [p('a', 0), p('b', 3.04), p('c', 7), p('d', 9)];
  const legs = new Map([
    [pairKey('a', 'b'), new Map([['2', 'B'], ['1', 'N']])],
    [pairKey('b', 'c'), new Map([['1', 'N'], ['3', 'O']])],
    [pairKey('c', 'd'), new Map([['9', 'B']])],
  ]);
  const entries = buildTrackEntries(path, legs, new Map([['b', new Set(['U2', 'U1'])]]), new Map([['b', 4]]), new Map([['b', 'SE:Bb']]));
  assert.deepEqual(entries.map((e) => e.track), [
    'departs on 1 (N), 2',
    'track 1',
    'arrives on 1 (N), 3 (O); leaves on 9',
    'arrives on 9',
  ]);
  assert.equal(entries[1].km, '3.0 km');
  assert.equal(entries[1].signature, 'SE:Bb');
  assert.equal(entries[1].line, '    2. B: track 1  [running tracks at point: U1, U2; sidings: 4]');
});

test('describeTracks queries ERA and resolves section tracks stored in either direction', async () => {
  const respond: Responder = (q): Record<string, string>[] | null => {
    if (q.includes('era:RunningTrack')) return [{ op: 'b', id: ' 1 ' }];
    if (q.includes('era:uopid')) return [{ op: 'b', sig: 'SE:B' }];
    if (q.includes('era:Siding')) return [{ op: 'b', n: '2' }];
    if (q.includes('VALUES (?a ?b)'))
      return [
        { a: 'b', b: 'a', id: '1', d: 'http://data.europa.eu/949/concepts/track-running-directions/rinf/10' },
        { a: 'b', b: 'c', id: '1' },
      ];
    return null;
  };
  const era = service(new Map(), respond);
  const p = (uri: string): PathPoint => ({ uri, name: uri, lat: null, lon: null, legKm: 1, cumulativeKm: 1, country: '' });
  const entries = await era.describeTracks([p('a'), p('b'), p('c')]);
  assert.deepEqual(entries.map((e) => e.track), ['departs on 1 (N)', 'track 1', 'arrives on 1']);
  assert.equal(entries[1].signature, 'SE:B');
});
