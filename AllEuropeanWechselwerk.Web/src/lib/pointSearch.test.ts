import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PointIndex } from './pointSearch.ts';

const index = new PointIndex([
  { country: 'SWE', name: 'Nya Malmö' }, { country: 'SWE', name: 'Malmö central' }, { country: 'DNK', name: 'København H' },
]);

test('WW-PICK-4: search ignores case and accents, spans countries and puts prefix matches first', () => {
  assert.deepEqual(index.search('MALMO', 10).items.map((p) => p.name), ['Malmö central', 'Nya Malmö']);
  assert.deepEqual(index.search('kobenhavn', 10).items, [{ country: 'DNK', name: 'København H' }]);
});

test('WW-PICK-4: search needs two characters and reports the total when the list is cut', () => {
  assert.equal(index.search(' m ', 10).total, 0);
  const cut = index.search('ma', 1);
  assert.deepEqual([cut.items.length, cut.total], [1, 2]);
});
