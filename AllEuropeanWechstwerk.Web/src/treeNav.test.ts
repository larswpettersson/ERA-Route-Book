import { test } from 'node:test';
import assert from 'node:assert/strict';
import { treeKey, type TreeRow } from './treeNav.ts';

const rows: TreeRow[] = [
  { kind: 'country', id: 'DNK', code: 'DNK', label: 'Denmark', open: false },
  { kind: 'country', id: 'SWE', code: 'SWE', label: 'Sweden', open: true },
  { kind: 'point', id: 'SWE/Lund', country: 'SWE', name: 'Lund' },
];

test('WW-A11Y-1: arrows move, open and close in the tree', () => {
  assert.deepEqual(treeKey(rows, 'DNK', 'ArrowDown'), { type: 'move', id: 'SWE' });
  assert.deepEqual(treeKey(rows, 'SWE/Lund', 'ArrowDown'), { type: 'move', id: 'SWE/Lund' });
  assert.deepEqual(treeKey(rows, 'DNK', 'ArrowRight'), { type: 'toggle', code: 'DNK' });
  assert.deepEqual(treeKey(rows, 'SWE', 'ArrowRight'), { type: 'move', id: 'SWE/Lund' });
  assert.deepEqual(treeKey(rows, 'SWE/Lund', 'ArrowLeft'), { type: 'move', id: 'SWE' });
  assert.deepEqual(treeKey(rows, 'SWE', 'ArrowLeft'), { type: 'toggle', code: 'SWE' });
});

test('WW-A11Y-1: Enter picks an operational point, and other keys are left to the browser', () => {
  assert.deepEqual(treeKey(rows, 'SWE/Lund', 'Enter'), { type: 'pick', row: rows[2] });
  assert.equal(treeKey(rows, 'SWE/Lund', 'Tab'), null);
  assert.equal(treeKey(rows.slice(2), 'SWE/Lund', 'ArrowLeft'), null);
});
