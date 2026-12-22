import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EraService, httpStore } from './lib/era.ts';
import { SparqlClient } from './lib/sparql.ts';
import { BrowserApi, explain } from './browserApi.ts';

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../AllEuropeanWechselwerk/Data');

/** Published cache served from disk; ERA is unreachable, as on a static site without CORS. */
function offlineApi() {
  const fetchFn = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith('/data/')) {
      const file = path.join(dataDir, url.slice('/data/'.length));
      return fs.existsSync(file) ? new Response(fs.readFileSync(file, 'utf8')) : new Response('Not found', { status: 404 });
    }
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
  const sparql = new SparqlClient({ endpoint: 'https://era.invalid/sparql', fetchFn });
  return new BrowserApi(new EraService({ store: httpStore('/data/', fetchFn), sparql, fetchFn }));
}

test('routes and exports a D2 route book from the published cache when ERA is unreachable', async () => {
  const api = offlineApi();
  await api.load(false);
  const status = await api.status(0);
  assert.equal(status.ready, true, status.error ?? '');

  const route = await api.route({ country: 'SWE', name: 'Malmö central' }, { country: 'DNK', name: 'København H' });
  assert.ok(route.distanceKm > 20 && route.distanceKm < 80);
  assert.equal(route.path[0].name, 'Malmö central');
  assert.equal(route.path.at(-1)!.name, 'København H');
  assert.deepEqual(route.from, { name: 'Malmö central', country: 'SE' });

  const d2 = await api.exportD2(route.routeId);
  assert.match(d2.json.name, /^RouteBookD2_.*\.json$/);
  assert.match(await d2.html.blob.text(), /København H/);
  await assert.rejects(api.exportD2('missing'), /Unknown route/);
});

test('a failed refresh is reported with a CORS hint', async () => {
  const api = offlineApi();
  await api.load(true);
  const status = await api.status(0);
  assert.equal(status.ready, false);
  assert.match(status.error!, /GitHub Actions/);
  assert.equal(explain(new Error('Bad query')), 'Bad query');
});
