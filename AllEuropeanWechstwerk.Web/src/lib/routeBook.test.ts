import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRouteBook, describeFailures, routeBookHtml, routeBookJson, type RouteBookSource } from './routeBook.ts';
import type { Destination, PathPoint } from './types.ts';

const from: Destination = { name: 'A <stad>', country: 'SWE', uris: ['a'] };
const to: Destination = { name: 'C', country: 'SWE', uris: ['c'] };
const p = (uri: string, legKm: number, cumulativeKm: number): PathPoint => ({ uri, name: uri.toUpperCase(), lat: null, lon: null, legKm, cumulativeKm, country: '' });
const path = [p('a', 0, 0), p('b', 2, 2), p('c', 3, 5)];

const source: RouteBookSource = {
  async getPointDetails(uri) {
    if (uri === 'b') throw new Error('timeout');
    return [
      { property: 'opName', value: uri.toUpperCase(), rawProperty: 'x/opName', rawValue: '' },
      { property: 'uopid', value: `SE${uri}`, rawProperty: 'x/uopid', rawValue: '' },
      { property: 'somethingElse', value: '1', rawProperty: 'x/somethingElse', rawValue: '' },
    ];
  },
  async getSectionD2Properties() {
    const v = (property: string, value: string) => ({ property, value, rawProperty: '', rawValue: '' });
    return [
      { from: 'b', to: 'a', property: v('maximumPermittedSpeed', '160') },
      { from: 'a', to: 'b', property: v('maximumPermittedSpeed', '160') },
      { from: 'a', to: 'b', property: v('etcsBaseline', 'B3') },
      { from: 'a', to: 'b', property: v('trackId', '2') },
      { from: 'a', to: 'b', property: v('trackId', '1') },
    ];
  },
};

test('builds the D2 route book with coverage and the WPF-compatible JSON shape', async () => {
  const logs: string[] = [];
  const doc = await buildRouteBook(source, from, to, { distanceKm: 5, steps: [] }, path,
    [{ uri: 'c', name: 'C', signature: 'SE:C', track: '', km: '', line: '' }], (m) => logs.push(m), undefined, new Date('2026-12-21T09:05:00Z'));

  assert.equal(doc.From, 'A <stad> (SWE)');
  assert.equal(doc.GeneratedUtc, '2026-12-21T09:05:00.000Z');
  assert.deepEqual(doc.Points.map((x) => x.Values.map((v) => `${v.Row}:${v.Property}`)), [
    ['2.2.2:opName', '2.2.2:uopid'], [], ['2.2.2:opName', '2.2.2:uopid'],
  ]);
  assert.equal(doc.Points[2].Signature, 'SE:C');
  assert.ok(logs.some((l) => l.includes('details failed for B')));

  assert.deepEqual(doc.Sections[0].Values.map((v) => `${v.Row}=${v.Value}`), ['2.2.1.1=1', '2.2.1.1=2', '3.1.4=160', '3.2.7=B3']);
  assert.deepEqual(doc.Sections[1].Values, []);

  const cov = (prop: string) => doc.Coverage.find((c) => c.Property === prop)!;
  assert.deepEqual([cov('opName').Found, cov('opName').Expected, cov('opName').Status], [2, 3, 'partial']);
  assert.equal(cov('maximumPermittedSpeed').Status, 'partial');
  assert.equal(cov('operatingLanguage').Status, 'missing');
  assert.equal(cov('etcsBaseline').Status, 'partial');
  assert.equal(cov('signalType').Status, 'not fetched');

  const json = JSON.parse(routeBookJson(doc));
  assert.deepEqual(Object.keys(json), ['From', 'To', 'DistanceKm', 'GeneratedUtc', 'Source', 'Points', 'Sections', 'Coverage']);

  const html = routeBookHtml(doc);
  assert.ok(html.includes('A &lt;stad&gt; (SWE) &rarr; C (SWE)'));
  assert.ok(html.includes('<td>2026-12-21 09:05</td>'));
  assert.ok(html.includes('<td class="nf">not fetched</td>'));
  assert.ok(html.includes('No D2 data in RINF.'));
  assert.ok(html.indexOf('does not replace') < html.indexOf('<th>Distance</th>'), 'the reservation precedes the data');
});

test('WW-DATA-4: failed requests are reported as could not be fetched, never as missing', async () => {
  const failing: RouteBookSource = { ...source, async getSectionD2Properties() { throw new Error('timeout'); } };
  const doc = await buildRouteBook(failing, from, to, { distanceKm: 5, steps: [] }, path, [], () => {});
  const status = (prop: string) => doc.Coverage.find((c) => c.Property === prop)!.Status;
  assert.equal(status('operatingLanguage'), 'could not be fetched');
  assert.equal(status('maximumPermittedSpeed'), 'could not be fetched');
  assert.ok(!doc.Coverage.some((c) => c.Status === 'missing'));

  const html = routeBookHtml(doc);
  assert.ok(html.includes('details for 1 of 3 operational points (no. 2) and data for the sections of line'));
  assert.ok(html.includes('2 / 3 (1 could not be fetched)'));
  assert.ok(!html.includes('No D2 data in RINF.'));
  assert.match(JSON.parse(routeBookJson(doc)).Source, /could not be fetched: details for 1 of 3/);
});

test('describeFailures shortens long lists of operational points', () => {
  assert.match(describeFailures({ points: [7, 1, 2, 3], sections: false }, 9), /4 of 9 operational points \(no\. 1\u20133, 7\)/);
  assert.match(describeFailures({ points: [1, 2, 3], sections: false }, 3), /details for all 3 operational points\.$/);
});
