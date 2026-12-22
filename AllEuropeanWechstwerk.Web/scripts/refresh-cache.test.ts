import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refreshCache } from './refresh-cache.ts';

test('refetches the core files and the coordinate files already present, ignoring the old cache', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'era-refresh-'));
  fs.writeFileSync(path.join(dir, 'sections.json'), '"stale"');
  fs.writeFileSync(path.join(dir, 'op-coords-NOR.json'), '[]');
  const op = (id: string) => `http://data.europa.eu/949/operationalPoint/${id}`;
  const respond = (q: string): Record<string, string>[] => {
    if (q.includes('COUNT(*)')) return [{ n: '1' }];
    if (q.includes('?op ?name ?country'))
      return [{ op: op('NO1'), name: 'Narvik', country: 'http://publications.europa.eu/resource/authority/country/NOR' }];
    if (q.includes('?s ?a ?b ?len')) return [{ s: 's', a: op('NO1'), b: op('NO2'), len: '2' }];
    if (q.includes('?op ?name ?wkt')) return [{ op: op('NO1'), name: 'Narvik', wkt: 'POINT(17.4 68.4)' }];
    return [];
  };
  const fetchFn = (async (_: unknown, init?: RequestInit) => {
    const query = new URLSearchParams(String(init!.body)).get('query')!;
    if (query.includes('ASK {}')) return Response.json({ boolean: true });
    const rows = respond(query);
    return Response.json({ results: { bindings: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { value: v }]))) } });
  }) as typeof fetch;

  try {
    const files = await refreshCache({ dataDir: dir, endpoint: 'https://era.test/sparql', fetchFn, log: () => {} });
    assert.deepEqual(files, ['operationalpoints-all.json', 'sections.json', 'borderpoints.json', 'op-coords-NOR.json']);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'sections.json'), 'utf8')), [{ a: 'NO1', b: 'NO2', km: 2 }]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'op-coords-NOR.json'), 'utf8')), [[op('NO1'), 'Narvik', '68.4', '17.4']]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
