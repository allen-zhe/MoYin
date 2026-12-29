// 只用 Microsoft Print to PDF 和程序生成的样本。运行前先执行 npm run csharp。
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, rgb } = require('pdf-lib');
const { build } = require('esbuild');
const { printImages } = require('../electron/printer');
const root = fs.mkdtempSync(path.resolve('release/native-run-'));
app.setPath('userData', path.join(root, 'profile'));
app.disableHardwareAcceleration();
async function test() {
  const printer = 'Microsoft Print to PDF';
  const win = new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
  if(!process.argv.includes('--office-only')) assert.ok((await win.webContents.getPrintersAsync()).some(p=>p.name===printer));
  const run = code => win.webContents.executeJavaScript(code);
  const sample = await PDFDocument.create();
  const count = process.argv.includes('--long') ? 20 : 6;
  for (let i=0;i<=count;i++) {
    const p = sample.addPage(i%2 ? [842,595] : [595,842]);
    if (i===count) continue;
    p.drawText('MoPrint / '+(i+1),{size:26,x:40,y:510});
    p.drawRectangle({x:40,y:470,width:450,height:24,color:rgb(.05,.3,.7)});
    for(let j=0;j<20;j++) p.drawText('Print workflow     0123456789     Sample text     '+j,{size:12,x:50,y:440-18*j});
  }
  const bytes=await sample.save();
  const input=path.join(root,'原生打印.pdf');
  fs.writeFileSync(input,bytes);
  const file={path:input,ext:'pdf',name:'sample.pdf',id:'doc',size:bytes.length,mtime:fs.statSync(input).mtimeMs};
  fs.cpSync(path.resolve('dist/pdfjs'),path.join(root,'pdfjs'),{recursive:true});
  fs.copyFileSync(require.resolve('pdfjs-dist/build/pdf.worker.min.mjs'),path.join(root,'worker.mjs'));
  await build({
    stdin:{contents:"export {preparePrint,executePrint} from './src/lib/print.js';",resolveDir:process.cwd()},
    bundle:true,format:'iife',globalName:'printing',outfile:path.join(root,'app.js'),
    plugins:[{name:'worker',setup(b){
      b.onResolve({filter:/worker.*url$/},()=>({path:'worker',namespace:'url'}));
      b.onLoad({filter:/.*/,namespace:'url'},()=>({contents:"export default './worker.mjs'"}));
    }}],
  });
  fs.writeFileSync(path.join(root,'index.html'),'<script src="app.js"></script>');
  await win.loadFile(path.join(root,'index.html'));
  await run(`window.cloudPrint={readFile:async()=>({ok:true,data:Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'),c=>c.charCodeAt(0))}),printImages:async job=>{window.job=job;return {ok:true}}};
    window.prepare=async opts=>{
      const item={printer:'Microsoft Print to PDF',paper:'A4',orientation:'auto',scale:'fit'};
      const start=performance.now();
      const p=await printing.preparePrint([${JSON.stringify(file)}],item,opts);
      await printing.executePrint({...p,item,copies:1});
      return {ms:Math.round(performance.now()-start),pages:p.pages,coverage:p.coverage};
    };true`);
  assert.equal((await run('prepare({pageRange:"2,'+(count+1)+'",skipBlank:true})')).pages,1);
  assert.equal(await run('job.pdfPages[0].page'),2);
  assert.equal(await run('job.orientations[0]'),true);
  // 模拟 Office 已转换完成，使用真实 PDF 校验页码、路径和源文件回执。
  await run(`window.cloudPrint.convertOffice=async()=>({ok:true,pdfPath:${JSON.stringify(input)},size:${file.size},mtime:${file.mtime}});true`);
  for (const ext of ['docx','pptx','xlsx']) {
    for (const pdfAsImage of [false,true]) {
      const result=await run(`(async()=>{
        const item={printer:'Office test',paper:'A4',scale:'fit'};
        const source={ext:'${ext}',name:'demo.${ext}',path:'demo.${ext}',size:10,mtime:2};
        const p=await printing.preparePrint([source],item,{pageRange:'2',pdfAsImage:${pdfAsImage},dpi:72});
        return [p.files[0].path,p.pdfPages?.[0]||null,!!p.images[0],p.orientations[0]];
      })()`);
      assert.deepEqual(result,['demo.'+ext,pdfAsImage?null:{path:input,page:2,size:file.size,mtime:file.mtime},pdfAsImage,true]);
    }
  }
  console.log('Office PDF native and raster routing passed');
  if(process.argv.includes('--office-only')) { win.destroy(); return; }
  for(const mode of (count===20 ? ['image','native'] : ['native','image'])) {
    const start=Date.now();
    const stats=await run('prepare('+JSON.stringify({pageRange:'1-'+count,pdfAsImage:mode==='image',dpi:300})+')');
    const job=await run('job');
    assert.equal(job.deviceName,printer);
    assert.equal(stats.pages,count);
    assert.equal(job.images.filter(Boolean).length,mode==='image'?count:0);
    if(mode==='native') {
      assert.deepEqual(job.pdfPages.map(p=>p.page),Array.from({length:count},(_,i)=>i+1));
      assert.equal(stats.coverage,null);
    }
    const outputFile=path.join(root,mode+'.pdf');
    const res=await printImages({...job,deviceName:printer,outputFile});
    assert.ok(res.ok,res.error);
    const total=Date.now()-start;
    const pdf=await PDFDocument.load(fs.readFileSync(outputFile));
    assert.equal(pdf.getPageCount(),count);
    pdf.getPages().forEach((p,i)=>assert.equal(p.getWidth()>p.getHeight(),i%2===1));
    console.log({mode,prepareMs:stats.ms,totalMs:total,bytes:fs.statSync(outputFile).size});
  }
  console.log(root);
  win.destroy();
}
app.whenReady().then(test).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)});
