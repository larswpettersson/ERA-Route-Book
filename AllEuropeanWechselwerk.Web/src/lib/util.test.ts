import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareD2Rows, displayValue, htmlEncode, mapLimit, parseWktPoint, safeName } from './util.ts';
import { parseSparqlJson } from './sparql.ts';
import { countryName, toIso2 } from './countries.ts';

test('D2 rows sort numerically', () => {
  assert.deepEqual(['3.4.10', '3.4.9', '1.1', '2.2.1.1', '2.2'].sort(compareD2Rows), ['1.1', '2.2', '2.2.1.1', '3.4.9', '3.4.10']);
});

test('WKT points are parsed as lon/lat', () => {
  assert.deepEqual(parseWktPoint('POINT(18.10572 68.43004)'), { lat: 68.43004, lon: 18.10572 });
  assert.deepEqual(parseWktPoint('Point (11.5 57.7)'), { lat: 57.7, lon: 11.5 });
  assert.equal(parseWktPoint('LINESTRING(1 2, 3 4)'), null);
  assert.equal(parseWktPoint(undefined), null);
});

test('display values prefer labels, then URI tail, then cleaned literal', () => {
  assert.equal(displayValue('http://data.europa.eu/949/x/10', ' Main  line '), 'Main line');
  assert.equal(displayValue('http://data.europa.eu/949/x/10'), '10');
  assert.equal(displayValue('  a \n b ', ''), 'a b');
});

test('SPARQL JSON is flattened to rows', () => {
  const rows = parseSparqlJson({ results: { bindings: [{ op: { type: 'uri', value: 'u1' }, n: { type: 'literal', value: '3' } }] } });
  assert.deepEqual(rows, [{ op: 'u1', n: '3' }]);
  assert.throws(() => parseSparqlJson({ boolean: true }));
});

test('HTML encoding and file-safe names', () => {
  assert.equal(htmlEncode(`<a href="x">Tom & 'Jerry'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;');
  assert.equal(safeName(' Göteborgs Central (SWE) '), 'Göteborgs_Central__SWE');
});

test('mapLimit keeps order and limits concurrency', async () => {
  let active = 0;
  let peak = 0;
  const out = await mapLimit([5, 1, 3, 2, 4], 2, async (n) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, n));
    active--;
    return n * 10;
  });
  assert.deepEqual(out, [50, 10, 30, 20, 40]);
  assert.equal(peak, 2);
});

test('country codes', () => {
  assert.equal(toIso2('SWE'), 'SE');
  assert.equal(countryName('NOR'), 'Norway [NOR]');
  assert.equal(countryName('ZZZ'), 'ZZZ');
});
