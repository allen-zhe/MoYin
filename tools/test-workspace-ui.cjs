// 在隔离的 Electron 窗口渲染生产构建。测试替身不连接打印机、用户数据或网络。
const { app, BrowserWindow } = require('electron');
const { PDFDocument, rgb } = require('pdf-lib');
const { createDefaultState } = require('../electron/defaults');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-workspace-'));
app.setPath('userData', root);
app.disableHardwareAcceleration();
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function sampleDoc(i) {
  const doc = await PDFDocument.create();
  const wide = i === 0 || i === 2 || i === 4;
  const w = wide ? 540 : 350;
  const page = doc.addPage([w, 410]);
  const ink = rgb(.12,.18,.31);
  const blue = rgb(.08,.31,.86);
  const paper = rgb(1,1,1);
  const color = [blue, ink, rgb(.21,.55,.53), rgb(.1,.58,.46), rgb(.97,.39,.13), blue][i];
  const block = (x,y,width,height,fill) => page.drawRectangle({ x,y,width,height,color:fill });
  if (wide) {
    block(0,0,w,410,color);
    page.drawCircle({ x:460, y:100, size:200, color:paper, opacity:.16 });
    for (let n=0;n<15;n++) page.drawEllipse({x:395+n*7,y:55+n*4,xScale:260-n*7,yScale:125+n*5,borderColor:paper,borderWidth:1.6,borderOpacity:.7});
    page.drawText(['Studio / 01','','Field Notes','','FORMA'][i],{x:32,y:292,size:51,color:paper});
    page.drawText('2026   /   PRINT COLLECTION',{x:34,y:262,size:13,color:paper});
    block(34,358,38,5,paper);
  } else {
    page.drawText(i===1?'AGREEMENT':i===3?'SALES REPORT':'PROJECT PLAN',{x:28,y:352,size:22,color});
    block(28,331,292,3,color);
    for(let n=0;n<18;n++) block(28,310-n*15,n%4===3?155:292,4,n%4===0?color:rgb(.77,.8,.85));
    if (i===3) {
      block(28,36,292,196,paper);
      for(let n=0;n<11;n++) block(28+n*26,45,18,40+(n*33)%124,color);
    }
  }
  return Buffer.from(await doc.save()).toString('base64');
}

async function run() {
  const output = process.argv[2] || 'release/check-workspace';
  fs.mkdirSync(output,{recursive:true});
  const state = createDefaultState();
  state.settings.security.onboardingDone = true;
  Object.assign(state.settings,{updateCheck:false,receiveEnabled:true});
  const devices=process.argv.includes('--devices');
  if(devices)state.settings.security.onboardingDone=false;
  const printer = { name:'Studio A4',displayName:'文印室 A4',isDefault:true };
  for (const item of state.schemes[0].items) item.printer=printer.name;
  const names=['品牌视觉提案','采购合同','自然观察手册','季度销售明细','春季展览海报','项目实施计划'];
  const pdf = await Promise.all(names.map((_,i)=>sampleDoc(i)));
  const replacement = await PDFDocument.create();
  replacement.addPage([100,120]);
  replacement.addPage([100,120]);
  pdf.push(Buffer.from(await replacement.save()).toString('base64'));
  const now=Date.now();
  state.stacks = Array.from({length:9},(_,i)=>{
    const printed = i>=3 && i!==5;
    const time=now-i*260000;
    return {id:'s_'+(94012315+i),title:i===0?'品牌设计':i===2?'自动整理 3':'堆叠'+(i+1),
      manual:i!==2,source:i===2?'watch':'manual',customer:['远山设计','散客','林晓','瑞丰商贸','顾一','散客'][i%6],
      archived:i>=6, createdAt:time,updatedAt:time,printedAt:printed?time:0,
      payment:printed?(i===4?'paid':'unpaid'):'none',frozenAmount:printed?12.5:null,
      files:[{id:'f'+i,path:String(i),name:(i>=6?'归档-':'')+names[i%6]+'.pdf',ext:'pdf',pages:1,printed:printed?1:0}]};
  });
  if(process.argv.includes('--drop')){
    state.stacks[0].files.push(
      {...state.stacks[1].files[0],id:'shared'},
      {...state.stacks[2].files[0],id:'same-name',path:'8'},
      {...state.stacks[4].files[0],id:'separate',path:'9',name:'新文件.pdf',printed:0}
    );
    state.stacks[0].files[2].localCopies=3;
    state.stacks[5].files[0].name='更名副本.pdf';
  }
  if(process.argv.includes('--rates')){
    state.stacks[0].files[0].convertError='未找到内置 Office 转换组件';
    state.stacks[0].itemId=state.schemes[0].items[0].id;
    state.stacks[0].files[0].configId=state.schemes[0].items[1].id;
    state.schemes.push({id:'bulk',name:'大客户',items:state.schemes[0].items.map(i=>({...i,id:'bulk'+i.id,price:0.18}))});
  }
  if(process.argv.includes('--tickets')){
    Object.assign(state.settings,{autoLabel:true,labelPaid:true,simulatePrint:false});
    for(const item of state.schemes[0].items) if(item.color==='color') item.printer='Studio Color';
    const first=state.stacks[0];
    first.source='receive';
    first.receiveOrder={note:'测试'};
    first.files=[first.files[0],state.stacks[1].files[0]].map((f,i)=>({...f,id:'sel'+i,
      requestedPaper:'A4',requestedColor:i?'color':'mono',requestedDuplex:'simplex',requestedCopies:i+1}));
  }
  if(process.argv.includes('--layout'))state.stacks[0].files.push({...state.stacks[2].files[0],id:'extra'});
  if(process.argv.includes('--manual')){
    const doc=await PDFDocument.create();
    for(let i=1;i<=5;i++)doc.addPage().drawText(String(i));
    pdf[0]=Buffer.from(await doc.save()).toString('base64');
    state.stacks[0].files[0].pages=5;
    printer.name='Studio A3';
    printer.displayName='后场彩色机';
    printer.capabilities={supportsColor:true,canDuplex:true,papers:[{name:'A4'},{name:'A3'}]};
    state.settings.printerList={defaultName:printer.name,devices:[{name:printer.name,alias:printer.displayName,enabled:true,papers:['A3','A4'],duplexPapers:['A4'],color:true}]};
    for(const i of state.schemes[0].items)i.printer=printer.name;
    Object.assign(state.schemes[0].items[11],{price:1.75,unit:'张',printer:''});
  }
  const index=path.resolve('dist/index.html');
  const preview=path.join(root,'test.html');
  const mock=`<base href="${pathToFileURL(index).href}"><script>
    const fixture = ${JSON.stringify({state,printers:devices?[{...printer,capabilities:{supportsColor:true,canDuplex:true,papers:[{name:'A4'},{name:'A3'}]}},{name:'Back office',displayName:'后场打印机'},{name:'Microsoft Print to PDF'}]:process.argv.includes('--tickets')?[printer,{name:'Studio Color',displayName:'Studio Color'}]:[printer],version:require('../package.json').version,simulate:!process.argv.includes('--tickets')})};
    const files=${JSON.stringify(pdf)};
    let nextId = 0;
    const reused = i => ({...fixture.state.stacks[i].files[0], id:'again'+(++nextId), printed:0});
    window.replacePdf = (i) => {
      files[i%6] = files[6];
      fixture.state.stacks[i].files[0] = {...fixture.state.stacks[i].files[0],mtime:12345,pages:null};
      window.watchFiles([i]);
    };
    if(location.search==='?archive') Object.assign(fixture.state.settings,{labelOrder:'last',autoArchive:true});
    if(location.search==='?restored')fixture.state=JSON.parse(sessionStorage.getItem('device-test'));
    if(location.search==='?legacy'){
      fixture.state.settings.security.onboardingDone=true;
      delete fixture.state.settings.printerList;
      fixture.printers.push(...['Studio (FAX)','OneNote (Desktop)','Office Network','Xerox'].map(name=>({name,displayName:name})));
    }
    window.sent=[];
    window.cloudPrint = new Proxy({
      createLayout:async job=>{
        window.created=job;
        return {id:'generated',path:'3',name:'output.pdf',ext:'pdf',pages:job.pages,size:job.bytes.length};
      },
      printImages:async j=>{if(j.manualSide){window.lastRoute=[j.pageSize,j.color,j.deviceName];window.sent.push([j.manualSide,j.copies,j.duplex,j.pdfPages?.length]);return {ok:true,printer:j.deviceName}}window.sent.push([j.deviceName,j.copies,j.color]);return {ok:true,printer:j.deviceName}},
      printHtml:async j=>{window.sent.push([j.deviceName,j.copies,j.color,j.html.includes('采购合同')]);return {ok:true,printer:j.deviceName}},
      hashFiles:async paths=>paths.map(p=>p==='5'?'0':p),
      discoverWatchFolders:async()=>[{label:'微信 · 4.x',dir:'D:/demo/xwechat_files/user/msg/file'},{label:'QQ · NT',dir:'E:/demo/nt_qq/nt_data/File'}],
      pickFolder:async opts=>opts.multi?['D:/demo/xwechat_files','D:/demo/xwechat_files/user','E:/print','E:/work']:null,
      startWatch:async dirs=>{window.monitored=dirs;dirs.forEach(dir=>window.reportWatch({dir,message:'监听中'}))},
      stopWatch:async()=>{window.monitored=[]},
      onWatchStatus:fn=>{window.reportWatch=fn;return ()=>{}},
      onWatcherFiles:fn=>{window.watchFiles=ids=>fn(ids.map(reused));return ()=>{}},
      pickFiles:async()=>[window.pickPath || '4'],statFiles:async paths=>paths.map(p=>reused(Number(p))),
      init:async()=>fixture,window:{isMaximized:async()=>false},saveState:async(value,job,immediate)=>{window.saved=value;if(immediate)window.persisted=value;return {ok:true}},
      listPrinters:async()=>fixture.printers,receiveInfo:async()=>({running:true}),
      readFile:async(id)=>({ok:true,data:Uint8Array.from(atob(files[Number(id)%6]),c=>c.charCodeAt(0))})
    },{get:(target,key)=>target[key]||(()=>{})});
  </script>`;
  fs.writeFileSync(preview,fs.readFileSync(index,'utf8').replace('<head>','<head>'+mock));
  const win=new BrowserWindow({show:false,width:1440,height:940,useContentSize:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
  const wc=win.webContents;
  const js=code=>wc.executeJavaScript(code).catch(err=>{console.error(code.slice(0,160));throw err});
  const errors=[];
  wc.on('console-message',(_,level,msg)=>{if(level>=3)errors.push(msg)});
  const click=async(sel)=>{await js('document.querySelector('+JSON.stringify(sel)+').click()');await delay(90)};
  const snap=async(name)=>{
    await delay(300);
    assert.deepEqual(errors,[]);
    const overflow=await js(`[...document.querySelectorAll('.main-content,.workspace,.sidebar,.stack-card,.toolbar,.quick-panel,.status-tabs,.quick-slot')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)`);
    assert.deepEqual(overflow,[],name);
    await wc.capturePage();
    await delay(180);
    fs.writeFileSync(path.join(output,name+'.png'),(await wc.capturePage()).toPNG());
  };
  await win.loadFile(preview);
  for(let i=0;i<60&&!await js("document.querySelectorAll('.stack-preview img').length===6");i++)await delay(100);
  await wc.insertCSS('* { transition-duration:0s !important; }');
  if(process.argv.includes('--drop')){
    await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await delay(350);
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.duplicate-note b'),e=>e.textContent)"),['内容重复','路径重复','同名待核对']);
    await click('.detail-file:nth-child(3)');
    await click('.detail-file:nth-child(4)');
    await snap('duplicates');
    async function drop(i,j){
      await js("window.dt=new DataTransfer();window.sendDrag=(el,name)=>el.dispatchEvent(new DragEvent(name,{bubbles:true,cancelable:true,dataTransfer:window.dt}));window.from=document.querySelectorAll('.detail-file')["+i+"];window.to=document.querySelectorAll('.detail-item')["+j+"];window.sendDrag(window.from,'dragstart');window.sendDrag(window.to,'dragover')");
      await delay(150);
      assert.ok(await js("!!document.querySelector('.print-target-note')"));
      if(i===0)await snap('drag-print');
      await js("window.sendDrag(window.to,'drop');window.sendDrag(window.from,'dragend')");
      await delay(1900);
    }
    await drop(0,1);
    assert.deepEqual(await js("window.saved.tasks[0].files"),['品牌视觉提案.pdf','采购合同.pdf']);
    assert.equal(await js("window.saved.tasks[0].itemName"),state.schemes[0].items[1].name);
    assert.equal(await js("window.saved.tasks[0].state"),'done');
    await drop(3,0);
    assert.deepEqual(await js("window.saved.tasks[0].files"),['新文件.pdf']);
    assert.equal(await js("window.saved.tasks[0].state"),'done');
    assert.equal(await js("window.saved.tasks.length"),2);
    await drop(2,1);
    assert.ok(await js("document.querySelector('.spec-warning-list').textContent.includes('3 份')"));
    assert.equal(await js("window.saved.tasks.length"),2);
    await js("[...document.querySelectorAll('button')].find(b=>b.textContent==='返回修改').click()");
    await delay(150);
    assert.equal(await js("window.saved.tasks.length"),2);
    await drop(2,1);
    await js("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('忽略并继续打印')).click()");
    await delay(1800);
    assert.deepEqual(await js("window.saved.tasks[0].files"),['自然观察手册.pdf']);
    assert.equal(await js("window.saved.tasks[0].itemName"),state.schemes[0].items[1].name);
    assert.equal(await js("window.saved.tasks.length"),3);
    assert.deepEqual(errors,[]);
    console.log('Duplicate badges, selected drop, unselected drop and target rate passed');
    return;
  }
  if(process.argv.includes('--rates')){
    const press=async label=>{
      await js("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==="+JSON.stringify(label)+").click()");
      await delay(300);
    };
    async function field(sel,value){
      await js("(()=>{const el=document.querySelector("+JSON.stringify(sel)+");Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,"+JSON.stringify(value)+");el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})()");
      await delay(100);
    }
    const entry=(label,v)=>field('.password-gate input[aria-label="'+label+'"]',v);
    const card='[data-stack-id="s_94012315"] .stack-rate-select';
    await press('设置');await press('打开价格表');
    assert.ok(await js("!document.querySelector('.price-cell').readOnly"));
    await click('.print-settings-modal .btn-primary');
    assert.ok(await js("document.querySelector('.confirm-message').innerText.includes('自动报价')"));

    if(await js("!!document.querySelector('.confirm-message')"))await js("document.querySelector('.confirm-message').closest('.modal').querySelector('.modal-close').click()");
    await delay(120);
    await field('.price-cell','3.5');
    await delay(350);
    assert.equal(await js('saved.schemes[0].items[0].price'),3.5);
    await click('.print-settings-modal .modal-close');
    await press('设置');await press('设置密码');
    await entry('新老板密码','987654');await entry('确认老板密码','987654');
    await field('[list=owner-questions]','测试问题');await entry('答案','测试答案');await entry('员工密码（可选）','1234');
    await press('保存');await click('.app-settings-modal .modal-close');
    await press('设置');await click('.settings-nav button:nth-child(6)');
    assert.ok(await js("document.querySelector('[aria-label=手机自动报价]').disabled"));
    await snap('mobile-choice');
    await field('[aria-label=手机公开方案]','default');await entry('老板密码','5678x');await press('确认');
    assert.ok(await js("!!document.querySelector('.password-error')"));
    await entry('老板密码','987654');await press('确认');
    await click('[aria-label=手机自动报价]');await delay(350);
    assert.equal(await js('saved.settings.mobileSchemeId'),'default');
    assert.equal(await js('saved.settings.mobileAutoQuote'),true);
    assert.equal(await js('saved.settings.mobilePriceList'),false);
    await click('.app-settings-modal .modal-close');
    await snap('rate-cards');
    assert.ok(await js("document.querySelector('.stack-card-head h3').clientWidth>72"));
    await field(card,'bulk');await entry('员工或老板密码','1234');await press('确认');await delay(400);
    assert.equal(await js('saved.stacks[0].schemeId'),'bulk');
    assert.ok(await js("saved.stacks[0].files[0].configId.startsWith('bulk')"));
    assert.equal(await js('saved.stacks[1].schemeId'),'default');
    assert.equal(await js('saved.activeSchemeId'),'default');
    await press('设置');await press('打开价格表');await entry('老板密码','1234');await press('确认');
    assert.ok(await js("!!document.querySelector('.password-error')&&!document.querySelector('.price-cell')"));
    await press('忘记密码');await entry('找回答案','测试答案');await entry('新老板密码','5678');await entry('确认老板密码','5678');await press('重置密码');
    assert.ok(await js("!!document.querySelector('.price-cell')"));
    await click('.print-settings-modal .modal-close');
    await press('设置');await press('打开价格表');await entry('老板密码','5678');await press('确认');
    await click('.print-settings-modal .modal-close');
    await js("document.querySelector('[data-stack-id=s_94012315]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await delay(300);
    assert.equal(await js("document.querySelector('.detail-head [aria-label=价格方案]').value"),'bulk');
    assert.ok(await js("document.querySelector('.detail-modal .error-version').textContent.includes('"+require('../package.json').version+"')"));
    await field('.detail-head [aria-label=价格方案]','default');await entry('员工或老板密码','1234');await press('确认');
    assert.equal(await js("document.querySelector('.detail-head [aria-label=价格方案]').value"),'default');
    await delay(700);await snap('rates');
    await js("document.querySelector('.detail-head button:last-child').click()");
    await delay(300);
    await press('设置');await press('修改 / 关闭');await entry('原老板密码','5678');
    await click('.password-gate [type=checkbox]');await press('保存');await click('.app-settings-modal .modal-close');
    await field(card,'bulk');await delay(400);
    assert.equal(await js('saved.stacks[0].schemeId'),'bulk');
    assert.ok(await js("!document.querySelector('.password-gate')"));
    await press('设置');await press('打开价格表');
    assert.ok(await js("!!document.querySelector('.password-gate') && !document.querySelector('.price-cell')"));
    await entry('老板密码','5678');await press('确认');
    await click('.print-settings-modal .btn-primary');await press('继续新建并关闭报价');await delay(450);
    assert.equal(await js('saved.schemes.length'),3);
    assert.equal(await js('saved.settings.mobileAutoQuote'),false);
    assert.equal(await js('saved.settings.mobilePriceList'),false);
    assert.equal(await js('saved.settings.mobileSchemeId'),'');
    console.log('Open pricing, custom recovery, employee isolation, owner re-lock, card and detail schemes passed');
    win.destroy();return;
  }
  if(devices){
    await click('.modal-close');
    await snap('initial');
    const toggle = '.pm-fields .toggle';
    const initial = await js("document.querySelector('.pm-fields .toggle').ariaChecked === 'true'");
    for (const enabled of [!initial, initial]) {
      await click(toggle);
      await delay(250);
      const geometry = await js(`(() => {
        const button = document.querySelector('.pm-fields .toggle');
        const track = button.querySelector('.toggle-track').getBoundingClientRect();
        const knob = button.querySelector('.toggle-knob').getBoundingClientRect();
        return [button.ariaChecked, track.width, track.height, knob.top-track.top,
          track.bottom-knob.bottom, button.ariaChecked === 'true' ? track.right-knob.right : knob.left-track.left];
      })()`);
      assert.deepEqual(geometry, [String(enabled), 46, 25, 3, 3, 3]);
    }
    assert.equal(await js("document.querySelectorAll('.pm-device').length"),3);
    await js("const field=document.querySelector('.pm-alias');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'前台黑白机');field.dispatchEvent(new Event('input',{bubbles:true}))");
    await click('.pm-papers button:nth-child(2)');
    await click('.pm-papers button:nth-child(3)');
    await click('.pm-papers button:nth-child(4)');
    await click('.pm-duplex button:nth-child(2)');
    await click('.pm-duplex button:nth-child(2)');
    await click('.pm-options button');
    await click('.pm-row:nth-of-type(2) input');
    await click('.pm-row:nth-of-type(1) .pm-device');
    await snap('custom');
    await click('.pm-save');
    await delay(650);
    const list=await js('window.persisted.settings.printerList');
    await js("sessionStorage.setItem('device-test', JSON.stringify(window.persisted))");
    await win.loadFile(preview,{search:'?restored'});
    await delay(950);
    assert.equal(list.devices[0].alias,'前台黑白机');
    assert.deepEqual(list.devices[0].papers,['A4','A5','B5']);
    assert.deepEqual(list.devices[0].duplexPapers,['A4']);
    assert.equal(list.devices[1].enabled,false);
    assert.equal(list.devices[0].color,false);
    assert.equal(list.devices[2].enabled,false);
    assert.ok(await js("document.querySelector('.quick-panel').textContent.includes('前台黑白机')"));
    await js("[...document.querySelectorAll('.sidebar button')].find(b=>b.textContent==='打印机管理').click()");
    await delay(220);
    assert.equal(await js("document.querySelector('.pm-alias').value"),'前台黑白机');
    assert.deepEqual(errors,[]);
    await click('.pm-save');
    const checkOptions=async sel=>{
      const names=await js("Array.from(document.querySelector("+JSON.stringify(sel)+").options).filter(o=>o.value&&!o.hidden).map(o=>o.textContent)");
      assert.deepEqual(names,['前台黑白机']);
    };
    await js("document.querySelector('.quick-slot').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))");
    await delay(350);
    await checkOptions('.printer-cell');
    await click('.modal-close');
    await js("[...document.querySelectorAll('.sidebar button')].find(b=>b.textContent==='订单页与标签').click()");
    await delay(250);
    await checkOptions('.label-device');
    await click('.modal-close');
    await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await delay(320);
    await checkOptions('.detail-printer-select');
    await win.loadFile(preview,{search:'?legacy'});
    await delay(1000);
    await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await delay(350);
    const options=await js("Array.from(document.querySelectorAll('.detail-printer-select')).map(el=>Array.from(el.options).filter(o=>o.value&&!o.hidden).map(o=>o.textContent))");
    assert.equal(options.length,12);
    for(const [index,names] of options.entries()){
      const duplex=state.schemes[0].items[index].duplex;
      assert.deepEqual(names,duplex==='simplex'?['文印室 A4']:state.schemes[0].items[index].paper==='A4'?['文印室 A4','文印室 A4（手动双面）']:['文印室 A4（手动双面）']);
    }
    assert.deepEqual(errors,[]);
    console.log('Restored and legacy printer selectors passed');
    console.log('First launch, printer profile, paper selection and alias passed');
    win.destroy();
    return;
  }
  if(process.argv.includes('--manual')){
    await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await delay(300);
    await click('.detail-modal [aria-label="增加份数"]');
    assert.ok(await js("document.querySelectorAll('.detail-printer-select')[3].textContent.includes('（手动双面）')"));
    await click('.manual-open');
    await snap('manual');
    await click('.manual-start');
    for(let i=0;i<60&&!await js("!!document.querySelector('.manual-turn')");i++)await delay(100);
    await delay(450);
    assert.ok(await js("!!document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('.manual-turn')"));
    await snap('turn');
    assert.deepEqual(await js('window.sent'),[['front',2,'simplex',5]]);
    await click('.manual-turn button:last-child');
    await delay(700);
    assert.equal(await js('window.saved.stacks[0].files[0].printed'),0);
    await js("const sel=document.querySelectorAll('.detail-printer-select')[11];sel.value='Studio A3';sel.dispatchEvent(new Event('change',{bubbles:true}))");
    await delay(450);
    assert.ok(await js("document.querySelectorAll('.detail-printer-select')[11].selectedOptions[0].textContent.includes('手动双面')"));
    await delay(3200);
    await snap('a3-route');
    await click('.manual-open');
    await snap('a3-price');
    assert.ok(await js("document.querySelector('.manual-fields').textContent.includes('10.50')"));
    await click('.manual-dialog .modal-close');
    await click('.detail-print-controls .primary-print-btn');
    await delay(400);
    await click('.manual-turn button:nth-of-type(2)');
    await delay(1400);
    assert.deepEqual(await js('window.sent.slice(1)'),[['front',2,'simplex',5],['reverse',2,'simplex',5]]);
    assert.equal(await js('window.saved.stacks[0].files[0].printed'),2);
    assert.equal(await js('window.saved.stacks[0].frozenAmount'),10.5);
    assert.deepEqual(await js('window.lastRoute'),['A3',true,'Studio A3']);
    assert.equal(await js('window.saved.schemes[0].items[11].manualDuplex'),true);
    assert.deepEqual(errors,[]);
    console.log('Manual duplex pause, stop, reverse and billing passed');
    win.destroy();return;
  }
  if(process.argv.includes('--layout')){
    await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await delay(400);
    await js("[...document.querySelectorAll('.tool-chip')].find(b=>b.textContent.includes('文件拼版')).click()");
    const ready=async()=>{
      for(let i=0;i<60;i++){
        if(await js("!!document.querySelector('.imposition-page-stage img')"))return;
        await delay(100);
      }
      throw Error(await js("document.querySelector('.imposition-page-stage')?.textContent")+errors);
    };
    await ready();
    await snap('split');
    await click('.imposition-mode:nth-child(5)');
    await ready();
    await snap('booklet-warning');
    assert.equal(await js("document.querySelector('.create-layout').disabled"),true);
    await click('.imposition-options .manual-note input');
    assert.equal(await js("document.querySelector('.create-layout').disabled"),false);
    await click('.imposition-mode:first-child');
    await ready();
    assert.ok(await js("document.querySelector('.imposition-pager').textContent.includes('/ 4')"));
    await click('.imposition-mode:nth-child(2)');
    await ready();
    await snap('invoice');
    await click('.create-layout');
    await delay(700);
    assert.deepEqual(await js('[window.created.pages,window.saved.stacks.length,window.saved.stacks[0].files[0].id,window.saved.stacks[1].files.length,window.sent.length]'),[1,10,'generated',2,0]);
    assert.deepEqual(errors,[]);
    console.log('Split, pair, independent stack and original preservation passed');
    win.destroy();return;
  }
  await snap('workbench');
  if(process.argv.includes('--delivery')){
    const press=async text=>{
      await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="+JSON.stringify(text)+").click()");
      await delay(110);
    };
    const enter=async (selector,value)=>{
      await js("(()=>{const el=document.querySelector("+JSON.stringify(selector)+");Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,"+JSON.stringify(value)+");el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})()");
      await delay(80);
    };
    const fill=(name,value)=>enter('.customer-dialog [aria-label="'+name+'"]',value);
    await press('客户与配送');
    await press('小区管理');
    for(const name of ['云栖花园','湖滨新城']){
      await enter('.area-manager input',name);
      await press('添加小区');
      await enter('.area-manager .manual-names','1栋、2栋，1栋');
      await press('添加楼栋');
      assert.equal(await js("document.querySelectorAll('.area-chips button').length"),2);
    }
    await enter('[aria-label="第二级地址"]','free');
    await enter('[aria-label="管理小区"]','云栖花园');
    await enter('[aria-label="第二级地址"]','free');
    await enter('[aria-label="楼栋起始编号"]','1');
    await enter('[aria-label="楼栋结束编号"]','12');
    await press('批量添加');
    assert.equal(await js("document.querySelectorAll('.area-chips button').length"),12);
    await enter('[aria-label="第二级地址"]','list');
    await enter('[aria-label="单元结束编号"]','3');
    await click('.number-list:last-of-type button');
    assert.equal(await js("document.querySelectorAll('.number-list:last-of-type .area-chips button').length"),3);
    await snap('areas');
    await enter('[aria-label="第二级地址"]','free');
    await press('客户档案');
    await press('新增客户');
    await fill('客户名称','示例顾客');
    await press('配送');
    await fill('联系电话','13800000000');
    await fill('小区','云栖花园');
    await fill('楼栋','2栋');
    await fill('单元','东单元');
    await fill('房号','0802');
    await snap('profile');
    await press('保存档案');
    await click('.customer-dialog .modal-close');
    await click('.delivery-chip');
    assert.ok(!await js("document.querySelector('.customer-dialog').textContent.includes('小区管理')"));
    const customerId=await js("document.querySelector('[aria-label=本单客户] option:last-child').value");
    await fill('本单客户',customerId);
    await snap('matched');
    await press('保存本单');
    await snap('selected');
    const first="document.querySelector('.stack-card .delivery-chip')";
    assert.match(await js(first+'.textContent'),/云栖花园 2栋 东单元 0802/);
    await click('.delivery-chip');
    await fill('小区','湖滨新城');
    assert.deepEqual(await js("[...document.querySelectorAll('.address-fields select,.address-fields input')].map(x=>x.value).slice(1,5)"),['湖滨新城','','','']);
    assert.ok(await js("document.querySelector('.customer-dialog .btn-primary').disabled"));
    await fill('楼栋','1栋');await fill('房号','1201');
    await press('保存本单');
    await delay(550);
    assert.match(await js(first+'.textContent'),/湖滨新城 1栋 1201/);
    assert.equal(await js("window.saved.customers[0].delivery.room"),'0802');
    await click('.delivery-chip');
    await press('到店自提');
    await press('保存本单');
    await delay(550);
    assert.ok(!await js("window.saved.stacks.find(s=>s.customerId).delivery.address"));
    await click('.delivery-chip');
    await press('配送');
    assert.equal(await js("document.querySelector('.customer-dialog [aria-label=房号]').value"),'0802');
    await press('使用客户常用地址');
    await snap('restore-address');
    await press('保存本单');
    await enter('input[aria-label="搜索"]','0802');
    await delay(350);
    assert.equal(await js("document.querySelectorAll('.stack-card').length"),1);
    await enter('input[aria-label="搜索"]','');
    await click('.delivery-filter button');
    await press('云栖花园');
    assert.equal(await js("document.querySelectorAll('.stack-card').length"),1);
    assert.equal(await js("document.querySelector('.status-tabs em').textContent"),'1');
    await click('.stack-actions .customer-link');
    await click('.customer-picker > .customer-choice');
    await press('取消');
    await click('.customer-dialog .modal-close');
    assert.match(await js(first+'.textContent'),/云栖花园/);
    await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await delay(500);
    await js("[...document.querySelectorAll('.tool-chip')].find(b=>b.textContent.includes('所选订单页')).click()");
    await delay(1200);
    await snap('address-ticket');
    const content=await js("document.querySelector('.ticket-preview iframe').srcdoc");
    assert.ok(content.includes('云栖花园 2栋 东单元 0802') && content.includes('138****0000') && !content.includes('13800000000'));
    await click('.label-settings-modal .modal-close');
    await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await delay(500);
    await click('.delivery-filter button');
    await press('到店自提');
    assert.equal(await js("document.querySelectorAll('.stack-card').length"),5);
    console.log('Delivery profiles, area changes, pickup, restore and search passed');
    win.destroy();return;
  }
  if(process.argv.includes('--tickets')){
    await js("[...document.querySelectorAll('button')].find(b=>b.textContent==='订单页与标签').click()");
    await snap('settings-ticket');
    await click('.sheet-color button:last-child');
    assert.match(await js("document.querySelector('.ticket-controls [role=status]').textContent"),/彩色单面.*2.00/);
    await click('.sheet-color button:first-child');
    await delay(350);
    const point=await js(`(()=>{
      const frame=document.querySelector('.ticket-preview iframe');
      const r=frame.getBoundingClientRect(), k=r.width/frame.offsetWidth;
      const b=frame.contentDocument.querySelector('[data-part=footer]').getBoundingClientRect();
      window.guideTargets=[r.left+r.width*.04+k*b.width/2,r.right-r.width*.04-k*b.width/2,r.left+r.width/2].map(Math.round);
      frame.contentDocument.addEventListener('pointerdown',e=>window.dragId=e.pointerId);
      return {x:Math.round(r.left+k*(b.left+b.width/2)),y:Math.round(r.top+k*(b.top+b.height/2))};
    })()`);
    wc.sendInputEvent({type:'mouseMove',...point});
    await delay(150);
    wc.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});
    await delay(80);
    const guideDoc="document.querySelector('.ticket-preview iframe').contentDocument";
    for(const [i,x] of (await js("window.guideTargets")).entries()){
      wc.sendInputEvent({type:'mouseMove',x:x+3,y:point.y+37,modifiers:['leftButton']});
      await wc.capturePage();
      await delay(500);
      const delta=await js(`(()=>{
        const doc=${guideDoc}, b=doc.querySelector('[data-part=footer]').getBoundingClientRect();
        const w=doc.body.getBoundingClientRect().width;
        return [b.left-w*.04,b.right-w*.96,(b.left+b.right-w)/2][${i}];
      })()`);
      assert.deepEqual(errors,[]);
      assert.ok(Math.abs(delta)<.15,'guide '+i+' offset '+delta);
    }
    await snap('guides');
    // 隐藏窗口下 sendInputEvent 的鼠标修饰键不稳定，显式发送带 Alt 的指针事件。
    await js(`(()=>{
      const doc=${guideDoc};
      const b=doc.querySelector('[data-moving]').getBoundingClientRect();
      doc.dispatchEvent(new PointerEvent('pointermove',{pointerId:window.dragId,altKey:true,
        clientX:b.left+b.width/2-4,clientY:b.top+b.height/2}));
    })()`);
    assert.ok(await js(guideDoc+".querySelector('.alignment-guides').hidden"));
    assert.ok(await js("Math.abs(parseFloat("+guideDoc+".querySelector('[data-moving]').style.translate))>.5"));
    wc.sendInputEvent({type:'mouseMove',x:point.x+2,y:point.y+37,modifiers:['leftButton']});
    await wc.capturePage();
    await delay(500);
    wc.sendInputEvent({type:'mouseUp',x:point.x,y:point.y+37,button:'left',clickCount:1});
    await delay(500);
    assert.ok(await js("!"+guideDoc+".querySelector('.alignment-guides')"));
    assert.ok(await js("window.saved.settings.labelOffsets['sheet-210x297'].footer.y>10"));
    assert.ok(await js("document.querySelector('.ticket-preview iframe').srcdoc.includes('translate:')"));
    await snap('moved');
    await click('.label-settings-modal .modal-close');
    await js("[...document.querySelectorAll('button')].find(b=>b.textContent==='订单页与标签').click()");
    await delay(350);
    assert.ok(await js("document.querySelector('.ticket-preview iframe').srcdoc.includes('translate:')"));
    await click('.sheet-tools button');
    await delay(400);
    assert.deepEqual(await js("window.saved.settings.labelOffsets['sheet-210x297']"),{});
    assert.ok(await js("document.querySelector('.ticket-preview iframe').srcdoc.includes('文件名称')"));
    await js("document.querySelector('.label-settings-modal button').click()");
    await delay(300);
    await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await snap('file-options');
    await click('.detail-file');
    await js("[...document.querySelectorAll('.tool-chip')].find(b=>b.textContent.includes('所选订单页')).click()");
    await snap('selection');
    const html=await js("document.querySelector('.ticket-preview iframe').srcdoc");
    assert.ok(html.includes('采购合同') && !html.includes('品牌视觉提案'));
    await win.loadFile(preview);
    await delay(1100);
    await js("[...document.querySelectorAll('.stack-card button')].find(b=>b.textContent==='一键打印').click()");
    await delay(2500);
    assert.deepEqual(await js('window.sent'),[['Studio A4',1,false,true],['Studio A4',1,false],['Studio Color',2,true]]);
    const checkPrinted=async expected=>{
      await click('.status-tabs button:nth-child(3)');
      assert.equal(await js("Number(document.querySelector('.status-tabs button:nth-child(3) em').textContent)"),expected);
      assert.equal(await js("document.querySelectorAll('.stack-card.is-printed').length"),expected);
      assert.equal(await js("document.querySelectorAll('.stack-card').length"),expected);
    };
    await checkPrinted(3);
    await snap('printed-first');
    const rerun=async setup=>{
      await win.loadFile(preview,setup==='archive'?{search:'?archive'}:{});
      await delay(1000);
      if(setup!=='archive')await js(setup+';void 0');
      await js("[...document.querySelectorAll('.stack-card button')].find(b=>b.textContent==='一键打印').click()");
      await delay(2000);
    };
    assert.equal(await js('window.saved.stacks.find(s=>s.source==="receive").frozenAmount'),6);
    assert.deepEqual(errors,[]);
    await rerun("archive");
    assert.deepEqual(await js('window.sent'),[['Studio A4',1,false],['Studio Color',2,true],['Studio Color',1,false,true]]);
    await checkPrinted(2);
    await click('.archived-printed');
    assert.equal(await js("document.querySelectorAll('.archive-row').length"),4);
    await rerun("window.cloudPrint.printHtml=async()=>({ok:false,error:'test'})");
    assert.deepEqual(await js('window.sent'),[]);
    await checkPrinted(2);
    await rerun("const send=window.cloudPrint.printImages;window.cloudPrint.printImages=j=>j.color?Promise.resolve({ok:false,error:'test'}):send(j)");
    await checkPrinted(2);
    await click('.status-tabs button:nth-child(4)');
    assert.equal(await js("document.querySelectorAll('.stack-card').length"),1);
    await snap('printed-partial');
    console.log('Mixed devices, copies, auto sheet and fee passed');
    win.destroy();
    return;
  }
  assert.equal(await js("document.querySelectorAll('.stack-preview img').length"),6);
  for(const [scope,expected] of [[1,[6,4,2,1,1]],[2,[9,4,5,4,1]],[2,[3,0,3,3,0]]]){
    await click('.scope-tabs button:nth-child('+scope+')');
    if(expected[0]===3) await click('.record-scope button:last-child');
    if(expected[0]===9) await snap('orders');
    assert.deepEqual(await js("[...document.querySelectorAll('.status-tabs em')].map(e=>Number(e.textContent))"),expected);
    for(let i=0;i<expected.length;i++){
      await click('.status-tabs button:nth-child('+(i+1)+')');
      assert.equal(await js("document.querySelectorAll('.stack-card,.archive-row').length"),expected[i]);
    }
  }
  await click('.scope-tabs button:last-child');
  await click('.archive-row:first-child .archive-restore');
  assert.equal(await js("document.querySelectorAll('.stack-card.active').length"),1);
  win.setContentSize(1120,720);
  await click('.scope-tabs button:first-child');
  await snap('narrow');
  await click('.view-switch button:last-child');
  assert.equal(await js("document.querySelectorAll('.stack-list .stack-card').length"),6);
  await snap('list');
  const assertRowsFit = async () => assert.ok(await js("[...document.querySelectorAll('.stack-list .stack-card')].every(card=>card.scrollHeight<=card.clientHeight+2 && card.querySelector('.stack-actions').getBoundingClientRect().bottom<=card.getBoundingClientRect().bottom+1)"),'list row overflow');
  await assertRowsFit();
  win.setContentSize(1440,940);
  await snap('list-wide');
  await assertRowsFit();
  win.setContentSize(1120,720);
  await click('.view-switch button:first-child');
  await click('.toolbar .sort-select .pill-trigger');
  await click('.sort-select li:last-child [role=option]');
  assert.equal(await js("document.querySelector('.sort-select .pill-value').textContent"),'按大小');
  await click('.quick-toggle');
  assert.ok(await js("!document.querySelector('.quick-panel')"));
  await snap('expanded');
  await click('.sidebar > button:nth-last-child(2)');
  assert.ok(await js("!!document.querySelector('.app-settings-modal')"));
  await snap('settings');
  const watchClick = async text => {
    await js("[...document.querySelectorAll('.app-settings-modal button')].find(b=>b.textContent.trim()==='"+text+"').click()");
    await delay(180);
  };
  await watchClick('监听文件夹');
  await watchClick('查找接收文件夹');
  assert.equal(await js('window.monitored.length'),0);
  await watchClick('添加');
  assert.equal(await js('window.monitored.length'),1);
  await snap('chat-folders');
  await watchClick('移除');
  await watchClick('添加文件夹');
  assert.equal(await js('window.monitored.length'),3);
  await snap('watch');
  await click('[aria-label="监听新文件"]');
  assert.equal(await js('window.monitored.length'),0);
  await click('[aria-label="监听新文件"]');
  assert.equal(await js('window.monitored.length'),3);
  for (const count of [2,1,0]) {
    await watchClick('移除');
    assert.equal(await js('window.monitored.length'),count);
  }
  await js("[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent==='打印与归档').click()");
  await delay(180);
  const pdfMode = '[aria-label="PDF 作为图片打印"]';
  assert.equal(await js("document.querySelector('[aria-label=\"PDF 作为图片打印\"]').ariaChecked"),'false');
  await snap('pdf-native');
  await click(pdfMode);
  await delay(450);
  assert.equal(await js('window.saved.settings.pdfAsImage'),true);
  await click(pdfMode);
  await js("[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent==='外观与配色').click()");
  await delay(180);
  const accent = () => js("document.querySelector('.app-shell').style.getPropertyValue('--accent')");
  const original = await accent();
  const paidColor = await js("getComputedStyle(document.querySelector('.stack-card .chip-ok')).color");
  await click('.palette-grid button:nth-child(3)');
  assert.notEqual(await accent(),original);
  await snap('appearance');
  await click('.app-settings-modal .modal-close');
  await snap('iris');
  assert.equal(await js("getComputedStyle(document.querySelector('.stack-card .chip-ok')).color"), paidColor);
  await click('.sidebar > button:nth-last-child(2)');
  await js("[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent==='外观与配色').click()");
  const setColor=async(value)=>{
    await js(`(() => { const field=document.querySelector('.color-controls .input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await delay(80);
  };
  await setColor('invalid');
  assert.ok(await js("document.querySelector('.color-controls button').disabled"));
  await setColor('#FFFF00');
  await click('.color-controls button');
  assert.notEqual(await accent(),'#FFFF00');
  await delay(500);
  assert.equal(await js('window.saved.settings.customAccent'),'#FFFF00');
  await click('.palette-heading button');
  assert.equal(await accent(),original);
  assert.equal(await js("document.querySelector('.color-controls .input').value"),'#FFFF00');
  await click('.palette-grid button:nth-child(2)');
  await click('.app-settings-modal .modal-close');
  await click('.quick-toggle');
  win.setContentSize(1440,940);
  await snap('jade');
  const rows = () => js("document.querySelectorAll('.stack-card,.archive-row').length");
  await click('.scope-tabs button:first-child');
  await click('.status-tabs button:nth-child(2)');
  await click('.clear-workbench');
  assert.match(await js("document.querySelector('.confirm-message').textContent"),/隐藏的 2 个/);
  await snap('confirm-close-all');
  await click('.modal-close');
  assert.equal(await rows(),4);
  await click('.clear-workbench');
  await click('.btn-danger');
  assert.equal(await rows(),0);
  await snap('closed');
  await click('.scope-tabs button:last-child');
  assert.equal(await rows(),5);
  await click('.batch-undo button');
  assert.equal(await rows(),6);
  await click('.clear-workbench');
  await click('.btn-danger');
  await delay(8300);
  assert.ok(await js("!document.querySelector('.batch-undo')"));
  assert.equal(await js('window.saved.stacks.length'),5);
  assert.ok(await js('window.saved.stacks.every(s=>s.archived && s.files.length===1)'));
  // 清空后用旧订单的路径重新自动整理，再从详情中手动添加另一份历史文件。
  await js('window.watchFiles([3,3])');
  await delay(500);
  assert.equal(await rows(),1,'归档路径不应阻止自动整理');
  assert.equal(await js("window.saved.stacks[0].files.length"),1);
  assert.ok(await js("!document.querySelector('.stack-card .chip-danger')"));
  await js("document.querySelector('.stack-card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await delay(200);
  await click('.detail-modal [title="添加文件"]');
  await delay(500);
  assert.equal(await js("window.saved.stacks[0].files.length"),2,'可手动添加归档订单里的文件');
  await click('.detail-modal [title="添加文件"]');
  await js('window.watchFiles([4,6])');
  await delay(600);
  assert.equal(await js("window.saved.stacks[0].files.length"),3,'同一工作台内仍需去重');
  assert.equal(await js("window.saved.stacks.filter(s=>s.archived && s.files.length===1).length"),5);
  await click('.detail-modal .modal-close');
  // 老订单恢复时路径与工作台重合，卡片首个文件以外的重复也要提示。
  await click('.scope-tabs button:last-child');
  await click('.record-scope button:last-child');
  await js("document.querySelectorAll('.archive-restore')[1].click()");
  await delay(300);
  assert.equal(await rows(),2);
  assert.equal(await js("document.querySelectorAll('.stack-card .chip-danger').length"),2);
  await js("window.pickPath='6';document.querySelector('.stack-card.active').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await delay(200);
  await click('.detail-modal [title="添加文件"]');
  assert.ok(await js("document.body.innerText.includes('也在其他堆叠中')"));
  await click('.detail-modal [title="添加文件"]');
  await delay(500);
  const copies = await js("window.saved.stacks.filter(s=>!s.archived).flatMap(s=>s.files.filter(f=>f.path==='6'))");
  assert.equal(copies.length,2);
  assert.notEqual(copies[0].id,copies[1].id);
  assert.deepEqual(copies.map(f=>f.printed),[0,0]);
  await click('.detail-modal .modal-close');
  await click('.stack-card.active .archive-restore');
  assert.equal(await rows(),1);
  assert.equal(await js("document.querySelectorAll('.stack-card .chip-danger').length"),0);
  await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true}))");
  await delay(220);
  assert.equal(await rows(),2);
  assert.equal(await js("document.querySelectorAll('.stack-card .chip-danger').length"),2);
  // 确认期间监听目录向原堆叠追加文件，不能按旧快照清空。
  await click('.clear-workbench');
  await js('window.watchFiles([1])');
  await delay(100);
  await click('.btn-danger');
  assert.equal(await rows(),2);
  assert.ok(await js("!document.querySelector('.batch-undo')"));
  await click('.clear-workbench');
  await click('.btn-danger');
  assert.equal(await rows(),0);
  // 同一路径被新 PDF 覆盖，撤回后旧订单与新订单的页数必须独立。
  await js('window.replacePdf(4)');
  await delay(250);
  await click('.batch-undo button');
  await delay(900);
  assert.equal(await rows(),3);
  const versions=await js("window.saved.stacks.filter(s=>!s.archived).flatMap(s=>s.files.filter(f=>f.path==='4').map(f=>f.pages))");
  assert.deepEqual(versions,[2,1,1]);
  assert.equal(await js("new Set(window.saved.stacks.filter(s=>!s.archived).map(s=>s.title)).size"),3);
  assert.deepEqual(errors,[]);
  win.destroy();
  console.log('Desktop layout, PDF previews, filter counts and navigation passed.');
}
app.whenReady().then(run).catch(err=>{console.error(err);process.exitCode=1}).finally(()=>app.exit(process.exitCode||0));
app.on('quit',()=>{try{fs.rmSync(root,{recursive:true,force:true})}catch{/* Electron may still hold session files */}});
