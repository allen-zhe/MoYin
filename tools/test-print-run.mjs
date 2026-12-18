import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { PDFDocument } from 'pdf-lib';
import { exportImagesPdf } from '../electron/pdfExport.js';

const bundle = await build({
  stdin: { contents: "export * from './src/lib/printRun.js'; export * from './src/lib/format.js';", resolveDir: process.cwd() },
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const { runBatches, printCost, parsePageRange } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const item = { unit: '张', price: 1.5, duplex: 'longEdge' };
assert.deepEqual(printCost([1, 3], item, 2), { count: 3, amount: 9 });
assert.deepEqual(printCost([4], item, 2), { count: 2, amount: 6 });
assert.equal(printCost([1, 3], { ...item, unit: '面' }, 2).amount, 12);
assert.deepEqual(parsePageRange('9-12', 4), []);
assert.deepEqual(parsePageRange('9999999999-3，1、1', 5), [1, 3, 4, 5]);
assert.throws(() => parsePageRange('1,foo', 3), /页码格式/);
const batches = [1, 0, 3, 2].map((pages, id) => [{ id, name: id + '.pdf', pages }]);
const prepare = async (files) => ({ files, pages: files[0].pages });
const ok = { ok: true };
const run = await runBatches(batches, prepare, async (_, i) => i === 3 ? { ok: false, error: 'offline' } : ok);
assert.deepEqual(run.sent.map((file) => file.id), [0, 2]);
assert.deepEqual(run.pages, [1, 3]);
assert.equal(run.remaining, 2);
assert.match(run.message, /offline/);
const canceled = await runBatches(batches, prepare, async () => ({ canceled: true }));
assert.equal(canceled.canceled, true);
assert.equal(canceled.totalPages, 0);
const empty = await runBatches([batches[1]], prepare, () => assert.fail());
assert.match(empty.error, /没有可打印/);
const merged = await runBatches([batches.flat()], () => ({ pages: 1, files: batches[0] }), () => ok);
assert.equal(merged.sent.length, 1);
assert.equal(merged.remaining, 3);
const interrupted = await runBatches(batches, (files, i) => {
  if (i === 1) throw new Error('bad file');
  return prepare(files);
}, () => ok);
assert.equal(interrupted.totalPages, 1);
assert.match(interrupted.error, /bad file/);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-pdf-'));
try {
  const file = path.join(root, 'preview.pdf');
  const png = 'data:image/png;base64,' + fs.readFileSync('build/i16.png').toString('base64');
  const job = { images: [png, png, png], item, copies: 2, orientations: [false, true, false] };
  const check = async (opts, expected) => {
    const result = await exportImagesPdf(opts, file);
    assert.equal(result.pages, expected.length);
    const doc = await PDFDocument.load(fs.readFileSync(file));
    const pages = doc.getPages().map((p) => !p.node.Contents() ? '-' : p.getWidth() > p.getHeight() ? 'L' : 'P');
    assert.equal(pages.join(''), expected);
  };
  await check(job, 'PLP-PLP');
  await check({ ...job, collate: false }, 'PLPLP-P');
  await check({ ...job, collate: false, item: { ...item, duplex: 'simplex' } }, 'PPLLPP');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log('Print range, per-job sheet billing, partial submission, skipped files, cancel and PDF order passed.');
