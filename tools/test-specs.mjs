import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundled = await build({
  entryPoints: [path.join(root, 'src', 'lib', 'specs.js')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
});
const specs = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const {
  commonRequestedPrint, commonRequestedSpec, fileMatchesItem, findItemForSpec, itemSpecOf,
  normalizePrintOptions, printRequestMatches, printSpecText, requestedPrintOf, requestedSpecOf, specText,
} = specs;

const items = [
  { id: 'a4mono1', paper: 'A4', color: 'mono', duplex: 'simplex' },
  { id: 'a4colorLong', paper: 'A4', color: 'color', duplex: 'longEdge' },
  { id: 'a4colorSimplex', paper: 'A4', color: 'color', duplex: 'simplex' },
  { id: 'a3monoShort', paper: 'A3', color: 'mono', duplex: 'shortEdge' },
];

const image = { id: '1', name: 'photo.jpg', ext: 'jpg', role: 'print', requestedPaper: 'A4', requestedColor: 'color', requestedDuplex: 'longEdge' };
assert.deepEqual(requestedSpecOf(image), { paper: 'A4', color: 'color', duplex: 'simplex' });
assert.equal(fileMatchesItem(image, items[1]), false);
assert.equal(fileMatchesItem(image, items[2]), true);
assert.deepEqual(itemSpecOf(items[3]), { paper: 'A3', color: 'mono', duplex: 'shortEdge' });
assert.equal(findItemForSpec(items, { paper: 'A3', color: 'mono', duplex: 'shortEdge' })?.id, 'a3monoShort');
assert.equal(specText(requestedSpecOf(image)), 'A4 · 彩色 · 单面');

const pdf = { id: '2', name: 'doc.pdf', ext: 'pdf', role: 'print', requestedPaper: 'A4', requestedColor: 'mono', requestedDuplex: 'longEdge' };
const cover = { id: '3', name: 'cover.pdf', ext: 'pdf', role: 'cover', requestedPaper: 'A4', requestedColor: 'mono', requestedDuplex: 'longEdge' };
const manual = { id: '4', name: 'manual.pdf', ext: 'pdf', role: 'print' };

assert.deepEqual(commonRequestedSpec([image, image, cover]), { paper: 'A4', color: 'color', duplex: 'simplex' });
assert.equal(commonRequestedSpec([image, pdf]), null);
assert.equal(commonRequestedSpec([pdf, manual]), null);
assert.equal(commonRequestedSpec([cover]), null);
assert.equal(fileMatchesItem(cover, items[0]), null);
assert.equal(fileMatchesItem(manual, items[0]), null);

assert.deepEqual(normalizePrintOptions(0, false), { copies: 1, collate: true });
assert.deepEqual(normalizePrintOptions(120, false), { copies: 99, collate: false });
assert.deepEqual(normalizePrintOptions('3', false), { copies: 3, collate: false });
assert.deepEqual(requestedPrintOf({ ...pdf, requestedCopies: 3, requestedCollate: false }), { copies: 3, collate: false });
assert.equal(requestedPrintOf({ ...pdf, requestedCopies: 3, requestedCollate: false, role: 'cover' }), null);
assert.equal(requestedPrintOf(manual), null);
const phonePrintA = { ...pdf, requestedCopies: 2, requestedCollate: false };
const phonePrintB = { ...image, requestedCopies: 2, requestedCollate: false };
assert.deepEqual(commonRequestedPrint([phonePrintA, phonePrintB, cover]), { copies: 2, collate: false });
assert.equal(commonRequestedPrint([phonePrintA, { ...phonePrintB, requestedCopies: 3 }]), null);
assert.equal(commonRequestedPrint([phonePrintA, manual]), null);
assert.equal(printRequestMatches({ copies: 2, collate: false }, 2, false), true);
assert.equal(printRequestMatches({ copies: 2, collate: false }, 2, true), false);
assert.equal(printRequestMatches({ copies: 1, collate: false }, 1, true), true);
assert.equal(printSpecText({ copies: 2, collate: false }), '2 份 · 逐页打印');
assert.equal(printSpecText({ copies: 1, collate: false }), '1 份');

console.log('All spec matching checks passed.');
