import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { build } from 'esbuild';
import { cleanupReceived } from '../electron/receiveCleanup.js';
import { quoteCart } from '../electron/mobileOrder.js';

const bundle = await build({
  stdin: { contents: [
    "export * from './src/lib/printRecord.js';",
    "export * from './src/lib/printRun.js';",
    "export * from './src/lib/format.js';",
  ].join('\n'), resolveDir: process.cwd() },
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const { recordPrint, recordStackJob, applyPayment, paymentLimit, outstanding, printTotals, printCost, stackPrintState, stackPayState } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const base = { id: 'order', source: 'receive', customer: '昵称', files: [
  { id: 'a', pages: 20 }, { id: 'b', pages: 3 }, { id: 'cover', role: 'cover' },
] };
const item = { id: 'a4', name: '双面', paper: 'A4', color: 'mono', duplex: 'longEdge', unit: '张', price: 1.25 };
const receipt = {
  id: 'job', time: 100, item, fileIds: new Set(['a', 'b']), batchPages: [1, 3], copies: 2,
  amount: 7.5, autoPayment: true, archive: true,
};
const guest = recordPrint(base, receipt);
assert.equal(guest.payment, null, 'phone nickname is not a membership');
assert.equal(guest.stack.payment, 'unpaid');
assert.equal(guest.stack.archived, true);
assert.equal(guest.stack.files[2].printed, undefined);
assert.deepEqual(printTotals(guest.stack), { pages: 8, sheets: 6, estimated: false });
assert.equal(base.files[0].printed, undefined);
const cleaned = { ...guest.stack, files: [] };
assert.equal(stackPrintState(cleaned), 'printed');
assert.equal(stackPayState(cleaned), 'unpaid');
assert.equal(printTotals(cleaned).pages, 8);
assert.equal(stackPayState({ files: [] }), 'none');
const paid = applyPayment(cleaned, 'payment', 7.5, 101);
assert.equal(outstanding(paid), 0);
const added = recordPrint({ ...paid, files: base.files }, { ...receipt, id: 'extra', time: 102,
  item: { ...item, duplex: 'simplex' }, batchPages: [3], amount: 1.1, copies: 1, fileIds: new Set(['b']) });
assert.equal(added.stack.payment, 'unpaid');
assert.equal(outstanding(added.stack), 1.1);
assert.equal(added.stack.output.sheets, 9);
const partlyPaid = applyPayment(added.stack, 'payment', 0.8, 103);
assert.equal(outstanding(partlyPaid), 0.3);
assert.equal(outstanding(applyPayment(partlyPaid, 'refund', 0.05, 104)), 0.35);
assert.equal(outstanding(applyPayment(partlyPaid, 'charge', 1, 105)), 0.3);
assert.equal(paymentLimit(partlyPaid, 'payment'), 0.3);
assert.equal(paymentLimit(partlyPaid, 'refund'), partlyPaid.settledAmount);
assert.equal(paymentLimit(partlyPaid, 'charge'), null);
assert.equal(paymentLimit({ payment: 'paid', frozenAmount: 12 }, 'refund'), 12);
assert.equal(paymentLimit({ payment: 'paid', frozenAmount: 12 }, 'payment'), 0);
assert.equal(paymentLimit(null, 'payment'), null);
assert.equal(outstanding({ payment: 'collected', frozenAmount: 10 }), 0);
const member = recordStackJob({ stacks: [{ ...base, memberLinked: true }], payments: [] }, base.id, receipt);
assert.equal(member.stacks[0].payment, 'paid');
assert.equal(member.payments.length, 1);
assert.equal(member.payments[0].amount, 7.5);
assert.equal(member.payments[0].stackId, base.id);
const previousDebt = recordPrint({ ...base, memberLinked: true, payment: 'unpaid', frozenAmount: 5 }, receipt);
assert.equal(outstanding(previousDebt.stack), 5);
assert.equal(previousDebt.stack.payment, 'unpaid');
for (const unit of ['张', '面', '份']) {
  const pricedItem = { ...item, unit, priceMode: 'volume', tiers: [{ qty: 2, price: 1 }, { qty: 2, price: 0.1 }] };
  const quote = quoteCart({ settings: {}, schemes: [{ items: [pricedItem] }] }, { items: [{ ...item, pages: 5, copies: 3 }] });
  assert.equal(quote.printAmount, printCost([5], pricedItem, 3).amount);
  if (unit === '份') assert.equal(quote.printAmount, 3.75);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-cleanup-test-'));
try {
  const makeFile = (id, patch) => {
    const file = path.join(root, id + '.txt');
    fs.writeFileSync(file, 'sample');
    const { mtimeMs, size } = fs.statSync(file);
    return { id, path: file, source: 'receive', size, mtime: mtimeMs, printed: 1, lastJobId: receipt.id, ...patch };
  };
  const files = [
    makeFile('original'), makeFile('manual', { source: undefined }), makeFile('cover', { role: 'cover' }),
    makeFile('changed', { mtime: 1 }), makeFile('legacy', { mtime: undefined }),
    makeFile('other', { lastJobId: 'old' }), makeFile('blocked'),
  ];
  const task = { id: receipt.id, kind: 'print', stackId: base.id, state: 'done' };
  const state = { stacks: [{ ...base, files }], settings: { deleteAfterScan: true }, tasks: [task] };
  const calls = [];
  const trash = async (p) => {
    calls.push(path.basename(p));
    if (p.endsWith('blocked.txt')) throw new Error('blocked');
  };
  for (const patch of [{ preview: true }, { simulated: true }, { pageRange: '1' }, { state: 'partial' }, { kind: 'impose' }]) {
    await cleanupReceived({ ...state, tasks: [{ ...task, ...patch }] }, task.id, trash);
  }
  const shared = { id: 'copy', archived: true, files: [{ id:'second', path: files[0].path.toUpperCase() }] };
  const sharedState = { ...state, stacks:[{...state.stacks[0],files:[files[0]]},shared] };
  assert.deepEqual(await cleanupReceived(sharedState, task.id, trash), { removed: [], kept: 1 });
  assert.deepEqual(calls, []);
  assert.deepEqual(await cleanupReceived(state, task.id, trash), { removed: ['original'], kept: 3 });
  assert.deepEqual(calls, ['original.txt', 'blocked.txt']);
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log('Print receipts, member payments, reprints, billing units, cleanup and local originals passed.');
