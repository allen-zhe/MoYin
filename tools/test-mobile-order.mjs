import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { ReceiveServer } from '../electron/receiver.js';
import { createDefaultState, normalizeState } from '../electron/defaults.js';
import { quoteCart, createOrder, mobilePricing } from '../electron/mobileOrder.js';
import { pendingOrders, enqueue, acknowledge } from '../electron/inbox.js';

const bundle = await build({
  stdin: { contents: "export * from './src/lib/receive.js'; export * from './src/lib/format.js';", resolveDir: process.cwd() },
  format: 'esm', bundle: true, write: false,
});
const { addPhoneOrder, matchesSearch, stackPrintState } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-order-'));
// A private desktop scheme must never replace the explicitly published one.
{
  const shop=createDefaultState();
  const retail=shop.schemes[0];
  const other={id:'private',name:'internal',items:retail.items.map(i=>({...i,id:'x'+i.id,price:99}))};
  shop.schemes.push(other);shop.activeSchemeId=other.id;
  const legacy=normalizeState(shop);
  assert.equal(legacy.settings.mobilePriceList,false);
  assert.equal(legacy.settings.mobileAutoQuote,false);
  const server=new ReceiveServer({getPricing:()=>shop});
  assert.equal(server.allowQuote(),false);
  const files=[{id:'test',path:'demo.pdf',name:'demo.pdf',pages:1,requestedPaper:'A4',requestedColor:'mono',requestedDuplex:'simplex'}];
  const receipt=()=>JSON.stringify({order:createOrder(shop,files,{})});
  const privateReceipt=receipt();
  assert.equal(JSON.parse(server.publicReceipt(privateReceipt)).order.total,undefined);
  shop.settings.mobileSchemeId=retail.id;
  assert.equal(mobilePricing(shop).scheme.id,retail.id);
  assert.equal(JSON.parse(server.publicReceipt(privateReceipt)).order.total,undefined);
  const current=receipt();
  const order=JSON.parse(current).order;
  assert.equal(order.total,retail.items[0].price);
  assert.equal(JSON.parse(server.publicReceipt(current)).order.schemeId,undefined);
  const st=addPhoneOrder(shop,files,{},order,'stack').stacks[0];
  assert.equal(st.schemeId,retail.id);
  assert.equal(st.itemId,order.itemId);
  shop.settings.mobileSchemeId='removed';
  assert.equal(server.allowQuote(),false);
  assert.equal(JSON.parse(server.publicReceipt(current)).order.total,undefined);
  console.log('Private pricing, old settings, public rate, stack binding and cached receipts passed');
}
const state = createDefaultState();
const incoming = [];
const receiver = new ReceiveServer({
  resolveDir: () => root,
  getAreas:()=>state.settings.deliveryAreas,
  getBindings: () => state.settings.bindings,
  quote: (files, contact) => {
    for (const file of files) file.pages = file.ext === 'pdf' ? 3 : 1;
    return createOrder(state, files, contact);
  },
  quoteCart: (payload) => quoteCart(state, payload),
  onFiles: (files, contact, order) => {
    const payload = { files, contact, order };
    enqueue(root, payload);
    incoming.push(payload);
  },
});
const binding = { id: 'glue_coated', optionId: 'matte' };
const specs = [
  { paper: 'A4', color: 'mono', duplex: 'longEdge' },
  { paper: 'A3', color: 'color', duplex: 'shortEdge' },
  { paper: 'A4', color: 'color', duplex: 'longEdge' },
  { role: 'cover' },
];
function form(name, selection = specs) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    nickname: name, phone: '13800138000', note: '第一份单独装订', copies: '2', collate: 'false',
    specs: JSON.stringify(selection), binding: JSON.stringify(binding),
  })) data.append(key, value);
  for (const [i, filename] of ['同名.pdf', '同名.pdf', '图片.png', '封面.pdf'].entries()) {
    data.append('file', new Blob([name + i]), filename);
  }
  return data;
}
try {
  const { port, token } = await receiver.start(0);
  const base = 'http://127.0.0.1:' + port;
  const api = (endpoint) => base + '/api/' + endpoint + '?token=' + token;
  const upload = (body, key) => fetch(api('upload'), { method: 'POST', body, headers: { 'x-order-id': key.repeat(32) } });
  const landing = await fetch(base + '/');
  assert.equal(landing.status, 200);
  const entry = await landing.text();
  assert.ok(entry.includes('连接码') && !entry.includes(token));
  assert.equal((await fetch(base + '/api/status?token=expired')).status, 403);
  const result = await fetch(api('quote'), {
    method: 'POST', body: JSON.stringify({
      binding, items: specs.slice(0, 3).map((s, i) => ({ ...s, pages: i === 2 ? 1 : 3, image: i === 2, copies: 2, collate: false })),
    }),
  });
  const preview = await result.json();
  assert.equal(preview.printedPages, 14);
  assert.equal(preview.binding.price, 24);
  assert.equal(preview.total, (3 * 2 + 3 * 8 + 1 * 2) * 2 + 24);
  const [a, b] = await Promise.all([upload(form('小墨'), 'a'), upload(form('小云'), 'b')]);
  assert.equal(a.status, 200, await a.clone().text());
  assert.equal(b.status, 200, await b.clone().text());
  const receipt = await a.json();
  assert.equal(receipt.order.total, preview.total);
  assert.equal(receipt.order.binding.optionName, '覆亚光膜');
  assert.equal(receipt.order.note, '第一份单独装订');
  assert.equal(receipt.files[0].path, undefined);
  assert.equal(incoming.length, 2);
  assert.equal(new Set(incoming.flatMap((p) => p.files.map((f) => f.path))).size, 8);
  for (const { files, contact, order } of incoming) {
    assert.equal(order.amount, preview.total);
    assert.equal(files[2].requestedDuplex, 'simplex');
    assert.equal(files[1].requestedPaper, 'A3');
    assert.equal(files[3].role, 'cover');
    assert.deepEqual(files.map((file) => fs.readFileSync(file.path, 'utf8')), [0, 1, 2, 3].map((i) => contact.nickname + i));
  }
  const replay = await (await upload(form('小墨'), 'a')).json();
  assert.equal(replay.order.no, receipt.order.no);
  assert.equal(incoming.length, 2);
  const before = fs.readdirSync(root);
  const invalid = form('无效', []);
  assert.equal((await upload(invalid, 'c')).status, 400);
  const invalidFile = form('无效文件');
  invalidFile.append('file', new Blob(['bad']), 'bad.bin');
  assert.equal((await upload(invalidFile, 'd')).status, 400);
  assert.deepEqual(fs.readdirSync(root), before);
  let saved = state;
  for (const p of pendingOrders(root)) saved = addPhoneOrder(saved, p.files, p.contact, p.order);
  assert.equal(saved.stacks.length, 2);
  assert.notEqual(saved.stacks[0].customer, saved.stacks[1].customer);
  const stack = saved.stacks[0];
  assert.equal(matchesSearch(stack, stack.receiveOrder.no.toLowerCase()), true);
  assert.equal(addPhoneOrder(saved, stack.files), saved);
  stack.files.filter((f) => f.role !== 'cover').forEach((f) => { f.printed = 2; });
  assert.equal(stackPrintState(stack), 'printed');
  acknowledge(root, [stack]);
  assert.equal(pendingOrders(root).length, 1);
  acknowledge(root, saved.stacks);
  assert.equal(pendingOrders(root).length, 0);
  state.settings.deliveryAreas=[{name:'晴园',buildings:['西栋','北栋'],residents:['秘密住户']},{name:'花园',buildings:['东栋']},{name:'空小区',buildings:[]}];
  state.customers=[{name:'客户隐私',delivery:{room:'私密房号',phone:'13900001234'}}];
  assert.equal((await fetch(base+'/api/areas')).status,403);
  const directory=await (await fetch(api('areas'))).json();
  assert.deepEqual(directory,[{name:'晴园',buildings:['西栋','北栋']},{name:'花园',buildings:['东栋']}]);
  function ship(building='西栋',room='0086'){
    const data=form('配送测试');
    data.set('fulfillment','delivery');data.set('area','晴园');data.set('building',building);
    data.set('unit','甲单元');data.set('room',room);data.set('phone','13911112222');
    return data;
  }
  const badPhone=ship();badPhone.set('phone','invalid');
  for(const data of [badPhone,ship('东栋'),ship('西栋','  '),ship('西栋','1'.repeat(25))]){
    assert.equal((await upload(data,'e')).status,400);
  }
  assert.equal(incoming.length,2);
  const shipped=await upload(ship(),'e');
  assert.equal(shipped.status,200);
  assert.doesNotMatch(await shipped.text(),/甲单元|13911112222|私密房号/);
  const pending=pendingOrders(root)[0];
  const home=addPhoneOrder(saved,pending.files,pending.contact,pending.order).stacks[0];
  assert.equal(home.delivery.address,'晴园 西栋 甲单元 0086');
  assert.equal(home.delivery.phone,'13911112222');
  assert.equal(home.delivery.method,'配送');
  assert.equal(home.title.includes(home.phone),false);
  const second=ship();second.set('fulfillment','pickup');second.set('nickname','自提测试');second.set('phone','13700000000');
  const pickup=await upload(second,'f');
  assert.equal(pickup.status,200);
  assert.deepEqual(incoming.at(-1).contact.delivery,{method:'到店自提'});
  for(const response of [pickup,await fetch(base+'/r/'+token),await fetch(api('areas'))]){
    assert.doesNotMatch(await response.text(),/甲单元|13911112222|配送测试|秘密住户|客户隐私|私密房号|13900001234/);
  }
  state.settings.deliveryAreas=[];
  assert.equal((await upload(ship(),'1')).status,400);
  assert.equal((await upload(ship(),'e')).status,200);
  assert.equal(incoming.length,4);
  state.settings.deliveryAreas=[{name:'晴园',buildings:['西栋'],unitMode:'none'}];
  assert.equal((await upload(ship(),'2')).status,400);
  state.settings.deliveryAreas[0].unitMode='list';
  state.settings.deliveryAreas[0].units=['乙单元'];
  assert.equal((await upload(ship(),'3')).status,400);
  const noUnit=ship();noUnit.set('unit','');noUnit.set('name','测试姓名');noUnit.delete('nickname');
  assert.equal((await upload(noUnit,'4')).status,200);
  assert.equal(incoming.at(-1).contact.name,'测试姓名');
  const self=form('自提');self.set('fulfillment','pickup');self.set('phone','');
  assert.equal((await upload(self,'5')).status,200);
  console.log('Delivery validation, privacy, recovery and pickup isolation passed');
  console.log('Mobile order, pricing, retry, file isolation and recovery checks passed.');
} finally {
  await receiver.stop();
  fs.rmSync(root, { recursive: true, force: true });
}
