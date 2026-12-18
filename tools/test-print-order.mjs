import assert from 'node:assert/strict';
import printOrder from '../electron/printOrder.js';

const { buildPrintOrder, buildOrientationOrder } = printOrder;

assert.deepEqual(
  buildPrintOrder(3, 2, true, 'simplex'),
  [0, 1, 2, 0, 1, 2],
  'collated simplex copies',
);
assert.deepEqual(
  buildPrintOrder(3, 2, false, 'simplex'),
  [0, 0, 1, 1, 2, 2],
  'uncollated simplex copies',
);
assert.deepEqual(
  buildPrintOrder(3, 2, true, 'longEdge'),
  [0, 1, 2, -1, 0, 1, 2],
  'odd collated duplex copies need a blank before the next copy',
);
assert.deepEqual(
  buildPrintOrder(1, 3, true, 'shortEdge'),
  [0, -1, 0, -1, 0],
  'single-page duplex copies each start on a fresh sheet',
);
assert.deepEqual(
  buildPrintOrder(2, 2, true, 'longEdge'),
  [0, 1, 0, 1],
  'even duplex copies need no blank',
);
assert.deepEqual(
  buildPrintOrder(3, 1, true, 'longEdge'),
  [0, 1, 2],
  'single copy needs no blank',
);
assert.deepEqual(buildPrintOrder(0, 3, true, 'simplex'), []);
assert.deepEqual(buildPrintOrder(3, 2, false, 'longEdge'), [0, 1, 0, 1, 2, -1, 2]);
assert.deepEqual(buildPrintOrder(1, 2, false, 'shortEdge'), [0, -1, 0]);
assert.deepEqual(buildPrintOrder(4, 2, false, 'shortEdge'), [0, 1, 0, 1, 2, 3, 2, 3]);

assert.deepEqual(
  buildOrientationOrder([0, 1, 2, -1, 0, 1, 2], [false, true, false], true),
  [false, true, false, false, false, true, false],
  'blank keeps the previous page orientation, and copies keep source orientation',
);

console.log('All print order checks passed.');
