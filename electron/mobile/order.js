'use strict';

const $ = (id) => document.getElementById(id);
document.querySelector('.privacy').lastChild.textContent = location.protocol === 'https:'
  ? '文件通过 HTTPS 加密传到柜台电脑' : '当前为 HTTP 明文传输，请确认网络可信';
const { token, extensions, images, maxFiles, maxBytes, paperDefault } = config;
const bindings = config.bindings.length ? config.bindings : [{ id: 'none', name: '不装订' }];
const choices = {
  paper: { A4: 'A4', A3: 'A3' },
  color: { mono: '黑白', color: '彩色' },
  duplex: { simplex: '单面', longEdge: '双面长边', shortEdge: '双面短边' },
};
const labels = { paper: '纸张', color: '色彩', duplex: '单双面' };
const defaults = { paper: 'A4', color: 'mono', duplex: 'longEdge' };
const cart = [];
let cover = null;
let copies = 1;
let collate = true;
let quote = null;
let revision = 0, timer, pending, failed = false;
$('priceList').hidden = !config.prices;
$('estimateHint').textContent = config.autoQuote ? '选文档后将临时传至柜台读取页数并估价，提交后才下单。' : '';
$('priceList').onclick = () => {
  const line = (name, price, unit, notes) => '<div class="line"><span>' + escapeHtml(name) +
    notes.map(t => '<small>' + escapeHtml(t) + '</small>').join('') + '</span><b>' + money(price) + '/' + escapeHtml(unit) + '</b></div>';
  const rows = config.prices.map(p => {
    const notes = [];
    if (['volume','progressive'].includes(p.mode)) {
      for (const t of p.tiers.filter(t=>t.qty>0).sort((a,b)=>a.qty-b.qty)) {
        notes.push((p.mode==='volume' ? '满 '+t.qty+p.unit+' 全部' : '超过 '+t.qty+p.unit+' 的部分') + '按 '+money(t.price)+'/'+p.unit);
      }
    }
    if (p.discount?.rate>0 && p.discount.rate<=1) notes.push('满 '+money(p.discount.threshold)+' 按 '+Math.round(p.discount.rate*100)+'% 收费');
    return line(p.name,p.price,p.unit,notes);
  });
  for (const b of bindings) if (b.id !== 'none') rows.push(line(b.name,b.price,'份',
    (b.options||[]).map(o=>o.name+' 加收 '+money(o.price))));
  openSheet('价格表', '<p>按文件分别计价，最终金额以柜台确认为准。</p>' + (rows.join('') || '暂无报价项目'));
};
let busy = false;
let requestId = '';
let review = false;
let finished = false;

const money = (value) => '¥' + Number(value).toFixed(2);
const icon = (id) => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const specText = (r) => [r.paper, choices.color[r.color], choices.duplex[r.duplex]].join(' · ');
const sizeText = (n) => n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const binding = () => bindings[$('binding').selectedIndex];
const api = (path) => '/api/' + path + '?token=' + encodeURIComponent(token);
function message(text = '') {
  $('status').textContent = text;
  $('status').hidden = !text;
}
function lock(value) {
  busy = value;
  $('editor').disabled = busy;
  $('progress').hidden = !busy;
  $('progress').removeAttribute('value');
  syncBar();
}
function invalidate() {
  quote = null;
  revision++;
  failed = false;
  clearTimeout(timer);
  if (config.autoQuote && cart.length) timer = setTimeout(refreshQuote, 500);
  requestId = '';
  $('uploadBtn').textContent = '提交订单';
  message();
  render();
}
function syncBar() {
  $('next').hidden = review;
  $('uploadBtn').hidden = !review;
  $('quoteBtn').disabled = $('next').disabled = $('uploadBtn').disabled = busy || !cart.length;
  $('summary').textContent = cart.length ? cart.length + ' 个文件 · ' + copies + ' 份' : '未选择文件';
  $('price').textContent = !config.autoQuote ? '查看清单' : quote ? '预估 ' + money(quote.total) : !cart.length ? '自动估价' : failed ? '点击重试报价' : '估价中…';
}
function syncCopies(value) {
  copies = Math.max(1, Math.min(99, Math.floor(Number(value)) || 1));
  if (copies === 1) collate = true;
  $('copies').value = String(copies);
  $('copiesMinus').disabled = copies <= 1;
  $('copiesPlus').disabled = copies >= 99;
  $('collateBox').hidden = copies < 2;
  $('collateOn').setAttribute('aria-pressed', String(collate));
  $('collateOff').setAttribute('aria-pressed', String(!collate));
  $('collateHint').textContent = collate
    ? '逐份：每一份都从第 1 页打印到最后一页，再打印下一份。'
    : '单面逐页印完全部份数。双面逐张复印，保留每张纸的正反面。';
}
$('copies').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2); };
$('copies').onchange = (e) => { syncCopies(e.target.value); invalidate(); };
$('copiesMinus').onclick = () => { syncCopies(copies - 1); invalidate(); };
$('copiesPlus').onclick = () => { syncCopies(copies + 1); invalidate(); };
$('collateOn').onclick = () => { collate = true; syncCopies(copies); invalidate(); };
$('collateOff').onclick = () => { collate = false; syncCopies(copies); invalidate(); };

function drawSettings(parent, single) {
  const rows = single ? [single] : cart.length ? cart : [defaults];
  const docs = rows.filter((r) => !r.image);
  let duplex;
  parent.innerHTML = Object.keys(choices).map((key) => {
    const targets = key === 'duplex' ? docs : rows;
    const active = targets.length && targets.every((r) => r[key] === targets[0][key]) ? targets[0][key] : '';
    if (key === 'duplex') duplex = active;
    if (!targets.length) return '';
    const options = Object.entries(choices[key]).map(([v, name]) =>
      '<button data-key="' + key + '" data-value="' + v + '" aria-pressed="' + (v === active) + '">' +
      (key === 'color' ? '<i class="swatch ' + v + '"></i>' : '') + name + '</button>').join('');
    return '<div class="row"><span>' + labels[key] + '</span><div class="segments" role="group" aria-label="' + labels[key] + '">' + options + '</div></div>';
  }).join('');
  const hint = [];
  if (docs.length) {
    if (duplex === 'longEdge') hint.push('长边翻页，适合竖版阅读');
    if (duplex === 'shortEdge') hint.push('短边翻页，适合横版阅读');
    if (!duplex) hint.push('文档已分别设置单双面');
  }
  if (docs.length < rows.length) hint.push('图片固定单面');
  if (hint.length) parent.innerHTML += '<p>' + hint.join(' · ') + '</p>';
  parent.onclick = (event) => {
    const btn = event.target.closest('button[data-key]');
    if (!btn || busy) return;
    const { key, value } = btn.dataset;
    for (const r of single ? [single] : [...cart, defaults]) {
      if (key === 'duplex' && r.image) continue;
      if (key === 'paper' && value !== r.paper && !r.image && r.duplex !== 'simplex') r.duplex = paperDefault[value];
      r[key] = value;
    }
    invalidate();
    if (single) drawSettings(parent, single);
  };
}

function openSheet(title, html, action = '关闭') {
  $('sheetTitle').textContent = title;
  $('sheetContent').innerHTML = html;
  $('closeSheet').textContent = action;
  $('sheet').showModal();
}
$('closeSheet').onclick = () => $('sheet').close();
$('sheet').onclick = (e) => {
  if (e.target === $('sheet') && e.clientY < $('sheet').getBoundingClientRect().top) $('sheet').close();
};
function editFile(index) {
  const row = cart[index];
  const move = cart.length > 1 ? '<div class="move"><button id="up">↑ 上移一位</button><button id="down">↓ 下移一位</button></div>' : '';
  openSheet(row.file.name, '<div id="single"></div>' + move, '完成');
  drawSettings($('single'), row);
  if (move) {
    const shift = (delta) => {
      cart.splice(index, 1);
      index += delta;
      cart.splice(index, 0, row);
      invalidate();
      update();
    };
    const update = () => {
      $('sheetTitle').textContent = (index + 1) + ' / ' + cart.length + '  ' + row.file.name;
      $('up').disabled = index === 0;
      $('down').disabled = index === cart.length - 1;
    };
    $('up').onclick = () => shift(-1);
    $('down').onclick = () => shift(1);
    update();
  }
}

function render() {
  $('intro').hidden = !!cart.length;
  $('cart').hidden = !cart.length;
  $('count').textContent = cart.length + ' 个';
  $('limit').textContent = cart.length ? '点文件规格可单独修改或排序' : '每单最多 ' + maxFiles + ' 个文件，单个不超过 200 MB';
  $('scope').textContent = cart.length > 1 ? '修改应用到全部文件' : '';
  $('list').innerHTML = cart.map((r, i) => {
    const thumbnail = r.preview ? '<img alt="" src="' + r.preview + '">' :
      '<span class="type ' + r.ext.slice(1, 4) + '">' + r.ext.slice(1).toUpperCase() + '</span>';
    return '<div class="file">' + thumbnail + '<div class="file-info"><span class="name">' + escapeHtml(r.file.name) + '</span>' +
      '<div class="meta">' + sizeText(r.file.size) + (r.pages ? ' · ' + (r.estimated ? '约 ' : '') + r.pages + ' 页' : '') + '</div>' +
      '<button class="edit" data-edit="' + i + '">' + specText(r) + icon('arrow') + '</button></div>' +
      '<button class="remove" aria-label="移除第 ' + (i + 1) + ' 个文件" data-remove="' + i + '">' + icon('trash') + '</button></div>';
  }).join('');
  $('list').querySelectorAll('img').forEach((img) => {
    img.onerror = () => { img.hidden = true; };
  });
  $('coverPick').textContent = cover ? '替换封面 · ' + cover.name : '＋ 添加封面（图片或 PDF）';
  $('removeCover').hidden = !cover;
  drawSettings($('settings'));
  syncBar();
  if (review) renderReview();
}
$('list').onclick = (e) => {
  const btn = e.target.closest('button');
  if (!btn || busy) return;
  if (btn.dataset.edit != null) return editFile(Number(btn.dataset.edit));
  const [row] = cart.splice(Number(btn.dataset.remove), 1);
  if (row.preview) URL.revokeObjectURL(row.preview);
  invalidate();
};

function addFiles(files, asCover = false) {
  if (busy || review || finished || !files.length) return;
  const errors = [];
  for (const file of files) {
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    const image = images.includes(ext);
    if (!extensions.includes(ext) || (asCover && !image && ext !== '.pdf')) {
      errors.push(file.name + ' 格式不支持' + (/^\.hei[cf]$/.test(ext) ? '，请转为 JPG' : ''));
    } else if (!file.size || file.size > maxBytes) {
      errors.push(file.name + (file.size ? ' 超过 200 MB' : ' 是空文件'));
    } else if (asCover) {
      cover = file;
    } else if (cart.length >= maxFiles) {
      errors.push('每单最多 ' + maxFiles + ' 个文件，请分单提交');
      break;
    } else if (cart.some((r) => r.file.name === file.name && r.file.size === file.size && r.file.lastModified === file.lastModified)) {
      errors.push('已跳过重复文件 ' + file.name);
    } else {
      cart.push({
        ...defaults, file, ext, image, pages: image ? 1 : null, duplex: image ? 'simplex' : defaults.duplex,
        preview: image && !ext.startsWith('.tif') ? URL.createObjectURL(file) : '',
      });
    }
  }
  invalidate();
  if (errors.length) message(errors.slice(0, 2).join('；'));
}
for (const [id, target] of Object.entries({ pick: 'file', add: 'file', album: 'photos', camera: 'photo', coverPick: 'coverFile' })) {
  $(id).onclick = () => $(target).click();
  $(target).onchange = (e) => {
    addFiles(e.target.files, target === 'coverFile');
    e.target.value = '';
  };
}
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => { e.preventDefault(); if (!$('sheet').open) addFiles(e.dataTransfer.files); };

function addOption(el, option) {
  el.add(new Option(option.name + (option.price > 0 ? '  +' + money(option.price) + '/份' : ''), option.id));
}
bindings.forEach((b) => addOption($('binding'), b));
$('finishing').hidden = bindings.length === 1 && bindings[0].id === 'none';
function updateBinding() {
  const b = binding();
  const options = $('bindingOption');
  options.innerHTML = '';
  if (b.options?.length && b.randomOption) options.add(new Option('随机配色，由店员选择', '__random__'));
  (b.options || []).forEach((o) => addOption(options, o));
  options.hidden = !options.length;
  $('cover').hidden = !b.cover;
  const removed = cover && !b.cover;
  if (removed) cover = null;
  invalidate();
  if (removed) message('此装订方式无需封面，已移除封面文件。');
}
$('binding').onchange = updateBinding;
$('bindingOption').onchange = invalidate;
$('removeCover').onclick = () => { cover = null; invalidate(); };
function bindingPayload() {
  const optionId = $('bindingOption').value;
  return { id: binding().id, optionId: optionId === '__random__' ? '' : optionId, random: optionId === '__random__' };
}

function detailMarkup(data) {
  const rows = cart.map((r, i) => {
    const item = data?.items?.[i];
    const pages = item ? (item.estimated ? '约 ' : '') + item.pages + ' 页 × ' + copies + ' 份' : '';
    return '<div class="line"><span>' + escapeHtml(r.file.name) + '<small>' + specText(r) +
      (pages ? ' · ' + pages : '') + '</small></span>' + (item ? '<b>' + money(item.amount) + '</b>' : '') + '</div>';
  });
  const b = data?.binding;
  if (b || (!data && binding().id !== 'none')) {
    const name = b ? [b.name, b.optionName].filter(Boolean).join(' · ') :
      [binding().name, $('bindingOption').selectedOptions[0]?.text].filter(Boolean).join(' · ');
    rows.push('<div class="line"><span>' + escapeHtml(name) + ' × ' + copies + ' 份</span>' + (b ? '<b>' + money(b.price) + '</b>' : '') + '</div>');
  }
  if (cover) rows.push('<div class="line"><span>封面 · ' + escapeHtml(cover.name) + '</span></div>');
  if (finished) {
    const orderInfo = copies + ' 份' + (copies > 1 ? (collate ? ' · 逐份打印' : ' · 逐页打印') : '');
    rows.unshift('<div class="line"><span>打印要求</span><b>' + orderInfo + '</b></div>');
    if (data.note) rows.push('<div class="line"><span>留言 · ' + escapeHtml(data.note) + '</span></div>');
  }
  if (data?.total != null && config.autoQuote) {
    rows.push('<div class="line total"><span>预估合计 · ' + (data.estimated ? '约 ' : '') + data.printedPages + ' 页</span><b>' + money(data.total) + '</b></div>');
    if (data.estimated) rows.push('<p>部分文件暂按 1 页估算，实际页数和费用请向柜台确认。</p>');
    else rows.push('<p>按文件分别计价，最终金额以柜台确认为准。</p>');
  }
  return rows.join('');
}
function renderReview() {
  $('quantity').textContent = copies + ' 份' + (copies > 1 ? (collate ? ' · 逐份打印' : ' · 逐页打印') : '');
  $('details').innerHTML = detailMarkup(quote);
}
let directory=config.areas||[];
let shipping=false;
function optionsFor(id,placeholder,names){
  const select=$(id);
  select.replaceChildren(new Option(placeholder,''));
  names.forEach(name=>select.add(new Option(name,name)));
  select.disabled=!names.length;
}
function resetRoom(){
  $('unitList').value=$('unit').value=$('room').value='';
}
function chooseArea(){
  const area=directory.find(a=>a.name===$('area').value);
  const label=area?.buildingLabel||'楼栋';
  $('buildingLabel').textContent=label;
  $('unitLabel').textContent=area?.unitLabel||'单元';
  const none=area?.unitMode==='none', list=area?.unitMode==='list';
  $('unitField').hidden=none;
  $('unitField').parentElement.classList.toggle('single',none);
  $('unitList').hidden=!list;
  $('unit').hidden=list;
  $('unit').placeholder='选填';
  optionsFor('unitList','不选',area?.units||[]);
  optionsFor('building',area?'请选择'+label:'请先选择小区',area?.buildings||[]);
  resetRoom();
}
function setMethod(delivery){
  shipping=delivery;
  $('phoneHint').textContent=delivery?'配送必填':'自提选填';
  $('pickup').setAttribute('aria-pressed',String(!delivery));
  $('delivery').setAttribute('aria-pressed',String(delivery));
  $('address').hidden=!delivery;
  $('confirmHint').textContent=delivery?'请核对收件地址并保持电话畅通，费用及配送时间以店员确认为准。':'提交后请到柜台确认费用，店员确认后打印。';
  message();
}
function updateDirectory(list){
  const area=$('area').value, building=$('building').value;
  const previous=directory.find(a=>a.name===area);
  directory=list;
  optionsFor('area','请选择小区',list.map(a=>a.name));
  $('delivery').disabled=!list.length;
  $('areaHint').textContent=list.length?'':'门店暂未开放配送，当前仅支持到店自提。';
  const current=list.find(a=>a.name===area);
  if(current)$('area').value=area;
  if(current && JSON.stringify(previous)===JSON.stringify(current) && current.buildings.includes(building)){
    optionsFor('building','请选择楼栋',current.buildings);
    $('building').value=building;
  }else chooseArea();
  // 已选配送时不静默切成自提，必须由客户重新确认。
}
async function refreshDirectory(){
  try{
    const res=await fetch(api('areas'),{cache:'no-store'});
    if(!res.ok)return;
    const list=await res.json();
    if(!finished && JSON.stringify(list)!==JSON.stringify(directory))updateDirectory(list);
  }catch{ /* 网络短暂中断时保留已填内容，提交时由柜台再次校验。 */ }
}
$('pickup').onclick=()=>setMethod(false);
$('delivery').onclick=()=>setMethod(true);
$('area').onchange=chooseArea;
$('building').onchange=resetRoom;
$('unitList').onchange=()=>{$('unit').value=$('unitList').value;$('room').value=''};
updateDirectory(directory);
function switchPage(next) {
  if(next)refreshDirectory();
  review = next;
  $('setup').hidden = next;
  $('review').hidden = !next;
  $('uploadBtn').textContent = requestId ? '重试提交' : '提交订单';
  message();
  render();
  window.scrollTo(0, 0);
}
$('next').onclick = () => switchPage(true);
$('back').onclick = () => switchPage(false);
$('review').oninput = () => message();
// 本地只记住自愿保存的姓名，手机号和地址不回填，不凭此关联会员。
const memoryKey = config.siteKey + ':name';
try {
  const saved = localStorage.getItem(memoryKey);
  if (saved) { $('customerName').value=saved; $('rememberName').checked=true; }
} catch {}
$('rememberName').onchange=()=>{
  if (!$('rememberName').checked) try { localStorage.removeItem(memoryKey); } catch {}
};
function checkContact() {
  const customerName = $('customerName').value.trim();
  const phone = $('phone').value.replace(/[\s()-]/g, '').replace(/^(?:\+86|0086)/, '');
  if (!customerName) { message('请填写姓名。'); $('customerName').focus(); return; }
  if ((shipping||$('phone').value.trim())&&!/^1\d{10}$/.test(phone)) { message('请填写 11 位手机号。'); $('phone').focus(); return; }
  if(shipping){
    for(const [key,label] of [['area','请选择配送小区。'],['building','请选择'+$('buildingLabel').textContent+'。'],['room','请填写房号。']]){
      if(!$(key).value.trim()){message(label);$(key).focus();return;}
    }
  }
  return { customerName, phone };
}

// XHR reports actual upload progress. After the bytes arrive, the desktop still needs to read the documents.
function post(path, body, id) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', api(path));
    xhr.responseType = 'json';
    xhr.timeout = 300000;
    if (id) xhr.setRequestHeader('X-Order-Id', id);
    if (typeof body === 'string') xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (!id || !e.lengthComputable) return;
      const pct = Math.floor(100 * e.loaded / e.total);
      $('progress').value = pct;
      if (id) message(pct === 100 ? '柜台正在读取文件，请稍候…' : '正在上传整单 · ' + pct + '%');
    };
    xhr.onload = () => {
      if (xhr.status === 200 && xhr.response?.ok) resolve(xhr.response);
      else reject(new Error(xhr.response?.error || '请求失败，请重试。'));
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error(id ? '未收到回执，请检查 Wi-Fi 后重试本单。' : '无法连接柜台，请检查 Wi-Fi 后重试。'));
    xhr.send(body);
  });
}
// 复用正在读取的页数。改份数或排序后，旧请求不能覆盖新报价。
function refreshQuote() {
  if (!config.autoQuote || busy || finished || !cart.length || quote) return;
  const version = revision;
  if (pending?.version === version) return pending.task;
  const current = () => version === revision && !finished && !busy;
  const task = (async () => {
    try {
      for (const r of cart.slice()) {
        if (!current()) return;
        if (r.pages != null) continue;
        if (!r.reading) {
          const fd = new FormData();
          fd.append('file', r.file, r.file.name);
          r.reading = post('estimate', fd).finally(() => { delete r.reading; });
        }
        const result = await r.reading;
        r.pages = result.pages;
        r.estimated = result.estimated;
      }
      if (!current()) return;
      const items = cart.map(r => ({
        paper:r.paper, color:r.color, duplex:r.duplex, pages:r.pages, estimated:r.estimated,
        image:r.image, copies, collate,
      }));
      const result = await post('quote', JSON.stringify({items, binding:bindingPayload()}));
      if (current()) { quote = result; render(); }
    } catch (err) {
      if (current()) { failed = true; syncBar(); }
    } finally {
      if (pending?.version === version) pending = null;
    }
  })();
  pending = { version, task };
  return task;
}
async function showQuote() {
  if (busy || finished || !cart.length) return;
  if (!config.autoQuote) return openSheet('打印清单', detailMarkup(null));
  clearTimeout(timer);
  const version = revision;
  await refreshQuote();
  if (busy || finished || revision !== version || $('sheet').open) return;
  if (quote) openSheet('费用明细', detailMarkup(quote));
  else message('暂时无法估价，请刷新或向柜台确认。');
}
$('quoteBtn').onclick = showQuote;

async function submit() {
  if (!cart.length || busy || finished) return;
  const contact = checkContact();
  if (!contact) return;
  lock(true);
  message('正在准备上传…');
  try {
    const fd = new FormData();
    fd.append('fulfillment',shipping?'delivery':'pickup');
    if(shipping)for(const key of ['area','building','unit','room'])fd.append(key,$(key).value.trim());
    fd.append('name', contact.customerName);
    fd.append('phone', contact.phone);
    fd.append('note', $('note').value.trim());
    fd.append('copies', String(copies));
    fd.append('collate', String(collate));
    fd.append('binding', JSON.stringify(bindingPayload()));
    const specs = cart.map(({ paper, color, duplex }) => ({ paper, color, duplex, role: 'print' }));
    if (cover) specs.push({ role: 'cover' });
    fd.append('specs', JSON.stringify(specs));
    for (const r of cart) fd.append('file', r.file, r.file.name);
    if (cover) fd.append('file', cover, cover.name);
    if (!requestId) requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
    const { order } = await post('upload', fd, requestId);
    if ($('rememberName').checked) try { localStorage.setItem(memoryKey,contact.customerName); } catch {}
    finished = true;
    $('editor').hidden = $('dock').hidden = true;
    $('success').hidden = false;
    $('orderNo').textContent = order.no;
    if(shipping)$('receiptHint').textContent='配送订单已提交，请保留订单号并保持电话畅通。';
    for(const id of ['customerName','phone','area','building','unit','unitList','room','note'])$(id).value='';
    $('receipt').innerHTML = detailMarkup(order);
    window.scrollTo(0, 0);
  } catch (err) {
    if(shipping)refreshDirectory();
    message(err.message);
    $('uploadBtn').textContent = '重试提交';
    if (config.autoQuote && !quote) { failed = true; syncBar(); }
  } finally { lock(false); }
}
$('uploadBtn').onclick = submit;
$('again').onclick = () => location.reload();

async function checkConnection() {
  const label = $('connection');
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 5000);
  try {
    const res = await fetch(api('status'), { signal: control.signal });
    if (res.ok && !finished && (await res.json()).pricingKey !== config.pricingKey && (config.autoQuote || config.prices)) {
      // 保留已选文件、份数和取件资料，撤下旧报价，不自动刷新丢失购物车。
      revision++; clearTimeout(timer); quote=null; config.prices=null; config.autoQuote=false;
      $('priceList').hidden=true;
      $('estimateHint').textContent='门店价格设置已更改，本单金额请向柜台确认。';
      if ($('sheet').open && ['价格表','费用明细'].includes($('sheetTitle').textContent)) $('sheet').close();
      for (const id of ['binding','bindingOption']) {
        for (const option of $(id).options) option.text=option.text.split('  +¥')[0];
      }
      for (const b of bindings) { delete b.price; for (const o of b.options||[]) delete o.price; }
      render();
    }
    label.textContent = res.ok ? '已连接柜台' : '请重新扫码';
    label.classList.toggle('off', !res.ok);
  } catch {
    label.textContent = '连接中断';
    label.classList.add('off');
  } finally { clearTimeout(timer); }
}
window.addEventListener('online', checkConnection);
window.addEventListener('offline', checkConnection);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkConnection(); });
setInterval(() => { if (!document.hidden && !finished) checkConnection(); }, 20000);
syncCopies(1);
updateBinding();
checkConnection();
