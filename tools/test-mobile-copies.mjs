import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ReceiveServer, mobilePage } = require('../electron/receiver.js');

const page = mobilePage('abc123', [{ id: 'none', name: '不装订', price: 0, options: [] }]);
assert.match(page, /id="copies"/, 'mobile page has a copies input');
assert.match(page, /id="collateOn"/, 'mobile page has a collated option');
assert.match(page, /id="collateOff"/, 'mobile page has an uncollated option');
assert.match(page, /fd\.append\('copies'/, 'uploads include copies');
assert.match(page, /fd\.append\('collate'/, 'uploads include the collate flag');
assert.match(page, /image:\s*r\.image,\s*copies,\s*collate/, 'quote items include copies and collate');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-mobile-test-'));
let received = null;
const server = new ReceiveServer({
  resolveDir: () => tempDir,
  getBindings: () => [],
  quote: async () => ({ pages: 1, printedPages: 1, amount: 0, items: [] }),
  quoteCart: async () => ({ pages: 0, printedPages: 0, printAmount: 0, total: 0, items: [] }),
  onFiles: async (files, contact, order) => { received = { files, contact, order }; },
});

try {
  await server.start(0);
  const info = server.info();
  const html = await (await fetch(`http://127.0.0.1:${info.port}/r/${info.token}`)).text();
  assert.match(html, /for="copies">打印份数/);
  assert.match(html, /逐份：每一份都从第 1 页打印到最后一页/);

  const form = new FormData();
  form.append('nickname', '测试');
  form.append('phone', '13800138000');
  form.append('paper', 'A4');
  form.append('color', 'mono');
  form.append('duplex', 'longEdge');
  form.append('copies', '3');
  form.append('collate', 'false');
  form.append('role', 'print');
  form.append('file', new Blob(['%PDF-1.4\n'], { type: 'application/pdf' }), 'sample.pdf');

  const response = await fetch(`http://127.0.0.1:${info.port}/api/upload?token=${info.token}`, { method: 'POST', body: form });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(received.contact.copies, 3);
  assert.equal(received.contact.collate, false);
  assert.equal(received.files[0].requestedCopies, 3);
  assert.equal(received.files[0].requestedCollate, false);
} finally {
  await server.stop();
  fs.rmSync(tempDir, { recursive: true, force: true });
}

console.log('All mobile copy checks passed.');
