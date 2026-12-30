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
  return {name:file.name,printer:item?.printer,paper:item?.paper,color:item?.color,duplex:item?.duplex,
    copies,pages,range:range || '全部',sheets:sheetsFor(pages,item?.duplex)*copies};
}

export function sheetData(stack, item, settings) {
  const data = labelDataForStack(stack,item,settings);
  const rows = stack.files.filter(f=>f.role!=='cover').map(f=>f.ticketRow || f.lastTicket ||
    rowFor(f,item,f.requestedCopies || 1,filePages(f)));
  const details = stack.delivery || {};
  return {...data,estimated:stack.estimated,hideCustomer:settings.labelFields?.contact===false,hideAmount:settings.labelFields?.amount===false,rows,short:details.code || data.short,phone:details.phone ?? stack.phone ?? '',
    address:details.address || '',method:details.method || (details.address?'配送':'到店自提'),note:details.note ?? stack.receiveOrder?.note ?? '',
    fileCount:rows.length,files:rows.slice(0,4).map(r=>r.name),
    pages:rows.reduce((n,r)=>n+r.pages*r.copies,0),sheets:rows.reduce((n,r)=>n+r.sheets,0)};
}

// 保留旧版明确指定的设备。未配置的订单页随正文走。
export const followsBody = s => s.labelFollow ?? !s.labelPrinter;
export function labelTarget(settings,stack,printers) {
  const follow = followsBody(settings);
  const device = follow ? stack.sheetPrinters?.at(settings.labelOrder==='last'?-1:0) || stack.printedPrinter : settings.labelPrinter;
  const paper = settings.labelPaper === 'auto' ? 'A4' : settings.labelPaper || 'A4';
  if (follow && !device) return {error:'请先选择正文打印机或关闭跟随正文'};
  const check = validateLabelPaper(printers,device,paper,settings.labelWidth,settings.labelHeight);
  if (!check.ok) return check;
  if (check.printer.virtual) return {error:'请选择实际打印机'};
  if (settings.labelColor && check.printer.capabilities?.supportsColor === false) return {error:'该订单页打印机不支持彩色'};
  return {paper,device:check.printer.name};
}

// 订单页是独立的单面任务。相同规格优先选绑定该设备的档位。
export function sheetQuote(s,stack,items,route) {
  if (!s.labelPaid || stack.labelCharged) return {fee:0};
  const color=s.labelColor?'color':'mono';
  const rates=items.filter(i=>i.paper===route.paper && i.color===color && i.duplex==='simplex');
  const rate=rates.find(i=>i.printer===route.device) || rates.find(i=>!i.printer) || rates[0];
  if (!rate) return {fee:0,error:'当前方案缺少'+(route.paper==='custom'?'自定义纸张':route.paper)+(s.labelColor?'彩色':'黑白')+'单面档位，请添加档位或关闭订单页收费'};
  return {fee:printCost([1],rate,1).amount,rate};
}

const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function sheetSize(s) {
  const size=s.labelPaper==='custom' ? [Number(s.labelWidth)||210,Number(s.labelHeight)||297] :
    s.labelPaper==='A3' ? [297,420] : s.labelPaper==='B5' ? [182,257] : s.labelPaper==='A5' ? [148,210] : [210,297];
  if(s.labelOrientation==='landscape') size.reverse();
  return size;
}

export function layoutKey(s) {
  return (s.labelTemplate==='compact'?'compact':'sheet')+'-'+sheetSize(s).join('x');
}

// 保存相对自然排版的毫米位移，文件条数变化时下方区块仍会随表格顺延。
export function sheetHtml(d,qr,s) {
  const offsets=s.labelOffsets?.[layoutKey(s)] || {};
  const styles=Object.entries(offsets).filter(([key,p])=>/^[a-z]+$/.test(key) &&
    Number.isFinite(p?.x) && Number.isFinite(p?.y)).map(([key,p])=>
      '[data-part="'+key+'"]{translate:'+p.x+'mm '+p.y+'mm}').join('');
  const html=s.labelTemplate==='compact'?labelPageHtml(d,qr,s,s.labelPosition):fullSheet(d,qr,s);
  return html.replace('</style>',()=>styles+'</style>');
}

function fullSheet(d,qr,s) {
  const size=sheetSize(s);
  const fields=s.labelFields || {};
  const cell=v=>'<td>'+esc(v)+'</td>';
  const pic=/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(s.labelPicture||'') ? s.labelPicture : '';
  // 只重排已知字段，模板中的列名不直接拼入 HTML。
  const ordered=(key,list)=>{
    const keys=s.labelOffsets?.[layoutKey(s)]?.[key]?.columns;
    if(!Array.isArray(keys))return list;
    const rank=([id])=>keys.includes(id)?keys.indexOf(id):keys.length;
    return list.sort((a,b)=>rank(a)-rank(b));
  };
  const cols=ordered('files',[
    ['name','文件名称',r=>r.name],['paper','纸张',r=>r.paper],['color','颜色',r=>r.color==='color'?'彩色':'黑白'],
    ['duplex','单双面',r=>r.duplex==='simplex'?'单面':r.duplex==='shortEdge'?'双面短边':'双面长边'],
    ['layout','版面',r=>r.layout || '1合1'],['range','范围',r=>r.range],['pages','每份页数',r=>r.pages],
    ['sheets','用纸',r=>r.sheets],['copies','份数',r=>r.copies]
  ].filter(([k])=>fields[k]!==false || k==='name'));
  const phone=s.labelMask!==false ? String(d.phone || '').replace(/(\d{3})\d+(\d{4})/,'$1****$2') : d.phone;
  const contact=ordered('contact',[['customer','姓名',d.customer],['phone','手机号',phone],['method','配送方式',d.method],['address','详细地址',d.address]]);
  const heading=([key,title])=>'<th data-column="'+key+'"'+(key==='name'?' style="width:32%"':key==='address'?' style="width:40%"':'')+'>'+title+'</th>';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page{size:${size[0]}mm ${size[1]}mm;margin:0}
  *{box-sizing:border-box}body{margin:0;padding:4%;color:#161616;font:${Math.min(16,Math.max(7,+s.labelFont||10))}pt/1.6 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
  [data-part]:not(table){width:fit-content;max-width:100%}header{display:flex;justify-content:space-between;align-items:center}h1{font-size:2em;margin:0}h2{font-size:1.25em;margin:0}
  table{width:100%;border-collapse:collapse;margin:4mm 0;font-size:.87em;table-layout:fixed}
  th,td{padding:1.5mm .6mm;border:1px solid #aaa;text-align:center}th{background:#eee}tr,footer,header{break-inside:avoid}
  footer{margin-top:6mm;}footer div{margin:auto;text-align:center;white-space:pre-wrap}img{display:block;margin:auto;max-width:100%}
  </style></head><body><header><div><h1 data-part="code">${esc(d.short)} 【${esc(d.method)}】</h1><h2 data-part="shop">${esc(d.shop)}</h2>
  <div data-part="summary">${d.estimated?'预估 · ':''}文件 ${d.fileCount} 个　正文 ${d.pages} 面　用纸 ${d.sheets} 张</div><div data-part="time">打印时间　${esc(formatDate(d.printedAt))}</div></div>
  ${fields.qr!==false && qr ? '<div data-part="qr" style="text-align:center"><img width="98" src="'+esc(qr)+'">订单摘要</div>':''}</header>
  ${fields.contact!==false ? '<table data-part="contact"><tr>'+contact.map(heading).join('')+'</tr><tr>'+contact.map(c=>cell(c[2])).join('')+'</tr></table>':''}
  <table data-part="files"><thead><tr>${cols.map(heading).join('')}</tr></thead>
  <tbody>${d.rows.map(r=>'<tr>'+cols.map(c=>cell(c[2](r))).join('')+'</tr>').join('')}</tbody></table>
  ${fields.note!==false?'<div data-part="note">备注　'+esc(d.note||'无')+'</div>':''}
  ${fields.amount!==false?'<p data-part="amount">'+(d.estimated?'预计金额 ':'订单金额 ')+money(d.amount)+(d.fee?'　含订单页 '+money(d.fee):'')+'</p>':''}
  <footer><div data-part="footer">${esc(s.labelFooter ?? '')}</div>${pic?'<img data-part="picture" style="margin-top:4mm;width:'+Math.max(10,Math.min(100,Number(s.labelImageWidth)||65))+'%;max-height:85mm;object-fit:contain" src="'+pic+'">':''}</footer></body></html>`;
}
