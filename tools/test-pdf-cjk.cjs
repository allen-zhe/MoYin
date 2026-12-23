// 指定本地样本后运行。只验证离线预览与图片打印，不连接真实打印机。
const { app, BrowserWindow } = require('electron');
const { build } = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve('release/cjk-local');
fs.mkdirSync(root,{recursive:true});
app.setPath('userData',path.join(root,'profile'));
app.disableHardwareAcceleration();
async function run() {
  const bytes = fs.readFileSync(process.env.CHECK_PDF);
  fs.cpSync('dist/pdfjs',path.join(root,'pdfjs'),{recursive:true});
  fs.copyFileSync(require.resolve('pdfjs-dist/build/pdf.worker.min.mjs'),path.join(root,'worker.mjs'));
  await build({
    stdin:{contents:"export * from './src/lib/pdf.js';",resolveDir:process.cwd()},
    bundle:true,format:'iife',globalName:'pdf',outfile:path.join(root,'app.js'),
    plugins:[{name:'worker',setup(b){
      b.onResolve({filter:/worker.*url$/},()=>({path:'worker',namespace:'url'}));
      b.onLoad({filter:/.*/,namespace:'url'},()=>({contents:"export default './worker.mjs'"}));
    }}],
  });
  fs.writeFileSync(path.join(root,'index.html'),'<script src="app.js"></script>');
  const win = new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
  const wc = win.webContents;
  const errors=[];
  wc.on('console-message',(_,level,msg)=>{if(/CMap|translateFont failed|Unable to load/i.test(msg)) errors.push(msg)});
  await win.loadFile(path.join(root,'index.html'));
  const js = code=>wc.executeJavaScript(code);
  await js("window.cloudPrint={readFile:async()=>({ok:true,data:Uint8Array.from(atob('"+bytes.toString('base64')+"'),c=>c.charCodeAt(0))})};true");
  const count=await js("pdf.getPdfPageCount('sample.pdf')");
  const save=(name,url)=>fs.writeFileSync(path.join(root,name),Buffer.from(url.split(',')[1],'base64'));
  save('preview.jpg',await js("pdf.renderPdfThumb('sample.pdf',700)"));
  for(let i=1;i<=count;i++){
    const result=await js("pdf.renderPdfPages('sample.pdf',{dpi:85,range:'"+i+"'}).then(r=>r[0])");
    save('page-'+i+'.png',result.dataUrl);
    console.log(i,result.coverage.toFixed(3));
  }
  assert.deepEqual(errors,[]);
  win.destroy();
}
app.whenReady().then(run).then(()=>app.exit(0),err=>{console.error(err);app.exit(1)});
