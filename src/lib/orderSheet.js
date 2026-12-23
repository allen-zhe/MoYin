import { filePages, parsePageRange, sheetsFor, formatDate, money } from './format.js';
import { requestedSpecOf, requestedPrintOf, fileMatchesItem } from './specs.js';
import { validateItem, validateLabelPaper } from './printerCaps.js';
import { printCost } from './printRun.js';
import { labelDataForStack, labelPageHtml } from './label.js';

// 先补全所有逐文件请求，再统一预检。匹配不到不能偷偷退到第一个档位。
export function planFiles(files, items, printers, fallback, range = '') {
  return files.filter(f=>f.role !== 'cover').map(file=>{
    const spec = requestedSpecOf(file);
    const matches = items.filter(i=>fileMatchesItem(file,i) === true);
    const item = file.configId ? items.find(i=>i.id===file.configId)
      : spec ? matches.find(i=>validateItem(i,printers).ok && !validateItem(i,printers).printer.virtual) || matches[0] : fallback;
    const request = requestedPrintOf(file);
    const copies = Math.max(1,Math.min(99,Math.floor(Number(file.localCopies || request?.copies || 1))));
    const pages = range ? parsePageRange(range,filePages(file)).length : filePages(file);
    const check = item && validateItem(item,printers);
    const error = !item ? '找不到对应档位' : !check.ok ? check.error : check.printer.virtual ? '检查机不能用于自动出纸'
      : !pages ? '页码范围为空' : file.pageError ? '无法读取页数，请先检查文件' : '';
    return {file,item,copies,pages,range,collate:request?.collate ?? true,error,
      amount:item ? printCost([pages],item,copies).amount : 0};
  });
}

export function rowFor(file,item,copies,pages,range) {
  return {name:file.name,paper:item?.paper,color:item?.color,duplex:item?.duplex,
    copies,pages,range:range || '全部',sheets:sheetsFor(pages,item?.duplex)*copies};
}

export function sheetData(stack, item, settings) {
  const data = labelDataForStack(stack,item,settings);
  const rows = stack.files.filter(f=>f.role!=='cover').map(f=>f.ticketRow || f.lastTicket ||
    rowFor(f,item,f.requestedCopies || 1,filePages(f)));
  const details = stack.delivery || {};
  return {...data,estimated:stack.estimated,hideCustomer:settings.labelFields?.contact===false,hideAmount:settings.labelFields?.amount===false,rows,short:details.code || data.short,phone:details.phone ?? stack.phone ?? '',
    address:details.address || '',method:details.method || '自取',note:details.note ?? stack.receiveOrder?.note ?? '',
    fileCount:rows.length,files:rows.slice(0,4).map(r=>r.name),
    pages:rows.reduce((n,r)=>n+r.pages*r.copies,0),sheets:rows.reduce((n,r)=>n+r.sheets,0)};
}

export function labelTarget(settings,stack,printers) {
  const device = settings.labelFollow ? stack.printedPrinter : settings.labelPrinter;
  const paper = settings.labelPaper === 'auto' ? 'A4' : settings.labelPaper || 'A4';
  if (settings.labelFollow && !device) return {error:'请先选择正文打印机或关闭跟随正文'};
  const check = validateLabelPaper(printers,device,paper,settings.labelWidth,settings.labelHeight);
  if (!check.ok) return check;
  if (check.printer.virtual) return {error:'请选择实际打印机'};
  if (settings.labelColor && check.printer.capabilities?.supportsColor === false) return {error:'该订单页打印机不支持彩色'};
  return {paper,device:check.printer.name};
}

export function labelFee(settings,stack) {
  return settings.labelPaid && !stack.labelCharged ? Math.min(9999,Math.max(0,Math.round((Number(settings.labelPrice)||0)*100)/100)) : 0;
}

const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function sheetHtml(d, qr, s) {
  if (s.labelTemplate === 'compact') return labelPageHtml(d,qr,s,s.labelPosition);
  const fields=s.labelFields || {};
  const cell=v=>'<td>'+esc(v)+'</td>';
  const size=s.labelPaper==='custom' ? [Number(s.labelWidth)||210,Number(s.labelHeight)||297] :
    s.labelPaper==='A3' ? [297,420] : s.labelPaper==='B5' ? [182,257] : s.labelPaper==='A5' ? [148,210] : [210,297];
  if(s.labelOrientation==='landscape') size.reverse();
  const pic=/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(s.labelPicture||'') ? s.labelPicture : '';
  const cols=[
    ['name','文件名称',r=>r.name],['paper','纸张',r=>r.paper],['color','颜色',r=>r.color==='color'?'彩色':'黑白'],
    ['duplex','单双面',r=>r.duplex==='simplex'?'单面':r.duplex==='shortEdge'?'双面短边':'双面长边'],
    ['layout','版面',r=>r.layout || '1合1'],['range','范围',r=>r.range],['pages','每份页数',r=>r.pages],
    ['sheets','用纸',r=>r.sheets],['copies','份数',r=>r.copies]
  ].filter(([k])=>fields[k]!==false || k==='name');
  const phone=s.labelMask!==false ? String(d.phone || '').replace(/(\d{3})\d+(\d{4})/,'$1****$2') : d.phone;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page{size:${size[0]}mm ${size[1]}mm;margin:0}
  *{box-sizing:border-box}body{margin:0;padding:4%;color:#161616;font:${Math.min(16,Math.max(7,+s.labelFont||10))}pt/1.6 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
  header{display:flex;justify-content:space-between;align-items:center}h1{font-size:2em;margin:0}h2{font-size:1.25em;margin:0}
  table{width:100%;border-collapse:collapse;margin:4mm 0;font-size:.87em;table-layout:fixed}
  th,td{padding:1.5mm .6mm;border:1px solid #aaa;text-align:center}th{background:#eee}tr,footer,header{break-inside:avoid}
  footer{margin-top:6mm;text-align:center;white-space:pre-wrap}img{display:block;margin:auto;max-width:100%}
  </style></head><body><header><div><h1>${esc(d.short)} 【${esc(d.method)}】</h1><h2>${esc(d.shop)}</h2>
  ${d.estimated?'预估 · ':''}文件 ${d.fileCount} 个　正文 ${d.pages} 面　用纸 ${d.sheets} 张<br>打印时间　${esc(formatDate(d.printedAt))}</div>
  ${fields.qr!==false && qr ? '<div style="text-align:center"><img width="98" src="'+esc(qr)+'">订单摘要</div>':''}</header>
  ${fields.contact!==false ? '<table><tr><th>姓名</th><th>手机号</th><th>配送方式</th><th style="width:40%">详细地址</th></tr><tr>'+[d.customer,phone,d.method,d.address].map(cell).join('')+'</tr></table>':''}
  <table><thead><tr>${cols.map(([k,t])=>'<th'+(k==='name'?' style="width:32%"':'')+'>'+t+'</th>').join('')}</tr></thead>
  <tbody>${d.rows.map(r=>'<tr>'+cols.map(c=>cell(c[2](r))).join('')+'</tr>').join('')}</tbody></table>
  ${fields.note!==false?'备注　'+esc(d.note||'无'):''}
  ${fields.amount!==false?'<p>'+(d.estimated?'预计金额 ':'订单金额 ')+money(d.amount)+(d.fee?'　含订单页 '+money(d.fee):'')+'</p>':''}
  <footer>${esc(s.labelFooter ?? '')}${pic?'<img style="margin-top:4mm;width:'+Math.max(10,Math.min(100,Number(s.labelImageWidth)||65))+'%;max-height:85mm;object-fit:contain" src="'+pic+'">':''}</footer></body></html>`;
}
