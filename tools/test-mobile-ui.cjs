// Run npm run build first, then use node_modules/.bin/electron tools/test-mobile-ui.cjs [snapshot-directory].
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const { ReceiveServer } = require('../electron/receiver');
const { quoteCart, createOrder } = require('../electron/mobileOrder');
const { createDefaultState } = require('../electron/defaults');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-test-'));
app.setPath('userData', root);
app.disableHardwareAcceleration();
const state = createDefaultState();
const orders = [];
const access = new (require('../electron/mobileAccess').MobileAccess)(path.join(root,'access.json'));
const receiver = new ReceiveServer({
  access,
  getPricing:()=>state,
  resolveDir: () => root,
  getAreas:()=>[{name:'云栖花园',buildings:['1栋','2栋'],unitMode:'none'},{name:'湖滨新城',buildings:['3栋'],unitMode:'list',units:['东单元','西单元']}],
  getBindings: () => state.settings.bindings,
  quoteCart: (payload) => quoteCart(state, payload),
  quote: (files, contact) => {
    for (const file of files) file.pages = file.ext === 'pdf' ? 5 : 1;
    return createOrder(state, files, contact);
  },
  onFiles: (files, contact, order) => orders.push({ files, contact, order }),
});
const server = http.createServer((req, res) => receiver.handle(req, res));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({
    show: false, useContentSize: true, width: 390, height: 844,
    webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  const wc = win.webContents;
  const errors = [];
  wc.on('console-message', (_, level, msg) => { if (level >= 3) errors.push(msg); });
  const js = (code) => wc.executeJavaScript(code).catch(e=>{console.error(code.slice(0,100));throw e});
  const click = (id) => js('document.getElementById(' + JSON.stringify(id) + ').click()');
  const snap = async (name) => {
    await wc.insertCSS('::-webkit-scrollbar { width: 0; height: 0 }');
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    await delay(180);
    const dims = await js('[document.documentElement.clientWidth, document.documentElement.scrollWidth]');
    assert.equal(dims[1], dims[0], name + ' overflow');
    assert.deepEqual(errors, []);
    if (process.argv[2]) {
      fs.mkdirSync(process.argv[2], { recursive: true });
      await wc.capturePage();
      await delay(150);
      fs.writeFileSync(path.join(process.argv[2], name + '.png'), (await wc.capturePage()).toPNG());
    }
  };
  const origin = 'http://127.0.0.1:' + server.address().port;
  await win.loadURL(origin + '/r/expired');
  await snap('expired');
  const ready = new Promise((resolve) => wc.once('did-finish-load', resolve));
  await js("document.querySelector('#code').value = " + JSON.stringify(receiver.token.toUpperCase()) + "; document.querySelector('button').click()");
  await ready;
  assert.ok(await js("document.getElementById('pick') !== null"));
  assert.match(await js("document.querySelector('.privacy').textContent"), /HTTP 明文/);
  await snap('01-home');
  const home = wc.getURL();
  const other={id:'private',name:'Private scheme',items:state.schemes[0].items.map(i=>({...i,id:'other'+i.id,price:88,name:'SECRET_RATE'}))};
  state.schemes.push(other);state.activeSchemeId=other.id;
  await js('checkConnection()');
  assert.ok(await js("!config.autoQuote && $('priceList').hidden"));
  await win.loadURL(home);
  assert.ok(await js("!config.autoQuote && config.prices===null && !document.documentElement.innerHTML.includes('SECRET_RATE')"));
  state.settings.mobileSchemeId=state.schemes[0].id;
  await win.loadURL(home);
  assert.ok(await js("config.autoQuote && config.prices.length && !document.documentElement.innerHTML.includes('SECRET_RATE')"));
  await js("addFiles([new File(['sample'],'报价.pdf')]);showQuote()");
  assert.ok(await js('quote.total>0 && quote.total<88'));
  await click('closeSheet');await click('next');
  await js("$('customerName').value='测试';submit()");
  const published=orders.pop().order;
  assert.equal(published.schemeId,state.schemes[0].id);
  assert.equal(published.total,await js('quote.total'));
  state.schemes.pop();state.activeSchemeId=state.schemes[0].id;state.settings.mobileSchemeId='';
  for (const list of [false,true]) for (const auto of [false,true]) {
    state.settings.mobilePriceList = list;
    state.settings.mobileAutoQuote = auto;
    await win.loadURL(home);
    assert.equal(await js("!$('priceList').hidden && !!config.prices?.length"),list);
    if (list) {
      await click('priceList');
      assert.match(await js("$('sheetContent').textContent"),/¥/);
      await click('closeSheet');
    }
    await js("addFiles([new File(['test'],'sample.pdf')])");
    await delay(900);
    assert.equal(await js("!!quote && $('price').textContent.includes('¥')"),auto);
    if (!auto) {
      assert.equal(await js("fetch(api('quote'),{method:'POST',body:'{}'}).then(r=>r.status)"),403);
      await click('next');
      await js("$('customerName').value='测试';$('rememberName').checked=true;submit()");
      assert.equal(await js('localStorage.getItem(memoryKey)'), '测试');
      await js("$('rememberName').click()");
      assert.equal(await js("finished && !$('receipt').textContent.includes('¥')"),true);
      assert.ok(orders.pop().order.total>0);
    }
  }
  await win.loadURL(home);
  await js(`
    const doc = new File(['PDF'], '毕业论文（终稿）.pdf', {type:'application/pdf'});
    const img = new File(['text'], '报名材料.docx');
    addFiles([doc, img, doc, new File(['bad'], 'bad.exe')]);
  `);
  assert.equal(await js('cart.length'), 2);
  await js('document.querySelector("[data-value=color]").click()');
  await click('copiesPlus');
  await click('collateOff');
  await js("$('binding').value = 'glue_coated'; updateBinding(); $('bindingOption').value = 'matte';");
  await js("addFiles([new File(['cover'], '封面.pdf')], true)");
  await snap('02-files');
  await js('document.querySelector("[data-edit]").click()');
  await click('down');
  await js('document.querySelector("#single [data-value=mono]").click()');
  await snap('03-edit');
  await click('closeSheet');
  await js('showQuote()');
  if (!(await js("$('sheet').open"))) console.log(await js("$('status').textContent"));
  assert.equal(await js("$('sheet').open"), true);
  await snap('04-price');
  await click('closeSheet');
  await click('copiesPlus');
  assert.equal(await js('quote'), null);
  await click('copiesMinus');
  await click('next');
  await click('uploadBtn');
  assert.equal(orders.length, 0);
  await js("$('customerName').value='小墨'; $('phone').value='13800138000'; $('note').value='请在左侧装订'; message(); window.scrollTo(0,0)");
  await js('showQuote()');
  await click('closeSheet');
  assert.equal(await js("!!document.getElementById('randNick')"),false);
  await click('delivery');
  await js("$('area').value='云栖花园';chooseArea()");
  assert.equal(await js("$('unitField').hidden"),true);
  await click('uploadBtn');
  assert.equal(orders.length,0);
  await js("$('area').value='云栖花园';chooseArea();$('building').value='2栋';$('room').value='0901';$('area').value='湖滨新城';chooseArea()");
  assert.equal(await js("$('room').value+$('building').value"),'');
  assert.equal(await js("$('unitList').hidden"),false);
  await js("$('building').value='3栋';$('unitList').value='东单元';$('unitList').onchange();$('room').value='0802';message();window.scrollTo(0,0)");
  await snap('05-confirm');
  await js('Promise.all([submit(),submit()])');
  assert.equal(orders.length, 1);
  const { contact, files, order } = orders[0];
  assert.equal(contact.name,'小墨');
  assert.equal(contact.delivery.room,'0802');
  assert.equal(await js("$('phone').value+$('room').value"),'');
  assert.equal(contact.note, '请在左侧装订');
  assert.equal(order.binding.price, 24);
  assert.equal(order.collate, false);
  assert.equal(order.copies, 2);
  assert.equal(files[0].requestedColor, 'color');
  assert.equal(files[1].requestedColor, 'mono');
  assert.equal(files[2].role, 'cover');
  assert.equal(await js("$('orderNo').textContent"), order.no);
  await snap('06-receipt');
  for (const width of [320, 375, 430, 768]) {
    win.setContentSize(width, 760);
    await win.loadURL(wc.getURL());
    await snap('home-' + width);
    await js("addFiles([new File(['a'], '一'.repeat(80)+'.pdf'), new File(['b'], 'test.txt')]); syncCopies(3); render()");
    await snap('cart-' + width);
    await click('next');
    await click('delivery');
    await snap('confirm-' + width);
  }
  // Replay the same order through the built renderer with simulated IPC, without opening the installed application.
  const index = path.resolve(__dirname, '../dist/index.html');
  assert.ok(fs.existsSync(index), 'Run npm run build before the UI test');
  const base = require('node:url').pathToFileURL(index).href;
  const desktop = path.join(root, 'desktop.html');
  state.settings.security.onboardingDone = true;
  state.settings.updateCheck = false;
  state.settings.receiveEnabled = true;
  state.settings.deleteAfterScan = true;
  state.settings.autoPayment = true;
  state.settings.pdfDpi = 150;
  state.settings.printerList={pdfCheck:true,defaultName:'test-printer',devices:[{
    name:'test-printer',alias:'测试打印机',enabled:true,papers:['A3','A4'],duplexPapers:['A3','A4'],color:true
  }]};
  for (const item of state.schemes[0].items) item.printer = '__moprint_pdf__';
  const { PDFDocument, rgb } = require('pdf-lib');
  const doc = await PDFDocument.create();
  for (let n = 1; n <= 5; n++) {
    const page = doc.addPage([400, 550]);
    page.drawRectangle({ x: 35, y: 472, width: 55, height: 5, color: rgb(0.95, 0.38, 0.13) });
    page.drawText('MoPrint   /   Sample   ' + n, { x: 35, y: 422, size: 22 });
    for (let i = 0; i < 12; i++) page.drawRectangle({ x: 35, y: 380 - i * 22, width: 310 - (i % 4) * 20, height: 5, color: rgb(.75, .77, .8) });
  }
  const pdf = Buffer.from(await doc.save()).toString('base64');
  const init = { state, version: require('../package.json').version, simulate: true, pendingReceived: orders };
  const stub = `<base href="${base}"><script>
    window.cloudPrint = new Proxy({
      init: async () => (${JSON.stringify(init).replace(/</g, '\\u003c')}),
      window: { isMaximized: async () => false },
      createStackFolder: async ({ name }) => ({ path: 'test-folder/' + name, name }),
      onWatcherFiles: (cb) => { window.addWatched = cb; },
      onQuickSnapshot: (cb) => { window.snapshot = cb; return () => {}; },
      notifyQuickReady: () => window.snapshot({ accent: '#087E70', quick: { customer: '远山设计', copies: 1, amount: 0, count: 0 }, customers: [{name: '远山设计', id: 'test'}] }),
      notifyQuickCustomer: (change) => { window.change = change; },
      onQuickPrinted: (cb) => { window.quickPrinted = cb; },
      listPrinters: async () => [{ name: 'test-printer', displayName: '测试打印机', isDefault: true }],
      printImages: async () => ({ ok: true, printer: 'test-printer', simulated: true }),
      mobileAccess: async () => [{id:'1122334455667788',ip:'127.0.0.1',blocked:false}],
      receiveInfo: async () => ({ running: true, port: 18666, token: 'abcd5678' }),
      pickReceivePem: async (kind) => 'test-' + kind + '.pem',
      validateReceiveTls: async (config) => config.hostname === 'print.example.test' && config.certPath && config.keyPath
        ? { expires: Date.now() + 86400000 } : { error: '域名或文件无效' },
      startReceive: async (port, config) => {
        window.tls = config;
        return { running: true, port, hostname: config.hostname, token: 'abcd5678' };
      },
      diagnoseReceive: async (address) => {
        const interfaces = [{ name: 'WLAN', address: '10.20.30.40' }, { name: '以太网', address: '192.168.1.20' }];
        const selected = address || interfaces[0].address;
        const hostname = window.tls?.enabled ? window.tls.hostname : '';
        return { running: true, localOK: true, address: selected, port: 18666, token: 'abcd5678', interfaces, hostname,
          url: (hostname ? 'https://' + hostname : 'http://' + selected) + ':18666/r/abcd5678' };
      },
      saveState: async (value, cleanupJob) => {
        window.saved = value;
        if (cleanupJob) window.trashCalled = true;
        return { ok: true };
      },
      convertOffice: async () => ({ ok: true, pdfPath: 'mock.pdf' }),
      exportPdf: async (job) => {
        window.pdfJob = { copies: job.copies, collate: job.collate, pages: job.images.length };
        return { ok: true, virtual: true, pdfPath: 'mock.pdf' };
      },
      readFile: async () => ({ok: true, data: Uint8Array.from(atob('${pdf}'), c => c.charCodeAt(0))})
    }, { get: (target, key) => target[key] || (() => {}) });
  </script>`;
  fs.writeFileSync(desktop, fs.readFileSync(index, 'utf8').replace('<head>', '<head>' + stub));
  win.setContentSize(1280, 800);
  await win.loadFile(desktop);
  await delay(650);
  assert.ok(await js('document.body.textContent.includes(' + JSON.stringify(order.no) + ')'), await js('document.body.innerText.slice(0,350)'));
  await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
  await delay(300);
  assert.equal(await js("window.saved.stacks.find(s=>s.source==='receive').delivery.address"),'湖滨新城 3栋 东单元 0802');
  assert.ok(await js("document.querySelector('.phone-order').textContent.includes('请在左侧装订')"));
  assert.equal(await js("document.querySelectorAll('.detail-file.selected').length"), 2);
  assert.equal(await js("document.querySelector('.copies-field input').value"), '2');
  await delay(2400);
  await snap('07-desktop');
  await js("[...document.querySelectorAll('.tool-chip')].find(el=>el.textContent.includes('所选订单页')).click()");
  await delay(650);
  const sheet=await js("document.querySelector('.ticket-preview iframe').srcdoc");
  assert.ok(sheet.includes('湖滨新城 3栋 东单元 0802') && sheet.includes('138****8000') && !sheet.includes('13800138000'));
  await snap('07-delivery-sheet');
  await js("document.querySelector('.label-settings-modal .modal-close').click()");
  await delay(200);
  console.log('Mobile delivery to workbench and masked order sheet passed');
  await js("document.querySelectorAll('.spec-groups button')[1].click()");
  await delay(120);
  assert.equal(await js("document.querySelectorAll('.detail-file.selected').length"), 1);
  assert.equal(await js("document.querySelectorAll('.detail-file.spec-bad').length"), 0);
  assert.equal(await js("document.querySelector('.copies-field input').value"), '2');
  await js(`const rangeField = document.querySelector('input[aria-label=页码范围]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(rangeField, '1，3-4');
    rangeField.dispatchEvent(new Event('input', { bubbles: true }))`);
  await delay(100);
  await js("document.querySelector('.primary-print-btn:not(.plan-print)').click()");
  for (let i = 0; i < 50 && !await js('!!window.pdfJob'); i++) await delay(150);
  if(!await js('!!window.pdfJob')) console.log(await js('document.body.innerText.slice(-400)'));
  assert.deepEqual(await js('window.pdfJob'), { copies: 2, collate: false, pages: 3 });
  await delay(800);
  assert.ok(await js("window.saved.tasks[0].preview && window.saved.tasks[0].state === 'done'"));
  assert.ok(await js("!window.trashCalled && !window.saved.payments.length && window.saved.stacks[0].files.every(f => !f.printed)"));
  // 模拟打印同一选区。自动收款已开启，但只有昵称的手机订单仍是散客。
  await js(`const selector = document.querySelector('.detail-item.active select');
    selector.value = 'test-printer';
    selector.dispatchEvent(new Event('change', { bubbles: true }))`);
  await delay(120);
  await js("document.querySelector('.primary-print-btn:not(.plan-print)').click()");
  for (let i = 0; i < 60 && !await js('!!window.saved.stacks[0].output'); i++) await delay(150);
  assert.deepEqual(await js('window.saved.stacks[0].output'), { pages: 6, sheets: 4, estimated: false });
  assert.ok(await js("!window.trashCalled && !window.saved.payments.length && window.saved.stacks[0].payment === 'unpaid'"));
  await delay(950);
  await js("document.querySelector('.detail-modal .modal-close').click()");
  await delay(150);
  await js("[...document.querySelectorAll('.soft-btn')].find(el => el.textContent.includes('金额统计')).click()");
  await delay(200);
  assert.ok(await js("document.querySelector('.stats-modal').textContent.includes('预计用纸4张')"));
  await js("document.querySelector('.stats-row-action button').click()");
  await delay(500);
  assert.ok(await js("window.saved.payments.length === 1 && window.saved.stacks[0].payment === 'paid'"));
  await js("document.querySelector('.stats-modal .modal-close').click()");
  await delay(150);
  await wc.insertCSS('.overlay, .modal { animation: none !important; }');
  await js("document.querySelector('button[title=手机局域网传文件]').click()");
  await delay(300);
  assert.ok(await js("document.querySelector('.receive-manual').textContent.includes('ABCD5678')"));
  const autoQr = await js("document.querySelector('.receive-qr img').src");
  await delay(850);
  await snap('hotspot');
  await js("const network = document.querySelector('.receive-info select'); network.value='192.168.1.20'; network.dispatchEvent(new Event('change',{bubbles:true}))");
  await delay(300);
  assert.ok(await js("document.querySelector('.receive-manual').textContent.includes('192.168.1.20')"));
  assert.notEqual(await js("document.querySelector('.receive-qr img').src"), autoQr);
  await js("document.querySelector('.receive-info .link-btn').click()");
  await delay(150);
  await js("document.querySelector('.receive-tls [role=switch]').click()");
  await delay(100);
  await js("document.querySelector('.receive-tls .btn-primary').click()");
  await delay(100);
  assert.ok(await js("document.querySelector('.receive-tls').textContent.includes('未应用更改')"));
  await js(`const hostField = document.querySelector('.receive-tls input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(hostField, 'print.example.test');
    hostField.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelectorAll('.receive-tls .btn-ghost').forEach(el => el.click())`);
  await delay(100);
  await js("document.querySelector('.receive-tls .btn-primary').click()");
  await delay(150);
  assert.equal(await js("window.tls?.hostname"), 'print.example.test');
  await snap('tls-settings');
  await js("document.querySelector('.settings-content .receive-mini button').click()");
  await delay(300);
  assert.ok(await js("document.querySelector('.receive-manual').textContent.includes('https://print.example.test:18666')"));
  assert.notEqual(await js("document.querySelector('.receive-qr img').src"), autoQr);
  await snap('tls-qr');
  const press = async (selector) => {
    await js('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await delay(120);
  };
  await press('.overlay .modal-close');
  await press('.quick-customer');
  await js(`const customerField = document.querySelector('.customer-dialog input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(customerField, '远山设计');
    customerField.dispatchEvent(new Event('input', { bubbles: true }))`);
  await delay(150);
  await press('.customer-dialog .btn-primary');
  await press('.customer-dialog .btn-primary');
  assert.ok(await js("document.querySelector('.quick-customer').textContent.includes('远山设计')"));
  await js('window.quickPrinted({ amount: 2.5, count: 1, items: [] })');
  await delay(120);
  assert.ok(await js("document.querySelector('.quick-customer').disabled"));
  await press('.quick-clear');
  assert.ok(await js("document.querySelector('.quick-customer').textContent.includes('散客')"));
  await press('.new-stack-btn');
  assert.equal(await js("document.querySelectorAll('.new-stack-form input')[1].value"), '堆叠1');
  await press('.overlay .btn-primary');
  await press('.stack-card .customer-link');
  await snap('customers');
  await press('.customer-list .customer-choice');
  await delay(450);
  assert.ok(await js("window.saved.stacks[0].customer === '远山设计' && !window.saved.stacks[0].memberLinked"));
  await snap('workspace');
  await press('.stack-card .archive-restore');
  await js("window.addWatched([{id:'watch01',path:'test/order.png',name:'order.png',ext:'png',pages:1}])");
  await delay(500);
  assert.equal(await js("window.saved.stacks[0].title"), '自动整理 1');
  await press('.scope-tabs button:nth-child(2)');
  await js("[...document.querySelectorAll('.archive-row')].find(row=>row.textContent.includes('远山设计')).querySelector('.archive-restore').click()");
  await delay(450);
  assert.ok(await js("window.saved.stacks.some(s => s.customer === '远山设计' && !s.archived && s.title === '堆叠2')"));
  await js("document.querySelectorAll('.stack-card .archive-restore').forEach(b => b.click())");
  await delay(150);
  await press('.scope-tabs button:nth-child(2)');
  // 已收款订单关联退款后，列表应当只要求补回差额。用同一单号核对归档与统计。
  await press('.sidebar .soft-btn[title*=退款]');
  await js(`const fields = document.querySelectorAll('.payment-form select');
    fields[0].value='refund'; fields[0].dispatchEvent(new Event('change', { bubbles: true }));
    fields[1].value=window.saved.stacks.find(s=>s.payment==='paid').id;
    fields[1].dispatchEvent(new Event('change', { bubbles: true }));
    const priceField = document.querySelector('.payment-form input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(priceField, '12.01');
    priceField.dispatchEvent(new Event('input', { bubbles: true }))`);
  await delay(150);
  assert.ok(await js("document.querySelector('.overlay .btn-primary').disabled"));
  await js(`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(priceField, '2.50');
    priceField.dispatchEvent(new Event('input', { bubbles: true }))`);
  await delay(200);
  await press('.overlay .btn-primary');
  await delay(500);
  assert.ok(await js("document.querySelector('.archive-row .collect-due')?.textContent.includes('2.50')"));
  await snap('archive');
  await js("[...document.querySelectorAll('.toolbar .status-tabs button')].find(b=>b.textContent.startsWith('待收款')).click()");
  await delay(180);
  assert.equal(await js("document.querySelectorAll('.archive-row').length"), 1);
  await press('.archive-row .collect-due');
  await delay(500);
  assert.equal(await js("window.saved.payments[0].amount"), 2.5);
  assert.equal(await js("window.saved.payments.length"), 3);
  assert.equal(await js("document.querySelectorAll('.archive-row').length"), 0);
  await press('.status-tabs:not(.scope-tabs) button:first-child');
  assert.equal(await js("document.querySelectorAll('.archive-row').length"), 3);
  await press('.status-tabs:not(.scope-tabs) button:last-child');
  assert.equal(await js("document.querySelectorAll('.archive-row').length"), 1);
  await press('.soft-btn[title*=纸质取件]');
  await snap('pickup');
  assert.ok(await js("document.querySelector('.label-settings-modal').textContent.includes('订单页')"));
  win.setContentSize(420, 640);
  await win.loadURL(require('node:url').pathToFileURL(desktop).href + '?detached=1#quick');
  await delay(700);
  assert.ok(await js("document.querySelector('.quick-window .quick-customer').textContent.includes('远山设计')"));
  assert.equal(await js("document.querySelector('.quick-window').style.getPropertyValue('--accent')"), '#087E70');
  await press('.quick-customer');
  await snap('detached-customer');
  await press('.customer-picker > .customer-choice');
  assert.equal(await js('window.change.selection.customer'), '散客');
  win.destroy();
  console.log('Mobile UI and order flow checks passed.');
}
app.whenReady().then(run).catch((err) => {
  console.error(err);
  process.exitCode = 1;
}).finally(() => {
  server.close();
  app.exit(process.exitCode || 0);
});
app.on('quit', () => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Electron may still hold profile files */ }
});
