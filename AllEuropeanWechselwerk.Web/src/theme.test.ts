import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTheme } from './theme.ts';

test('WW-A11Y-5: a stored theme wins over the system setting, anything else follows the system', () => {
  assert.equal(pickTheme('light', true), 'light');
  assert.equal(pickTheme('dark', false), 'dark');
  assert.equal(pickTheme(null, true), 'dark');
  assert.equal(pickTheme('blue', false), 'light');
});
