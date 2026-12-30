'use strict';

// Office 文档转换：Word / Excel / PowerPoint → PDF，再交给现有 PDF 渲染管线。
// 依次尝试：Microsoft Office（COM）→ WPS（COM，独立进程）→ LibreOffice。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { app } = require('electron');

const OFFICE_EXT = new Set(['.doc', '.docx', '.rtf', '.xls', '.xlsx', '.xlsm', '.csv', '.ppt', '.pptx', '.pptm']);
const CONVERT_TIMEOUT = 180000;

function isOfficePath(file) {
  return OFFICE_EXT.has(path.extname(String(file || '')).toLowerCase());
}

// 只从当前安装的资源目录（开发时为 build）加载。不要从 PATH 或文档目录找程序。
function converters() {
  return [
    ['office-conv.exe', 'MoPrint.OfficeConv.exe', [], 64],
    ['print-job.exe', 'MoPrint.PrintJob.exe', ['--office'], 64],
    ['office-conv32.exe', 'MoPrint.OfficeConv32.exe', [], 32],
  ].map(([name,dev,args,bits])=>({
    name, args, bits, file: app.isPackaged ? path.join(process.resourcesPath,name)
      : path.join(__dirname,'..','build',dev)
  }));
}

async function checkOffice() {
  const results = await Promise.all(converters().map(async h => {
    if (!fs.existsSync(h.file)) return h.name+' 缺失';
    try {
      const {stdout} = await require('util').promisify(execFile)(h.file,[...h.args,'--probe'],{windowsHide:true,timeout:8000});
      if (!stdout.startsWith('OfficeConv:')) return h.name+' 版本不匹配';
      const apps = stdout.slice(11).trim();
      return h.name+' 可启动（'+h.bits+' 位），'+(apps?'已注册 '+apps:'未发现 Office 或 WPS 注册项');
    } catch (e) { return h.name+' 启动失败（'+(e.code||'超时')+'）'; }
  }));
  results.push('LibreOffice '+(findSoffice()?'已找到':'未找到'));
  return results.join('；');
}

function validPdf(file) {
  let fd;
  try {
    fd=fs.openSync(file,'r');
    const size=fs.fstatSync(fd).size;
    const header=Buffer.alloc(5), tail=Buffer.alloc(Math.min(1024,size));
    fs.readSync(fd,header,0,5,0);
    fs.readSync(fd,tail,0,tail.length,size-tail.length);
    return header.toString()==='%PDF-' && tail.includes('%%EOF');
  } catch { return false; }
  finally { if(fd!==undefined) fs.closeSync(fd); }
}

function cacheDir() {
  const dir = path.join(app.getPath('userData'), 'office-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function cachePathFor(file,engine) {
  const stat = fs.statSync(file);
  const key = crypto.createHash('sha1')
    .update(`${engine}|v2|${file.toLowerCase()}|${stat.size}|${Math.round(stat.mtimeMs)}`)
    .digest('hex');
  return path.join(cacheDir(), `${key}.pdf`);
}

function runCom(helper, engine, input, output) {
  return new Promise((resolve, reject) => {
    execFile(helper.file, [...helper.args, input, output, engine], { windowsHide: true, timeout: CONVERT_TIMEOUT, maxBuffer: 2 * 1024 * 1024 }, (err, _stdout, stderr) => {
      if (err) {
        const msg = String(stderr || err.message || '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ');
        reject(Object.assign(new Error(err.killed ? '转换超时，请检查 Office 是否有等待确认的窗口' : msg || engine+' 转换失败'), {code:err.code, timedOut:err.killed}));
        return;
      }
      resolve();
    });
  });
}

const SOFFICE_CANDIDATES = [
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files\\LibreOffice 7\\program\\soffice.exe',
];

function findSoffice() {
  if (process.env.MOPRINT_SOFFICE && fs.existsSync(process.env.MOPRINT_SOFFICE)) return process.env.MOPRINT_SOFFICE;
  return SOFFICE_CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

function runLibreOffice(soffice, input, output) {
  return new Promise((resolve, reject) => {
    const outDir = path.dirname(output);
    const base = path.basename(input, path.extname(input));
    const produced = path.join(outDir, `${base}.pdf`);
    try { if (fs.existsSync(produced)) fs.unlinkSync(produced); } catch { /* ignore */ }
    execFile(
      soffice,
      ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', outDir, input],
      { windowsHide: true, timeout: CONVERT_TIMEOUT, maxBuffer: 4 * 1024 * 1024 },
      (err, _stdout, stderr) => {
        if (err) { reject(new Error(String(stderr || err.message || 'LibreOffice 转换失败').trim())); return; }
        try {
          if (!fs.existsSync(produced)) { reject(new Error('LibreOffice 未生成 PDF')); return; }
          if (path.resolve(produced) !== path.resolve(output)) fs.renameSync(produced, output);
          resolve();
        } catch (moveErr) { reject(moveErr); }
      },
    );
  });
}

function engineList(preferred) {
  const value = String(preferred || 'auto').toLowerCase();
  if (value === 'office' || value === 'wps') return [value];
  return ['office', 'wps'];
}

// 预览、手机报价及打印可能同时请求同一文件，只启动一次转换。
// 独立临时目录避免同名文档冲突；完整生成后才发布缓存。
const pending = new Map();
async function convertOffice(file, preferredEngine = 'auto') {
  if (!isOfficePath(file)) throw new Error('不是可转换的 Office 文件');
  if (!fs.existsSync(file)) throw new Error('文件不存在');
  const output = cachePathFor(file,preferredEngine);
  if (validPdf(output)) return output;
  if (!pending.has(output)) {
    const task = convertFresh(file,preferredEngine,output).finally(()=>pending.delete(output));
    pending.set(output,task);
  }
  return pending.get(output);
}

async function convertFresh(file, preferred, output) {
  const tmp = fs.mkdtempSync(path.join(cacheDir(),'job-'));
  const errors = [];
  let launched = false;
  try {
    const helpers = converters().filter(h=>fs.existsSync(h.file));
    const publish = pdf => {
      if (!validPdf(pdf)) throw Error('未生成完整 PDF');
      fs.renameSync(pdf,output);
      return output;
    };
    for (const engine of engineList(preferred)) {
      let registrationFailed = false;
      for (const helper of helpers) {
        if (registrationFailed && helper.bits===64) continue;
        const pdf = path.join(tmp,engine+'-'+helper.name+'.pdf');
        try {
          await runCom(helper,engine,file,pdf);
          launched = true;
          return publish(pdf);
        } catch(err) {
          errors.push(engine+' / '+helper.name+'：'+err.message);
          // 组件无法启动可改用独立入口；文档本身报错或超时不重复打开。
          if (err.timedOut) { launched = true; break; }
          if (err.code===5 || err.code===3 || err.code===4 || !err.code) {
            launched = true;
            if (/0x80040154|0x800401F3/i.test(err.message)) registrationFailed = true;
            else break;
          }
        }
      }
    }
    const soffice=findSoffice();
    if (soffice) {
      const pdf=path.join(tmp,'libre-export.pdf');
      try {
        await runLibreOffice(soffice,file,pdf);
        return publish(pdf);
      } catch(err) { errors.push('LibreOffice：'+err.message); }
    }
    const tip = !helpers.length ? (app.isPackaged
      ? '墨印安装目录缺少转换组件，请使用完整安装包修复墨印（resources 目录）。'
      : '尚未编译墨印转换组件，请运行 npm run csharp。')
      : !launched ? '墨印转换组件未能正常启动，请检查安装完整性、Windows 执行权限和 .NET Framework。'
      : '请确认相应桌面应用可以打开此文件并导出 PDF。若提示未注册，请修复对应 Office 或 WPS 组件。';
    throw new Error('无法转换 '+path.basename(file)+'。'+tip+errors.join('；'));
  } finally {
    try { fs.rmSync(tmp,{recursive:true,force:true}); } catch { /* Office may still hold a file */ }
  }
}

async function countPdfPages(pdfPath) {
  try {
    const { PDFDocument } = require('pdf-lib');
    const bytes = await fs.promises.readFile(pdfPath);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return doc.getPageCount();
  } catch {
    return null;
  }
}

async function prepareOfficeFile(filePath, preferredEngine = 'auto') {
  const pdfPath = await convertOffice(filePath, preferredEngine);
  const pages = await countPdfPages(pdfPath);
  return { pdfPath, pages };
}

module.exports = { checkOffice, OFFICE_EXT, isOfficePath, convertOffice, prepareOfficeFile, findSoffice };
