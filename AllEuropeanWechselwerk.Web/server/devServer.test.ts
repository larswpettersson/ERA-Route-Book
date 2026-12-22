import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createDataMiddleware, copyDataFiles } from './devServer.ts';

interface Result { status: number; text: string; next: boolean }

/** Calls the middleware with an in-memory request/response (no sockets). */
function call(mw: ReturnType<typeof createDataMiddleware>, method: string, url: string, body?: string): Promise<Result> {
  return new Promise((resolve) => {
    const req = Object.assign(new PassThrough(), { method, url, headers: {} }) as unknown as IncomingMessage;
    const res = {
      statusCode: 200,
      setHeader() {},
      end(data?: string | Buffer) {
        resolve({ status: res.statusCode, text: data ? data.toString() : '', next: false });
      },
    };
    mw(req, res as unknown as ServerResponse, () => resolve({ status: 0, text: '', next: true }));
    (req as unknown as PassThrough).end(body);
  });
}

test('data middleware serves, stores and protects cache files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'era-data-'));
  fs.writeFileSync(path.join(dir, 'sections.json'), '[{"a":"x","b":"y","km":1}]');
  const mw = createDataMiddleware(dir);
  try {
    const ok = await call(mw, 'GET', '/data/sections.json?t=1');
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ok.text), [{ a: 'x', b: 'y', km: 1 }]);

    assert.equal((await call(mw, 'GET', '/data/missing.json')).status, 404);
    assert.equal((await call(mw, 'GET', '/data/..%2Fsecret.json')).status, 400);
    assert.equal((await call(mw, 'GET', '/other')).next, true);

    assert.equal((await call(mw, 'PUT', '/data/op-coords-NOR.json', '[["u","n","1","2"]]')).status, 204);
    assert.equal(fs.readFileSync(path.join(dir, 'op-coords-NOR.json'), 'utf8'), '[["u","n","1","2"]]');

    assert.equal((await call(mw, 'PUT', '/data/bad.json', 'not json')).status, 400);
    assert.ok(!fs.existsSync(path.join(dir, 'bad.json')));
    assert.equal((await call(mw, 'DELETE', '/data/sections.json')).status, 405);

    const out = path.join(dir, 'dist', 'data');
    assert.equal(copyDataFiles(dir, out), 2);
    assert.ok(fs.existsSync(path.join(out, 'sections.json')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
