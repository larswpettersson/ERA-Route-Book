import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.dirname(fileURLToPath(import.meta.url));

test('tokens.css is up to date with tokens.json (run "npm run tokens")', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokens-'));
  try {
    const out = path.join(dir, 'tokens.css');
    execFileSync(process.execPath, [path.resolve(src, '../../scripts/codegen/tokens-to-css.mjs'), 'mode/light', out]);
    assert.equal(fs.readFileSync(path.join(src, 'tokens.css'), 'utf8'), fs.readFileSync(out, 'utf8'));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
