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
  const printer = { name:'Studio A4',displayName:'文印室 A4',isDefault:true };
  for (const item of state.schemes[0].items) item.printer=printer.name;
  const names=['品牌视觉提案','采购合同','自然观察手册','季度销售明细','春季展览海报','项目实施计划'];
  const pdf = await Promise.all(names.map((_,i)=>sampleDoc(i)));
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
  const index=path.resolve('dist/index.html');
  const preview=path.join(root,'test.html');
  const mock=`<base href="${pathToFileURL(index).href}"><script>
    const fixture = ${JSON.stringify({state,printers:[printer],version:require('../package.json').version,simulate:true})};
    const files=${JSON.stringify(pdf)};
    window.cloudPrint = new Proxy({
      init:async()=>fixture,window:{isMaximized:async()=>false},saveState:async(value)=>{window.saved=value;return {}},
      listPrinters:async()=>fixture.printers,receiveInfo:async()=>({running:true}),
      readFile:async(id)=>({ok:true,data:Uint8Array.from(atob(files[Number(id)%6]),c=>c.charCodeAt(0))})
    },{get:(target,key)=>target[key]||(()=>{})});
  </script>`;
  fs.writeFileSync(preview,fs.readFileSync(index,'utf8').replace('<head>','<head>'+mock));
  const win=new BrowserWindow({show:false,width:1440,height:940,useContentSize:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
  const wc=win.webContents;
  const js=code=>wc.executeJavaScript(code);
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
  await snap('workbench');
  assert.equal(await js("document.querySelectorAll('.stack-preview img').length"),6);
  for(const [scope,expected] of [[1,[6,4,2,1,1]],[2,[3,3,0]],[3,[9,4,5,4,1]]]){
    await click('.scope-tabs button:nth-child('+scope+')');
    assert.deepEqual(await js("[...document.querySelectorAll('.status-tabs em')].map(e=>Number(e.textContent))"),expected);
    for(let i=0;i<expected.length;i++){
      await click('.status-tabs button:nth-child('+(i+1)+')');
      assert.equal(await js("document.querySelectorAll('.stack-card,.archive-row').length"),expected[i]);
    }
  }
  win.setContentSize(1120,720);
  await click('.scope-tabs button:first-child');
  await snap('narrow');
  await click('.toolbar .sort-select .pill-trigger');
  await click('.sort-select li:last-child [role=option]');
  assert.equal(await js("document.querySelector('.sort-select .pill-value').textContent"),'按大小');
  await click('.quick-toggle');
  assert.ok(await js("!document.querySelector('.quick-panel')"));
  await snap('expanded');
  await click('.sidebar > button:nth-last-child(2)');
  assert.ok(await js("!!document.querySelector('.app-settings-modal')"));
  await snap('settings');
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
  win.destroy();
  console.log('Desktop layout, PDF previews, filter counts and navigation passed.');
}
app.whenReady().then(run).catch(err=>{console.error(err);process.exitCode=1}).finally(()=>app.exit(process.exitCode||0));
app.on('quit',()=>{try{fs.rmSync(root,{recursive:true,force:true})}catch{/* Electron may still hold session files */}});
