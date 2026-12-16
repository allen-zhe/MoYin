'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const Busboy = require('busboy');

const ALLOWED_EXT = new Set([
  '.pdf', '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff', '.txt',
  '.doc', '.docx', '.rtf', '.xls', '.xlsx', '.xlsm', '.csv', '.ppt', '.pptx', '.pptm',
]);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff']);

function isImageExt(ext) {
  const value = String(ext || '').toLowerCase();
  return IMAGE_EXT.has(value) || IMAGE_EXT.has(`.${value}`);
}

const NICKS = ['小墨', '云朵', '青柠', '阿印', '小鹿', '木木', '星野', '橙子', '纸飞机', '小满'];
const PAPER_DEFAULT_DUPLEX = { A4: 'longEdge', A3: 'shortEdge' };

function makeToken() {
  return crypto.randomBytes(4).toString('hex');
}

function lanAddress() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (/^169\.254\./.test(net.address)) continue;
      const score = /^192\.168\./.test(net.address) ? 0 : /^10\./.test(net.address) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(net.address) ? 2 : 3;
      candidates.push({ address: net.address, score });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0]?.address || '127.0.0.1';
}

function safeName(input) {
  const base = path.basename(String(input || 'file')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  return (base || 'file').slice(0, 120);
}

function uniquePath(dir, name) {
  let target = path.join(dir, name);
  if (!fs.existsSync(target)) return target;
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  for (let i = 2; i < 10000; i += 1) {
    target = path.join(dir, `${stem}-${i}${ext}`);
    if (!fs.existsSync(target)) return target;
  }
  return path.join(dir, `${stem}-${Date.now()}${ext}`);
}

function mobilePage(token, bindings) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#f6f2ed">
<title>墨印 · 手机打印</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:#f6f2ed;color:#25221f;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;overflow-x:hidden}
  body{min-height:100vh;background:radial-gradient(900px 500px at 8% -8%,#dcefdc 0,transparent 55%),radial-gradient(700px 420px at 105% 10%,#f1e5d5 0,transparent 60%),#f6f2ed}
  .wrap{width:100%;max-width:600px;margin:0 auto;padding:22px 16px 40px}
  .brand{display:flex;align-items:center;gap:12px;margin-bottom:16px}
  .logo{width:44px;height:44px;border-radius:13px;background:linear-gradient(145deg,#43a85c,#1e6b37);display:grid;place-items:center;box-shadow:0 10px 24px rgba(34,110,56,.24)}
  .logo svg{width:26px;height:26px}
  .brand h1{font-size:20px;margin:0 0 3px}
  .brand p{margin:0;color:#7b746c;font-size:12px}
  .card{background:rgba(255,255,255,.92);border:1px solid rgba(255,255,255,.9);box-shadow:0 18px 50px rgba(52,43,33,.1);border-radius:22px;padding:16px;margin-bottom:12px}
  .sec-title{font-size:12px;font-weight:700;color:#6d675f;margin:0 0 10px}
  .field{margin-bottom:12px}
  .field label{display:block;font-size:12px;color:#7b746c;margin-bottom:6px}
  .field input{width:100%;height:44px;border:1px solid #e4ddd4;border-radius:12px;padding:0 12px;font-size:15px}
  .with-btn{display:flex;gap:8px}
  .with-btn input{flex:1;min-width:0}
  .mini{border:1px solid #dfe7dc;background:#fff;color:#315a3c;border-radius:12px;padding:0 12px;font-size:13px;font-weight:600}
  .drop{border:1.5px dashed #b9c9b9;background:linear-gradient(180deg,#fbfdf9,#f3f8f1);border-radius:16px;padding:20px 14px;text-align:center}
  .drop h2{font-size:15px;margin:0 0 6px}
  .drop p{font-size:12px;color:#7b746c;line-height:1.6;margin:0 0 12px}
  .actions{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
  .btn{border:0;border-radius:13px;background:linear-gradient(180deg,#3d9556,#23723e);color:#fff;font-weight:700;font-size:15px;padding:12px 20px;box-shadow:0 10px 22px rgba(37,112,62,.24);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;text-decoration:none}
  .btn.ghost{background:#fff;color:#315a3c;border:1px solid #dfe7dc;box-shadow:none}
  .btn.small{padding:9px 14px;font-size:13px}
  .btn:disabled{opacity:.5}
  .file-input{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
  .file-item{border:1px solid #eee7df;border-radius:14px;padding:10px;margin-bottom:9px;background:#fbfaf8}
  .file-head{display:flex;align-items:center;gap:8px;margin-bottom:9px}
  .file-name{flex:1;min-width:0;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .file-role{font-size:10px;color:#2e6a3f;background:#eef3ea;border-radius:6px;padding:2px 6px}
  .file-remove{border:0;background:transparent;color:#b06a5a;font-size:12px}
  .specs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
  .specs select{width:100%;height:38px;border:1px solid #e4ddd4;border-radius:10px;background:#fff;font-size:12px;color:#3f3a33}
  .spec-fixed{display:flex;align-items:center;justify-content:center;height:38px;border:1px solid #e4ddd4;border-radius:10px;background:#f5f2ed;font-size:12px;color:#8a837b}
  .hintline{font-size:10.5px;color:#9a9187;margin:8px 0 0;line-height:1.6}
  .file-status{font-size:11px;color:#8a837b;margin-top:6px}
  .file-amount{font-size:12px;color:#1f6b3a;font-weight:700;margin-top:4px}
  .copy-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .copy-stepper{display:inline-flex;align-items:center;height:42px;border:1px solid #e4ddd4;border-radius:12px;background:#fff;overflow:hidden}
  .copy-stepper button{width:42px;height:42px;border:0;background:transparent;color:#315a3c;font-size:21px;line-height:1;cursor:pointer}
  .copy-stepper button:disabled{opacity:.35;cursor:default}
  .copy-stepper input{width:48px;height:40px;border:0;border-left:1px solid #efe9e1;border-right:1px solid #efe9e1;text-align:center;font-size:16px;font-weight:700;color:#25221f;background:#fff;outline:none}
  .copy-meta{flex:1;min-width:110px;font-size:12px;line-height:1.5;color:#7b746c}
  .collate-box{display:none;margin-top:12px}
  .collate-box.show{display:block}
  .segmented{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:12px;background:#f0ebe4}
  .segmented button{height:38px;border:0;border-radius:9px;background:transparent;color:#6d675f;font-size:13px;font-weight:600;cursor:pointer}
  .segmented button.active{background:#fff;color:#1f6b3a;box-shadow:0 2px 8px rgba(52,43,33,.08)}
  .segmented button:disabled{opacity:.55;cursor:default}
  .binding select{width:100%;height:42px;border:1px solid #e4ddd4;border-radius:12px;background:#fff;font-size:13px;margin-bottom:8px}
  .binding-row{display:none;gap:8px}
  .binding-row.show{display:flex}
  .binding-row select{flex:1}
  .random-note{font-size:10.5px;color:#8a837b}
  .total{margin-top:10px;border-top:1px dashed #ece4da;padding-top:10px}
  .total .line{display:flex;justify-content:space-between;font-size:12px;color:#5b5750;padding:3px 0}
  .total .big{font-size:26px;font-weight:800;color:#1e6b37;text-align:center;margin-top:8px}
  .status{margin-top:10px;text-align:center;font-size:13px;color:#4b5e4e;min-height:18px}
  .status.err{color:#b4412f}
  .footer{text-align:center;font-size:11px;color:#9a9289;margin-top:12px;line-height:1.7}
  .token{text-align:center;font-size:10px;color:#b0a89f;letter-spacing:1px;margin-top:6px}
</style>
</head>
<body>
<div class="wrap">
  <div class="brand">
    <div class="logo"><svg viewBox="0 0 32 32" fill="none"><path d="M8 5.5h11.2L25 11.3V26a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z" fill="#fff" opacity=".96"/><path d="M19 5.5v6h6" fill="#c8e6c9"/><path d="M11 16h10M11 20h7" stroke="#2c7944" stroke-width="1.7" stroke-linecap="round"/></svg></div>
    <div><h1>墨印</h1><p>手机下单，电脑确认后打印</p></div>
  </div>

  <div class="card">
    <p class="sec-title">1. 取件信息（上传并打印时必填）</p>
    <div class="field">
      <label>昵称（上传时必填）</label>
      <div class="with-btn">
        <input id="nickname" maxlength="20" placeholder="例如：小墨">
        <button class="mini" id="randNick" type="button">随机</button>
      </div>
    </div>
    <div class="field" style="margin-bottom:0">
      <label>手机号（上传时必填，11 位）</label>
      <input id="phone" inputmode="numeric" maxlength="11" placeholder="用于取件联系">
    </div>
  </div>

  <div class="card">
    <p class="sec-title">2. 上传文件并选择规格</p>
    <div class="drop" id="drop">
      <h2>选择文件</h2>
      <p>支持 PDF、图片、Word / Excel / PPT；点「选择文件」打开手机文件管理器。<br>可先选文件，上传并打印时再填写取件信息。</p>
      <div class="actions">
        <label class="btn" for="file">选择文件</label>
        <button class="btn ghost" id="camera" type="button">拍照扫描</button>
        <button class="btn ghost" id="coverPick" type="button">上传封面</button>
      </div>
      <input type="file" id="file" multiple class="file-input" aria-label="选择文件">
      <input type="file" id="photo" accept="image/*" capture="environment" hidden>
      <input type="file" id="coverFile" accept="image/*,.pdf" hidden>
    </div>
    <div id="list"></div>
    <p class="hintline">双面翻页：<b>长边</b>＝像翻书一样沿长边翻（A4 默认）；<b>短边</b>＝沿短边上下翻（A3 默认）。单面则不需要选。</p>
    <div class="status" id="status"></div>
  </div>

  <div class="card">
    <p class="sec-title">3. 打印份数</p>
    <div class="copy-row">
      <div class="copy-stepper">
        <button type="button" id="copiesMinus" aria-label="减少份数">−</button>
        <input id="copies" inputmode="numeric" maxlength="2" value="1" aria-label="打印份数">
        <button type="button" id="copiesPlus" aria-label="增加份数">+</button>
      </div>
      <span class="copy-meta" id="copiesMeta">1 份</span>
    </div>
    <div class="collate-box" id="collateBox">
      <div class="segmented" role="group" aria-label="打印顺序">
        <button type="button" id="collateOn" class="active" aria-pressed="true">逐份打印</button>
        <button type="button" id="collateOff" aria-pressed="false">逐页打印</button>
      </div>
      <p class="hintline" id="collateHint"></p>
    </div>
  </div>

  <div class="card binding">
    <p class="sec-title">4. 装订（可选）</p>
    <select id="binding"></select>
    <div class="binding-row" id="bindingRow">
      <select id="bindingOption"></select>
      <span class="random-note" id="randomNote"></span>
    </div>
    <div class="actions" style="margin-top:10px">
      <button class="btn small ghost" id="quoteBtn" type="button">查看价格</button>
      <button class="btn small" id="uploadBtn" type="button">上传并打印</button>
    </div>
    <div class="total" id="total"></div>
  </div>

  <div class="footer">文件只在本机局域网传输，不会上传到互联网。<br>提交后需柜台确认并付款，随后开始打印。</div>
  <div class="token">连接码 ${token.slice(0, 6).toUpperCase()}</div>
</div>
<script>
const token = ${JSON.stringify(token)};
const bindings = ${JSON.stringify(bindings)};
const nicks = ${JSON.stringify(NICKS)};
const paperDefault = ${JSON.stringify(PAPER_DEFAULT_DUPLEX)};
const drop = document.getElementById('drop');
const fileInput = document.getElementById('file');
const photoInput = document.getElementById('photo');
const coverInput = document.getElementById('coverFile');
const list = document.getElementById('list');
const statusEl = document.getElementById('status');
const nickEl = document.getElementById('nickname');
const phoneEl = document.getElementById('phone');
const bindingEl = document.getElementById('binding');
const bindingRow = document.getElementById('bindingRow');
const bindingOptionEl = document.getElementById('bindingOption');
const randomNote = document.getElementById('randomNote');
const totalEl = document.getElementById('total');
const copiesEl = document.getElementById('copies');
const copiesMinus = document.getElementById('copiesMinus');
const copiesPlus = document.getElementById('copiesPlus');
const copiesMeta = document.getElementById('copiesMeta');
const collateBox = document.getElementById('collateBox');
const collateOnBtn = document.getElementById('collateOn');
const collateOffBtn = document.getElementById('collateOff');
const collateHint = document.getElementById('collateHint');
let cart = [];
let sending = false;
let seq = 0;
let copies = 1;
let collate = true;
let uploadCopies = 1;
let uploadCollate = true;
const imageExt = new Set(['jpg','jpeg','png','webp','bmp','gif','tif','tiff']);

document.getElementById('camera').onclick = () => photoInput.click();
document.getElementById('coverPick').onclick = () => coverInput.click();
fileInput.onchange = () => addFiles(fileInput.files, 'print');
photoInput.onchange = () => addFiles(photoInput.files, 'print');
coverInput.onchange = () => addFiles(coverInput.files, 'cover');
document.getElementById('randNick').onclick = () => {
  nickEl.value = nicks[Math.floor(Math.random() * nicks.length)] + Math.floor(10 + Math.random() * 90);
};

function fillBindings() {
  bindingEl.innerHTML = '';
  for (const b of bindings) {
    const o = document.createElement('option');
    o.value = b.id; o.textContent = b.price > 0 ? b.name + '（¥' + b.price.toFixed(2) + '）' : b.name;
    bindingEl.appendChild(o);
  }
  syncBinding();
}
function currentBinding() { return bindings.find((b) => b.id === bindingEl.value) || bindings[0]; }
function syncBinding() {
  const b = currentBinding();
  const options = (b && b.options) || [];
  bindingOptionEl.innerHTML = '';
  for (const o of options) {
    const el = document.createElement('option');
    el.value = o.id; el.textContent = o.price > 0 ? o.name + '（+¥' + o.price.toFixed(2) + '）' : o.name;
    bindingOptionEl.appendChild(el);
  }
  bindingRow.classList.toggle('show', options.length > 0);
  randomNote.textContent = b && b.randomOption ? '可随机配色，由店员按库存选择' : '';
  if (b && b.randomOption && options.length) {
    const random = document.createElement('option');
    random.value = '__random__'; random.textContent = '随机颜色';
    random.selected = true;
    bindingOptionEl.insertBefore(random, bindingOptionEl.firstChild);
  }
}
bindingEl.onchange = syncBinding;

function fmt(n){ if(n>1048576) return (n/1048576).toFixed(2)+' MB'; return Math.max(1,Math.round(n/1024))+' KB'; }
function extOf(name){ const i=name.lastIndexOf('.'); return i>=0?name.slice(i+1).toUpperCase():'FILE'; }
function isImageName(name){ return imageExt.has(String(extOf(name)).toLowerCase()); }
function isImageRow(row){ return row.role !== 'cover' && isImageName(row.file.name); }
function escapeHtml(s){ return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

function addFiles(files, role) {
  if (!files || !files.length) return;
  for (const f of files) {
    const itemRole = role || 'print';
    const image = itemRole !== 'cover' && isImageName(f.name);
    cart.push({ uid: 'f' + (++seq), file: f, role: itemRole, paper: 'A4', color: 'mono', duplex: image ? 'simplex' : 'longEdge', pages: image ? 1 : null, amount: null, serverId: '', done: false, error: '' });
  }
  render();
}

document.querySelectorAll('#drop').forEach(() => {});
['dragenter','dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); }));
drop.addEventListener('drop', e => { e.preventDefault(); addFiles(e.dataTransfer.files, 'print'); });

function specDefaults(row) {
  if (row.role === 'cover') return;
  if (isImageRow(row)) { row.duplex = 'simplex'; return; }
  row.duplex = paperDefault[row.paper] || 'longEdge';
}

function render() {
  list.innerHTML = cart.map((r, i) => {
    const f = r.file;
    const image = isImageRow(r);
    const spec = r.role === 'cover' ? '<span class="file-role">封面</span>' : '';
    const specs = r.role === 'cover'
      ? '<div class="hintline">封面会随装订一起处理，不需要单独选纸张。</div>'
      : '<div class="specs">'
        + '<select data-i="'+i+'" data-k="paper"><option value="A4"'+(r.paper==='A4'?' selected':'')+'>A4</option><option value="A3"'+(r.paper==='A3'?' selected':'')+'>A3</option></select>'
        + '<select data-i="'+i+'" data-k="color"><option value="mono"'+(r.color==='mono'?' selected':'')+'>黑白</option><option value="color"'+(r.color==='color'?' selected':'')+'>彩色</option></select>'
        + (image
          ? '<div class="spec-fixed">单面</div>'
          : '<select data-i="'+i+'" data-k="duplex"><option value="simplex"'+(r.duplex==='simplex'?' selected':'')+'>单面</option><option value="longEdge"'+(r.duplex==='longEdge'?' selected':'')+'>双面长边</option><option value="shortEdge"'+(r.duplex==='shortEdge'?' selected':'')+'>双面短边</option></select>')
        + '</div>';
    const status = r.error ? '<div class="file-status" style="color:#b4412f">'+escapeHtml(r.error)+'</div>'
      : r.done ? '<div class="file-status">已到达电脑'+(r.pages!=null?' · '+r.pages+' 页':'')+'</div>'
      : '<div class="file-status">等待上传</div>';
    const amount = r.amount != null ? '<div class="file-amount">¥'+Number(r.amount).toFixed(2)+'</div>' : '';
    return '<div class="file-item">'
      + '<div class="file-head"><span class="file-role">'+extOf(f.name)+'</span><span class="file-name">'+escapeHtml(f.name)+'</span>'+spec
      + '<button class="file-remove" type="button" data-remove="'+i+'">移除</button></div>'
      + specs + status + amount + '</div>';
  }).join('');
  list.querySelectorAll('select').forEach((sel) => {
    sel.onchange = () => {
      const i = Number(sel.dataset.i); const k = sel.dataset.k;
      cart[i][k] = sel.value;
      if (k === 'paper') specDefaults(cart[i]);
      cart[i].done = false; cart[i].serverId = ''; cart[i].amount = null; cart[i].error = '';
      render();
    };
  });
  list.querySelectorAll('[data-remove]').forEach((b) => {
    b.onclick = () => { cart.splice(Number(b.dataset.remove), 1); render(); };
  });
}

function checkContact() {
  const nickname = nickEl.value.trim();
  const phone = phoneEl.value.replace(/\\D/g, '');
  if (!nickname) { showError('请先填写昵称，或点「随机」生成一个。'); nickEl.focus(); return null; }
  if (!/^1\\d{10}$/.test(phone)) { showError('手机号需要是 11 位数字，例如 13800138000。'); phoneEl.focus(); return null; }
  return { nickname, phone };
}
function showError(msg) { statusEl.className = 'status err'; statusEl.textContent = msg; }

function clampCopies(value) {
  const n = Math.floor(Number(value));
  return Math.max(1, Math.min(99, Number.isFinite(n) ? n : 1));
}

function syncCopies() {
  copiesEl.value = String(copies);
  copiesEl.disabled = sending;
  copiesMinus.disabled = sending || copies <= 1;
  copiesPlus.disabled = sending || copies >= 99;
  copiesMeta.textContent = copies === 1 ? '1 份' : '共 ' + copies + ' 份';
  collateBox.classList.toggle('show', copies >= 2);
  collateOnBtn.classList.toggle('active', collate);
  collateOffBtn.classList.toggle('active', !collate);
  collateOnBtn.setAttribute('aria-pressed', collate ? 'true' : 'false');
  collateOffBtn.setAttribute('aria-pressed', collate ? 'false' : 'true');
  collateOnBtn.disabled = sending;
  collateOffBtn.disabled = sending;
  collateHint.textContent = collate
    ? '逐份：每一份都从第 1 页打印到最后一页，再打印下一份。'
    : '逐页：先打印完每一页的所有份数，再打印下一页。';
}

function setCopies(value) {
  if (sending) return;
  const next = clampCopies(value);
  if (next === copies) { syncCopies(); return; }
  copies = next;
  if (copies < 2) collate = true;
  const changed = cart.some((r) => r.role !== 'cover' && r.done);
  if (changed) {
    for (const r of cart) {
      if (r.role === 'cover') continue;
      r.done = false; r.serverId = ''; r.amount = null; r.error = '';
    }
    statusEl.className = 'status';
    statusEl.textContent = '份数或打印顺序已修改，请重新点击「上传并打印」。';
  }
  syncCopies();
  render();
}

function setCollate(next) {
  if (sending) return;
  const value = !!next;
  if (value === collate) { syncCopies(); return; }
  collate = value;
  const changed = cart.some((r) => r.role !== 'cover' && r.done);
  if (changed) {
    for (const r of cart) {
      if (r.role === 'cover') continue;
      r.done = false; r.serverId = ''; r.amount = null; r.error = '';
    }
    statusEl.className = 'status';
    statusEl.textContent = '打印顺序已修改，请重新点击「上传并打印」。';
  }
  syncCopies();
  render();
}

copiesEl.oninput = () => {
  copiesEl.value = copiesEl.value.replace(/[^0-9]/g, '').slice(0, 2);
};
copiesEl.onchange = () => setCopies(copiesEl.value);
copiesEl.onblur = () => syncCopies();
copiesMinus.onclick = () => setCopies(copies - 1);
copiesPlus.onclick = () => setCopies(copies + 1);
collateOnBtn.onclick = () => setCollate(true);
collateOffBtn.onclick = () => setCollate(false);

function bindingPayload() {
  const b = currentBinding();
  if (!b) return null;
  const optionId = bindingOptionEl.value || '';
  return { id: b.id, name: b.name, optionId: optionId === '__random__' ? '' : optionId, random: optionId === '__random__' };
}

async function uploadNext() {
  if (sending) return;
  const row = cart.find((r) => !r.done && !r.error);
  if (!row) return;
  const contact = checkContact();
  if (!contact) return;
  sending = true;
  syncCopies();
  row.error = '';
  const fd = new FormData();
  fd.append('nickname', contact.nickname);
  fd.append('phone', contact.phone);
  fd.append('role', row.role);
  fd.append('paper', row.paper);
  fd.append('color', row.color);
  fd.append('duplex', row.duplex);
  fd.append('copies', String(uploadCopies));
  fd.append('collate', uploadCopies >= 2 && uploadCollate ? 'true' : 'false');
  fd.append('file', row.file, row.file.name);
  try {
    const res = await fetch('/api/upload?token=' + encodeURIComponent(token), { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || '传输失败');
    row.done = true; row.serverId = data.file.id; row.pages = data.file.pages; row.amount = data.quote ? data.quote.amount : null;
    statusEl.className = 'status'; statusEl.textContent = '已上传 ' + cart.filter((r) => r.done).length + ' / ' + cart.length;
  } catch (err) {
    row.error = err.message || '上传失败';
  } finally {
    sending = false;
    syncCopies();
    render();
    if (cart.some((r) => !r.done && !r.error)) setTimeout(uploadNext, 150);
    else if (!cart.some((r) => r.role !== 'cover' && !r.done)) quote();
  }
}

async function estimatePages() {
  for (const r of cart) {
    if (r.role === 'cover' || r.pages != null) continue;
    const fd = new FormData();
    fd.append('uid', r.uid);
    fd.append('paper', r.paper);
    fd.append('color', r.color);
    fd.append('duplex', r.duplex);
    fd.append('file', r.file, r.file.name);
    const res = await fetch('/api/estimate?token=' + encodeURIComponent(token), { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || '无法读取文件页数');
    r.pages = Math.max(1, Number(data.pages) || 1);
  }
}

async function quote() {
  const rows = cart.filter((r) => r.role !== 'cover' && r.pages != null);
  if (!rows.length) { showError('先选择文件。'); return; }
  const items = rows.map((r) => ({
    uid: r.uid, paper: r.paper, color: r.color, duplex: r.duplex,
    pages: Number(r.pages) || 1, image: isImageRow(r),
    copies: copies, collate: copies >= 2 ? collate : true,
  }));
  try {
    const res = await fetch('/api/quote?token=' + encodeURIComponent(token), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items, binding: bindingPayload() }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || '计算失败');
    if (Array.isArray(data.items)) rows.forEach((r, i) => { if (data.items[i]) r.amount = data.items[i].amount; });
    render();
    renderTotal(data);
    statusEl.className = 'status'; statusEl.textContent = '价格已更新';
  } catch (err) { showError(err.message || '计算失败'); }
}

let quoting = false;
async function showQuote() {
  if (quoting || sending) return;
  if (!cart.some((r) => r.role !== 'cover')) return showError('先选择文件。');
  quoting = true;
  statusEl.className = 'status'; statusEl.textContent = '正在计算价格…';
  try {
    await estimatePages();
    await quote();
  } catch (err) {
    showError(err.message || '计算失败');
  } finally {
    quoting = false;
  }
}

function renderTotal(data) {
  const rows = (data.items || []).map((it) => {
    const itemCopies = Math.max(1, Number(it.copies) || 1);
    return '<div class="line"><span>'+it.pages+' 页'+(itemCopies > 1 ? ' × '+itemCopies+' 份' : '')+' · '+it.paper+' '+(it.color==='color'?'彩色':'黑白')+' · '+(it.duplex==='simplex'?'单面':it.duplex==='longEdge'?'双面长边':'双面短边')+'</span><b>¥'+Number(it.amount).toFixed(2)+'</b></div>';
  }).join('');
  const bindingCopies = Math.max(1, Number(data.binding && data.binding.copies) || 1);
  const binding = data.binding ? '<div class="line"><span>装订 · '+escapeHtml(data.binding.name)+(data.binding.optionName?'（'+escapeHtml(data.binding.optionName)+'）':'')+(bindingCopies > 1 ? ' × '+bindingCopies+' 份' : '')+'</span><b>¥'+Number(data.binding.price).toFixed(2)+'</b></div>' : '';
  const printedPages = data.printedPages != null ? data.printedPages : data.pages;
  totalEl.innerHTML = rows + binding
    + '<div class="line"><span>打印页数合计</span><b>'+printedPages+' 页</b></div>'
    + '<div class="big">¥'+Number(data.total).toFixed(2)+'</div>'
    + '<p class="hintline" style="text-align:center">最终以柜台确认为准，价格已包含阶梯优惠。</p>';
}

document.getElementById('uploadBtn').onclick = async () => {
  if (!cart.length) return showError('先选择文件。');
  if (quoting) return;
  if (!checkContact()) return;
  if (!cart.some((r) => !r.done && !r.error)) { await quote(); return; }
  uploadCopies = copies;
  uploadCollate = copies >= 2 ? collate : true;
  uploadNext();
};
document.getElementById('quoteBtn').onclick = showQuote;

fillBindings();
syncCopies();
</script>
</body>
</html>`;
}

class ReceiveServer {
  constructor({ onFiles, onLog, resolveDir, quote, getBindings, quoteCart } = {}) {
    this.onFiles = onFiles || (() => {});
    this.onLog = onLog || (() => {});
    this.resolveDir = resolveDir || (() => '');
    this.quote = quote || (async () => null);
    this.getBindings = getBindings || (() => []);
    this.quoteCart = quoteCart || (async () => null);
    this.server = null;
    this.port = 0;
    this.token = makeToken();
    this.url = '';
    this.startedAt = 0;
  }

  info() {
    return {
      running: !!this.server,
      port: this.port,
      token: this.token,
      url: this.url,
      address: lanAddress(),
      startedAt: this.startedAt,
    };
  }

  async start(preferredPort = 18666) {
    if (this.server) return this.info();
    this.token = makeToken();
    const tryPorts = [preferredPort, preferredPort + 1, preferredPort + 2, 18688, 18689, 0];
    let lastError = null;
    for (const p of tryPorts) {
      try {
        const server = http.createServer((req, res) => this.handle(req, res));
        server.keepAliveTimeout = 20000;
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(p, '0.0.0.0', () => {
            server.off('error', reject);
            resolve();
          });
        });
        this.server = server;
        this.port = server.address().port;
        this.startedAt = Date.now();
        this.url = `http://${lanAddress()}:${this.port}/r/${this.token}`;
        this.onLog(`手机传输已启动 ${this.url}`);
        return this.info();
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('无法启动手机传输服务');
  }

  async stop() {
    if (!this.server) return this.info();
    const server = this.server;
    this.server = null;
    this.url = '';
    await new Promise((resolve) => server.close(() => resolve()));
    return this.info();
  }

  handle(req, res) {
    const host = req.headers.host || `127.0.0.1:${this.port}`;
    const url = new URL(req.url || '/', `http://${host}`);
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      });
      res.end(body);
    };

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/r' || url.pathname === `/r/${this.token}`)) {
      let bindings = [];
      try { bindings = this.getBindings() || []; } catch { bindings = []; }
      return send(200, mobilePage(this.token, bindings), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      return send(200, JSON.stringify({ ok: true, running: true, time: Date.now() }), 'application/json; charset=utf-8');
    }
    if (req.method === 'POST' && url.pathname === '/api/upload') {
      if (url.searchParams.get('token') !== this.token) {
        return send(403, JSON.stringify({ ok: false, error: '连接码已失效，请重新扫码。' }), 'application/json; charset=utf-8');
      }
      return this.receive(req, res, send);
    }
    if (req.method === 'POST' && url.pathname === '/api/estimate') {
      if (url.searchParams.get('token') !== this.token) {
        return send(403, JSON.stringify({ ok: false, error: '连接码已失效，请重新扫码。' }), 'application/json; charset=utf-8');
      }
      return this.estimate(req, res, send);
    }
    if (req.method === 'POST' && url.pathname === '/api/quote') {
      if (url.searchParams.get('token') !== this.token) {
        return send(403, JSON.stringify({ ok: false, error: '连接码已失效，请重新扫码。' }), 'application/json; charset=utf-8');
      }
      let body = '';
      req.on('data', (chunk) => { body += chunk.toString('utf8'); if (body.length > 512 * 1024) req.destroy(); });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(body || '{}');
          const result = await this.quoteCart(payload);
          send(200, JSON.stringify({ ok: true, ...result }), 'application/json; charset=utf-8');
        } catch (err) {
          send(400, JSON.stringify({ ok: false, error: err.message || '计算失败' }), 'application/json; charset=utf-8');
        }
      });
      return undefined;
    }
    return send(404, 'Not found');
  }

  estimate(req, res, send) {
    let busboy;
    try {
      busboy = Busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { files: 1, fileSize: 200 * 1024 * 1024 } });
    } catch (err) {
      return send(400, JSON.stringify({ ok: false, error: '无效的估价请求。' }), 'application/json; charset=utf-8');
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-quote-'));
    const meta = { uid: '', paper: 'A4', color: 'mono', duplex: 'longEdge' };
    let target = '';
    let original = '';
    let ext = '';
    let size = 0;
    let rejected = '';
    let pending = 0;
    let parseDone = false;
    let responded = false;

    const cleanup = () => {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    };

    const respond = async () => {
      if (!parseDone || pending > 0 || responded) return;
      responded = true;
      try {
        if (rejected) return send(400, JSON.stringify({ ok: false, error: rejected }), 'application/json; charset=utf-8');
        if (!target) return send(400, JSON.stringify({ ok: false, error: '没有收到文件。' }), 'application/json; charset=utf-8');
        const paper = ['A4', 'A3'].includes(meta.paper) ? meta.paper : 'A4';
        const color = ['color', 'mono'].includes(meta.color) ? meta.color : 'mono';
        const duplex = isImageExt(ext)
          ? 'simplex'
          : (['simplex', 'longEdge', 'shortEdge'].includes(meta.duplex) ? meta.duplex : (paper === 'A3' ? 'shortEdge' : 'longEdge'));
        const file = {
          id: crypto.randomUUID(),
          name: original,
          path: target,
          size,
          ext: ext.replace('.', ''),
          receivedAt: Date.now(),
          source: 'estimate',
          role: 'print',
          requestedPaper: paper,
          requestedColor: color,
          requestedDuplex: duplex,
        };
        const quote = await this.quote([file], { nickname: '', phone: '', paper, color, duplex });
        const pages = Math.max(1, Number(quote?.items?.[0]?.pages ?? file.pages) || 1);
        send(200, JSON.stringify({ ok: true, uid: meta.uid, pages, paper, color, duplex }), 'application/json; charset=utf-8');
      } catch (err) {
        send(400, JSON.stringify({ ok: false, error: err.message || '计算失败' }), 'application/json; charset=utf-8');
      } finally {
        cleanup();
      }
    };

    busboy.on('field', (name, value) => {
      if (Object.prototype.hasOwnProperty.call(meta, name)) meta[name] = String(value || '').slice(0, 40);
    });
    busboy.on('file', (_field, stream, info) => {
      const originalName = safeName(info.filename || 'file');
      const fileExt = path.extname(originalName).toLowerCase();
      if (target) {
        stream.resume();
        return;
      }
      if (!ALLOWED_EXT.has(fileExt)) {
        rejected = `不支持的文件类型：${fileExt || '未知'}`;
        stream.resume();
        return;
      }
      original = originalName;
      ext = fileExt;
      target = path.join(dir, originalName);
      pending += 1;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        pending -= 1;
        respond();
      };
      const out = fs.createWriteStream(target);
      stream.on('data', (chunk) => { size += chunk.length; });
      stream.on('limit', () => { rejected = '文件超过 200 MB 限制。'; });
      stream.pipe(out);
      out.on('finish', done);
      out.on('error', (err) => {
        rejected = err.message;
        done();
      });
    });
    busboy.on('filesLimit', () => { rejected = '一次只能估价一个文件。'; });
    busboy.on('finish', () => {
      parseDone = true;
      respond();
    });
    busboy.on('error', (err) => {
      rejected = err.message;
      parseDone = true;
      respond();
    });
    req.pipe(busboy);
  }

  receive(req, res, send) {
    let busboy;
    try {
      busboy = Busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { files: 12, fileSize: 200 * 1024 * 1024 } });
    } catch (err) {
      return send(400, JSON.stringify({ ok: false, error: '无效的上传请求。' }), 'application/json; charset=utf-8');
    }
    const incoming = [];
    const meta = { nickname: '', phone: '', paper: 'A4', color: 'mono', duplex: '', role: 'print', copies: '1', collate: 'true' };
    let rejected = '';
    let pending = 0;
    let parseDone = false;
    let responded = false;

    const customDir = String(this.resolveDir() || '').trim();
    const dir = customDir || path.join(require('electron').app.getPath('userData'), 'received', new Date().toISOString().slice(0, 10));
    fs.mkdirSync(dir, { recursive: true });

    const respond = async () => {
      if (!parseDone || pending > 0 || responded) return;
      responded = true;

      const fail = (message) => {
        for (const file of incoming) {
          try { fs.unlinkSync(file.path); } catch { /* ignore */ }
        }
        return send(400, JSON.stringify({ ok: false, error: message }), 'application/json; charset=utf-8');
      };

      const nickname = String(meta.nickname || '').trim().slice(0, 20);
      const phone = String(meta.phone || '').replace(/\D/g, '');
      if (!nickname) return fail('请先填写昵称。');
      if (!/^1\d{10}$/.test(phone)) return fail('手机号需要是 11 位数字。');
      if (!['A4', 'A3'].includes(meta.paper)) meta.paper = 'A4';
      if (!['color', 'mono'].includes(meta.color)) meta.color = 'mono';
      if (!['simplex', 'longEdge', 'shortEdge'].includes(meta.duplex)) {
        meta.duplex = meta.paper === 'A3' ? 'shortEdge' : 'longEdge';
      }
      if (!['print', 'cover'].includes(meta.role)) meta.role = 'print';
      const copies = Math.max(1, Math.min(99, Math.floor(Number(meta.copies)) || 1));
      const collate = copies < 2 ? true : !['false', '0', 'off'].includes(String(meta.collate).toLowerCase());

      if (rejected) return fail(rejected);
      if (!incoming.length) return fail('没有收到文件。');

      const file = incoming[0];
      if (meta.role !== 'cover' && isImageExt(file.ext)) meta.duplex = 'simplex';
      file.requestedPaper = meta.paper;
      file.requestedColor = meta.color;
      file.requestedDuplex = meta.duplex;
      file.role = meta.role;
      if (meta.role !== 'cover') {
        file.requestedCopies = copies;
        file.requestedCollate = collate;
      }

      const contact = { nickname, phone, paper: meta.paper, color: meta.color, duplex: meta.duplex, copies, collate };
      let order = null;
      try {
        order = await this.quote(incoming, contact);
      } catch (err) {
        console.error('[receive] quote failed', err);
      }
      try {
        await this.onFiles(incoming, contact, order);
      } catch (err) {
        console.error('[receive] notify failed', err);
      }
      send(200, JSON.stringify({ ok: true, files: incoming, file: incoming[0], order, quote: order, contact }), 'application/json; charset=utf-8');
    };

    busboy.on('field', (name, value) => {
      if (Object.prototype.hasOwnProperty.call(meta, name)) meta[name] = String(value || '').slice(0, 40);
    });

    busboy.on('file', (field, stream, info) => {
      const original = safeName(info.filename || 'file');
      const ext = path.extname(original).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) {
        rejected = `不支持的文件类型：${ext || '未知'}`;
        stream.resume();
        return;
      }
      pending += 1;
      const target = uniquePath(dir, original);
      const out = fs.createWriteStream(target);
      let size = 0;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        pending -= 1;
        respond();
      };
      stream.on('data', (chunk) => { size += chunk.length; });
      stream.on('limit', () => { rejected = '文件超过 200 MB 限制。'; });
      stream.pipe(out);
      out.on('finish', () => {
        if (rejected) {
          try { fs.unlinkSync(target); } catch { /* ignore */ }
          return done();
        }
        incoming.push({
          id: crypto.randomUUID(),
          name: original,
          path: target,
          size,
          ext: ext.replace('.', ''),
          receivedAt: Date.now(),
          source: 'receive',
        });
        done();
      });
      out.on('error', (err) => {
        rejected = err.message;
        done();
      });
    });

    busboy.on('finish', () => {
      parseDone = true;
      respond();
    });
    busboy.on('error', (err) => {
      rejected = err.message;
      parseDone = true;
      respond();
    });

    req.pipe(busboy);
  }
}

module.exports = { ReceiveServer, lanAddress, mobilePage };
