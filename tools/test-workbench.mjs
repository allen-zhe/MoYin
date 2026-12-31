import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createStackFolder } from '../electron/stackFolder.js';
import { normalizeState } from '../electron/defaults.js';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/lib/workbench.js'], platform: 'node', format: 'esm', bundle: true, write: false,
});
const { freshWorkbenchFiles, watchTarget, duplicateHints, duplicateIndex, sharedFileCount, planCloseAll, closeAll, undoCloseAll, availableTitle, restoreOrder, canAppendWatch, changeCustomer, customerFields, clearedQuick } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const archived = { id: 'old', title: '堆叠1', archived: true, folder: 'old', frozenAmount: 7, settledAmount: 3 };
const stacks = [archived, { id: 'ac', title: '自动整理 3' }, { title: '项目2' }, { title: '堆叠9999' }];
assert.equal(availableTitle(stacks), '堆叠1');
assert.equal(availableTitle(stacks, '自动整理 1'), '自动整理 1');
stacks.push({ title: '自动整理 1' });
assert.equal(availableTitle(stacks), '堆叠2');
assert.equal(availableTitle(stacks, '自选名称'), '自选名称');
assert.equal(availableTitle(stacks, '自动整理 1'), '自动整理 2');
const restored = restoreOrder(stacks, 'old', 102);
assert.deepEqual(restored[0], { ...archived, title: '堆叠2', archived: false, updatedAt: 102 });
assert.equal(archived.title, '堆叠1');
assert.equal(availableTitle(restored), '堆叠4');
const watch = { source: 'watch', updatedAt: 100, customer: '散客' };
assert.ok(canAppendWatch(watch, 101));
for (const patch of [{ printedAt: 100 }, { archived: true }, { memberLinked: true }, { customer: '临时客户' },
  { files: [{ printed: 1 }] }, { source: 'receive' }]) assert.ok(!canAppendWatch({ ...watch, ...patch }, 101));
assert.ok(!canAppendWatch(watch, 600100));

const legacy = normalizeState({ stacks, counters: { stackSeq: 5000 } });
const person = { id: 'a', name: '一厂', member: false };
const assigned = changeCustomer(legacy, { stackId: 'ac' }, { add: person, selection: customerFields(person) });
assert.equal(assigned.stacks[1].memberLinked, false);
assert.equal(assigned.stacks[1].customer, person.name);
const removed = changeCustomer(assigned, {}, { removeId: person.id });
assert.equal(removed.stacks[1].customer, person.name);
assert.equal(removed.customers.length, 0);
const quick = changeCustomer(removed, { quick: true }, { selection: customerFields({ ...person, member: true }) }).quick;
assert.equal(quick.memberLinked, true);
const reset = clearedQuick({ ...quick, amount: 12, items: [{}], count: 1, copies: 3 });
assert.equal(reset.customer, '散客');
assert.equal(reset.memberLinked, false);
assert.equal(reset.copies, 3);
assert.equal(reset.amount, 0);
assert.deepEqual(reset.items, []);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'moprint-folders-'));
try {
  const first = await createStackFolder(root, '堆叠1');
  await fs.writeFile(path.join(first.path, 'original'), 'safe');
  const folders = await Promise.all([createStackFolder(root, '堆叠1'), createStackFolder(root, '堆叠1')]);
  assert.deepEqual(folders.map((f) => f.name).sort(), ['堆叠1 (2)', '堆叠1 (3)']);
  for (const folder of folders) assert.deepEqual(await fs.readdir(folder.path), []);
  assert.equal(await fs.readFile(path.join(first.path, 'original'), 'utf8'), 'safe');
  await assert.rejects(createStackFolder(root, '..'));
} finally {
  await fs.rm(root, { recursive: true, force: true });
}


{
  const draft = { id:'draft', title:'堆叠1', files:[{ printed:0 }] };
  const phone = { id:'phone', source:'receive', title:'顾客' };
  const paid = { id:'payment', title:'有流水' };
  const partial = { id:'partial', title:'部分打印', files:[{ printed:1 }] };
  const empty = { id:'empty', title:'空白' };
  const input = [draft, phone, paid, partial, empty, archived];
  const plan = planCloseAll({ stacks:input, payments:[{stackId:paid.id}] });
  const batch = { ...plan, time:55 };
  const incoming = {id:'new', title:'堆叠1'};
  const closed = closeAll([...input, incoming], batch);
  assert.deepEqual(closed.map(s=>s.id),['phone','payment','partial','old','new']);
  assert.equal(closed[3],archived);
  assert.equal(closed[4],incoming);
  assert.ok(closed.slice(0,3).every(s=>s.archived));
  assert.equal(closeAll([{...draft, title:'已变更'}],batch).length,1);
  const afterPayment=closed.map(s=>s.id===paid.id ? {...s, payment:'paid', updatedAt:56} : s);
  const merged=undoCloseAll(afterPayment,batch);
  assert.equal(merged.find(s=>s.id===paid.id).payment,'paid');
  assert.equal(merged.find(s=>s.id===paid.id).updatedAt,56);
  assert.equal(merged.find(s=>s.id==='draft').title,'堆叠2');
  assert.equal(merged.find(s=>s.id==='new'),incoming);
  assert.deepEqual(merged.filter(s=>s.archived),[archived]);
  assert.equal(merged.length,7);
}

{
  const f = {id:'first',path:'D:/work/Example.pdf',name:'Example.pdf'};
  const same = {id:'again',path:'d:/WORK/example.PDF',name:'example.PDF'};
  const other = {...same,id:'elsewhere',path:'d:/elsewhere/example.pdf'};
  const a = {id:'a',files:[f]};
  const b = {id:'b',files:[other,same]};
  assert.deepEqual(freshWorkbenchFiles([a],[same,other,other]),[other]);
  assert.deepEqual(freshWorkbenchFiles([], [same,f]),[same]);
  assert.deepEqual(freshWorkbenchFiles([{...a,archived:true}], [same]),[same]);
  assert.equal(sharedFileCount([a,b],[same,other],b.id),1);
  assert.equal(duplicateHints([a,b]).get(a.id),'重复');
  assert.equal(duplicateHints([a,{...b,files:[other]}]).get(b.id),'同名');
  assert.equal(duplicateHints([{...a,archived:true},{...b,files:[same]}]).size,0);
  assert.equal(duplicateHints([b]).get(b.id),'同名','同堆叠同名副本也提示');
  const renamed={id:'copy',name:'renamed.pdf',path:'D:/copy.pdf'};
  const c={id:'c',title:'另一单',files:[renamed]};
  const hashes=new Map([[f.path,'one'],[renamed.path,'one'],[other.path,'two']]);
  const index=duplicateIndex([a,{...b,files:[other]},c],hashes);
  assert.equal(index.hints.get(a.id),'重复');
  assert.equal(index.details(a.id).get(f.id).label,'内容重复');
  assert.match(index.details(a.id).get(f.id).text,/另一单/);
  assert.equal(index.details(b.id).get(other.id).label,'同名待核对');
  assert.equal(duplicateIndex([{...a,files:[f,renamed]}],hashes).details(a.id).get(f.id).same,true);
  assert.equal(duplicateIndex([a,{...c,archived:true}],hashes).hints.size,0);
  const older = {...watch,id:'older',title:'自动整理 1',createdAt:50};
  const newer = {...watch,id:'newer',title:'自动整理 2',createdAt:75};
  assert.equal(watchTarget([newer,older],[],101),newer);
  for (const patch of [{customerId:'named'},{archived:true},{frozenAmount:3},{payment:'paid'},{printedAt:88}]) {
    assert.equal(watchTarget([{...newer,...patch},older],[],101),null);
  }
  assert.equal(watchTarget([newer,older],[{stackId:newer.id}],101),null);
  assert.equal(watchTarget(restoreOrder([{...newer,archived:true}],newer.id,100),[],101),null);
  assert.equal(watchTarget([{...newer,watchAddedAt:1,updatedAt:600001}],[],600002),null);
  const batch = {...planCloseAll({stacks:[newer,archived,older]}),time:150};
  assert.deepEqual(undoCloseAll(closeAll([newer,archived,older],batch),batch),[newer,archived,older]);
}
console.log('Workbench tests passed.');

const home={method:'配送',area:'示例小区',building:'1栋',room:'0802',address:'示例小区 1栋 0802'};
const savedCustomer={...person,delivery:home};
const deliveryState=changeCustomer(legacy,{stackId:'ac'},{add:savedCustomer,selection:{...customerFields(person),delivery:{...home}}});
const edited=changeCustomer(deliveryState,{}, {edit:{...savedCustomer,delivery:{...home,room:'0901'}}});
assert.equal(edited.stacks[1].delivery.room,'0802');
assert.equal(edited.customers[0].delivery.room,'0901');
assert.equal(changeCustomer(edited,{}, {removeId:person.id}).stacks[1].delivery.room,'0802');
assert.equal(changeCustomer(edited,{stackId:'old'},{selection:{delivery:home}}).stacks[0].delivery,undefined);
assert.equal(canAppendWatch({...watch,delivery:home},101),false);
assert.equal(clearedQuick({...quick,delivery:home}).delivery,undefined);
assert.deepEqual(normalizeState({}).settings.deliveryAreas,[]);
const persisted=normalizeState(JSON.parse(JSON.stringify({...deliveryState,settings:{deliveryAreas:[{name:home.area,buildings:['1栋']}]}})));
assert.equal(persisted.settings.deliveryAreas[0].buildings[0],'1栋');
assert.equal(persisted.stacks[1].delivery.room,'0802');
console.log('Delivery isolation, old data, archive, quick reset and persistence passed');

const integration = await build({
  stdin:{contents:"export * from './src/lib/delivery.js';export * from './src/lib/erp.js';",resolveDir:process.cwd()},
  platform:'node',format:'esm',bundle:true,write:false,
});
const {rangeNames,addNames,createErpAdapter,forOrder,orderDraft}=await import('data:text/javascript;base64,'+Buffer.from(integration.outputFiles[0].contents).toString('base64'));
assert.deepEqual(rangeNames('01','03','幢'),['01幢','02幢','03幢']);
assert.deepEqual(addNames(['1单元'],rangeNames('1','3','单元').join('、')),['1单元','2单元','3单元']);
for(const [a,b] of [['','1'],['2','1'],['1','501'],['1.5','2']])assert.equal(rangeNames(a,b,'栋').length,0);
const record={id:'c1',name:'示例客户',member:true,delivery:{...home,phone:'13000000000',note:'仅限本机'}};
const local=orderDraft(record,{delivery:{code:'ABC',note:'旧单信息'}});
assert.equal(local.code,'ABC');
assert.equal(local.note,'');
assert.equal(forOrder({...local,method:'到店自提'}).address,undefined);
const calls=[];
globalThis.window={cloudPrint:{erpRequest:async job=>{calls.push(job);return {ok:true}}}};
assert.ok((await createErpAdapter().upsertCustomer(record)).skipped);
assert.equal(calls.length,0);
const erp=createErpAdapter({erpEnabled:true,erpEndpoint:'https://example.invalid'});
await erp.upsertCustomer(record);
assert.deepEqual(calls[0].body,{id:'c1',name:'示例客户',member:true});
await erp.upsertCustomer(record,{includeContact:true});
assert.equal(calls[1].body.delivery.room,'0802');
assert.equal(calls[1].body.delivery.note,undefined);
assert.equal(calls[1].url,'https://example.invalid/moprint/customers/upsert');
assert.equal((await createErpAdapter({erpEnabled:true,erpEndpoint:'http://example.invalid'}).upsertCustomer(record,{includeContact:true})).ok,false);
assert.equal(calls.length,2);
delete globalThis.window;
console.log('Range, contact privacy, and ERP mock integration passed');

const priceBundle = await build({entryPoints:['src/lib/stackScheme.js'],platform:'node',format:'esm',bundle:true,write:false});
const {repriceStack,schemeLocked,stackScheme}=await import('data:text/javascript;base64,'+Buffer.from(priceBundle.outputFiles[0].contents).toString('base64'));
{
  const standard={id:'a',items:[{id:'1',name:'黑白',paper:'A4',color:'mono',duplex:'simplex',price:1},
    {id:'2',name:'彩色',paper:'A3',color:'color',duplex:'longEdge',price:4}]};
  const bulk={id:'b',items:standard.items.slice().reverse().map(i=>({...i,id:'b'+i.id,price:i.price/2}))};
  const model={activeSchemeId:'a',schemes:[standard,bulk]};
  const source={itemId:'1',files:[{name:'a'},{configId:'2'},{requestedPaper:'A3',requestedColor:'color',requestedDuplex:'longEdge'}],quoteAmount:18};
  const next=repriceStack(source,standard,bulk);
  assert.equal(next.itemId,'b1');
  assert.equal(next.files[1].configId,'b2');
  assert.equal(next.quoteAmount,null);
  assert.equal(stackScheme(model,next),bulk);
  assert.equal(stackScheme(model,source),standard);
  assert.equal(source.files[1].configId,'2');
  assert.throws(()=>repriceStack(source,standard,{items:[bulk.items[1]]}));
  for(const flag of ['printedAt','labelCharged','labelIssued','archived','frozenAmount']){
    assert.ok(schemeLocked({...source,[flag]:1}));
    assert.throws(()=>repriceStack({...source,[flag]:1},standard,bulk));
  }
  console.log('Independent stack rates, reordered file mappings, missing specs and issued-order locks passed');
}
