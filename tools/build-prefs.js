'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
// 仅打包经过校验的 x64 无 V8 版本，附带上游及第三方许可。后续本地构建可离线复用。
const pdfium = path.join(root, 'build', 'pdfium-8206');
const dll = path.join(pdfium, 'bin', 'pdfium.dll');
function digest(file) {
  return require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
if (!fs.existsSync(dll) || !fs.existsSync(path.join(pdfium, 'LICENSE')) || !fs.existsSync(path.join(pdfium, 'licenses'))) {
  const archive = path.join(pdfium, 'pdfium.tgz');
  fs.mkdirSync(pdfium, { recursive:true });
  const run = (cmd, args) => require('child_process').execFileSync(cmd, args, { stdio:'inherit', windowsHide:true });
  run('curl.exe', ['-fsSL', '--retry', '3', '-o', archive, 'https://github.com/bblanchon/pdfium-binaries/releases/download/chromium/8206/pdfium-win-x64.tgz']);
  if (digest(archive) !== '6b24b1d1247e2471ef90042546ec8500bffc3d6948b03c367bc148e87dd45489') throw new Error('PDFium archive checksum mismatch');
  run('tar.exe', ['-xf', archive, '-C', pdfium]);
}
if (digest(dll) !== '6cf559f7cfc9b780802a2416494b3b3043f67be8e09b08037a3b35e6a7002f8b') throw new Error('PDFium DLL checksum mismatch');
fs.copyFileSync(dll, path.join(root, 'build', 'pdfium.dll'));

const cscCandidates = [
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
];
const csc = cscCandidates.find((p) => fs.existsSync(p));
const jobs = [
  { source: 'PrintPrefs.cs', out: 'MoPrint.PrintPrefs.exe', target: 'winexe', refs: ['System.Windows.Forms.dll'] },
  { source: 'PrintCaps.cs', out: 'MoPrint.PrintCaps.exe', target: 'exe', refs: ['System.Drawing.dll', 'System.Web.Extensions.dll'] },
  { source: 'PrintJob.cs', out: 'MoPrint.PrintJob.exe', target: 'exe', refs: ['Microsoft.CSharp.dll','System.Drawing.dll', 'System.Web.Extensions.dll'] },
  { source: 'OfficeConv.cs', out: 'MoPrint.OfficeConv32.exe', platform: 'x86', target: 'exe', refs: ['Microsoft.CSharp.dll'] },
  { source: 'OfficeConv.cs', out: 'MoPrint.OfficeConv.exe', target: 'exe', refs: ['Microsoft.CSharp.dll'] },
];

if (!csc) {
  console.log('[csharp] csc.exe not found; using the committed helper binaries if present.');
  const missing = jobs.filter((j) => !fs.existsSync(path.join(root, 'build', j.out)));
  process.exit(missing.length ? 1 : 0);
}

for (const job of jobs) {
  const source = path.join(root, 'build', job.source);
  const out = path.join(root, 'build', job.out);
  if (!fs.existsSync(source)) {
    console.error('[csharp] source missing:', source);
    process.exit(1);
  }
  const args = [
    '/nologo',
    `/target:${job.target}`,
    '/platform:' + (job.platform || 'x64'),
    ...(job.source === 'PrintJob.cs' ? ['/main:PrintJob'] : []),
    '/optimize+',
    ...job.refs.map((r) => `/reference:${r}`),
    `/out:${out}`,
    source,
    ...(job.source === "PrintJob.cs" ? [path.join(root,"build","OfficeConv.cs")] : []),
  ];
  const result = spawnSync(csc, args, { stdio: 'inherit', windowsHide: true });
  if (result.error) {
    console.error('[csharp]', result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error('[csharp] compiler exited with', result.status, 'for', job.source);
    process.exit(result.status || 1);
  }
  console.log('[csharp] built', out);
}
