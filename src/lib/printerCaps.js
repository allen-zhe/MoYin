const PAPER_MM = {
  A4: [210, 297],
  A3: [297, 420],
  A5: [148, 210],
  B5: [182, 257],
  Letter: [215.9, 279.4],
  '5寸': [89, 127],
  '6寸': [102, 152],
  '7寸': [127, 178],
  '8寸': [152, 203],
};

const PAPER_ALIASES = {
  '5寸': ['5寸', '3.5 X 5', '9 X 13', '9X13'],
  '6寸': ['6寸', '4 X 6', '10 X 15', '4X6', '10X15'],
  '7寸': ['7寸', '5 X 7', '13 X 18', '5X7', '13X18'],
  '8寸': ['8寸', '6 X 8', '15 X 20', '6X8', '15X20'],
};

const INCH = 100;

function paperMatches(cap, name) {
  const paper = String(name || '').toUpperCase();
  if (!cap) return false;
  const capName = String(cap.name || '').toUpperCase();
  // Windows B5 使用 JIS 182×257 mm，不能把 ISO B5 (176×250) 当成同一纸型。
  if (paper==='B5' && !cap.width && !cap.height) return /\bB5\b/.test(capName) && !capName.includes('ISO');
  if (paper!=='B5' && capName.includes(paper)) return true;
  if ((PAPER_ALIASES[paper] || []).some((alias) => capName.includes(alias))) return true;
  const mm = PAPER_MM[paper];
  if (!mm) return false;
  const w = Math.round((mm[0] / 25.4) * INCH);
  const h = Math.round((mm[1] / 25.4) * INCH);
  return (Math.abs(cap.width - w) <= 8 && Math.abs(cap.height - h) <= 8)
    || (Math.abs(cap.width - h) <= 8 && Math.abs(cap.height - w) <= 8);
}

export function isVirtualPrinter(printer) {
  if (printer?.virtual) return true;
  const name = String(printer?.name || printer?.displayName || '');
  return /microsoft\s+(print\s+to\s+pdf|xps)|onenote|send\s+to|fax|adobe\s+pdf|pdf24|cutepdf|dopdf|moprint/i.test(name);
}

export function supportsDuplex(printer,paper) {
  const caps=printer?.capabilities;
  if(!caps)return true;
  if(!caps.canDuplex)return false;
  return !Array.isArray(caps.duplexPapers) || caps.duplexPapers.includes(paper);
}

export function choosePrinter(item, printers) {
  if (!printers?.length) return '';
  if(printers.some(p=>p.managed)) printers=printers.filter(p=>!p.virtual);
  if(!printers.length)return "";
  const physical = printers.filter((p) => p.capabilities && !isVirtualPrinter(p));
  const candidates = physical.length ? physical : printers.filter((p) => p.capabilities);
  if (!candidates.length) return (printers.find((p) => p.isDefault) || printers[0]).name;
  const paperOk = (p) => supportsPaper(p, item.paper);
  const colorOk = (p) => item.color === 'color'
    ? !!p.capabilities.supportsColor
    : !p.capabilities.supportsColor;
  const duplexOk = (p) => !item.duplex || item.duplex === 'simplex' || supportsDuplex(p,item.paper);

  // Never choose a printer that cannot feed the requested paper if any
  // capable printer exists. This keeps A3 jobs off A4-only mono printers.
  const paperPool = candidates.filter(paperOk);
  const pool = paperPool.filter(p => duplexOk(p) && (item.color !== 'color' || p.capabilities.supportsColor));
  if (!pool.length) return '';
  const exactColor = pool.filter(colorOk);
  const colorFallback = pool.filter((p) => !!p.capabilities.supportsColor);
  const source = exactColor.length ? exactColor : (colorFallback.length ? colorFallback : pool);
  const score = (p) => (colorOk(p) ? 100 : 0) + (paperOk(p) ? 50 : 0) + (duplexOk(p) ? 20 : 0) + (p.isDefault ? 5 : 0);
  return source.slice().sort((a, b) => score(b) - score(a))[0]?.name || '';
}

export function assignPrintersToItems(items, printers) {
  let changed = false;
  const next = (items || []).map((item) => {
    if (item.printer) return item;
    const printer = choosePrinter(item, printers);
    if (!printer) return item;
    changed = true;
    return { ...item, printer };
  });
  return { items: next, changed };
}

export function printerFor(printers, name) {
  if (!printers?.length) return null;
  if (name) {
    const found = printers.find(p=>p.name===name) || printers.find(p=>!p.managed && p.displayName===name);
    if (found) return found;
    return null;
  }
  if(printers.some(p=>p.managed))return printers.find(p=>p.isDefault&&!p.virtual)||null;
  return printers.find((p) => p.isDefault) || printers[0];
}

// WF-3720 通用驱动枚举了 A2/A3 等虚拟表单，实际进纸宽度只有 216mm。
function limitedWidth(printer) {
  return (!printer?.managed||!printer.capabilities) && /\bWF[- ]?3720\b/i.test([printer?.name,printer?.displayName,printer?.driverName].join(' '));
}

export function supportsPaper(printer, paper) {
  if(printer?.managed&&!printer.virtual&&printer.capabilities?.papers)return printer.capabilities.papers.some(p=>p.name===paper);
  if (limitedWidth(printer) && ['A2','A3'].includes(String(paper).toUpperCase())) return false;
  const caps = printer?.capabilities;
  if (!caps || !Array.isArray(caps.papers) || !caps.papers.length) return true;
  return caps.papers.some((p) => paperMatches(p, paper));
}

export function maxPaperName(printer) {
  const caps = printer?.capabilities;
  if (!caps?.papers?.length) return '';
  for (const label of ['A3', 'A4', 'A5']) {
    if (supportsPaper(printer, label)) return label;
  }
  let best = caps.papers[0];
  for (const p of caps.papers) {
    if (p.width * p.height > best.width * best.height) best = p;
  }
  return `${Math.round(best.width / INCH * 25.4)}×${Math.round(best.height / INCH * 25.4)} mm`;
}

export function capabilitySummary(printer,paper) {
  const caps = printer?.capabilities;
  if(!printer)return '未启用或设备已断开';
  if (!caps) return '驱动能力未知';
  const color = caps.supportsColor ? '彩色' : '黑白';
  const duplex = paper ? (supportsDuplex(printer,paper)?paper+' 可双面':paper+' 仅单面') : caps.canDuplex ? '支持双面' : '仅单面';
  if(printer.managed&&!printer.virtual)return [color,paper&&!supportsPaper(printer,paper)?'不支持 '+paper:duplex,caps.papers.map(p=>p.name).join('/')].join(' · ');
  const max = maxPaperName(printer);
  return `${color} · ${duplex}${max ? ` · 最大 ${max}` : ''}`;
}

// 手动双面仅改变送纸方式。保留档位的纸型、颜色、翻边、计价单位与阶梯价。
export const manualMode = item=>!!(item?.manualDuplex && item.duplex && item.duplex!=='simplex');
export function outputChoices(item,printers){
  return printers.flatMap(p=>{
    const normal={name:p.name,value:p.name,label:p.displayName||p.name,manual:false};
    if(!item.duplex || item.duplex==='simplex' || isVirtualPrinter(p) ||
       !validateItem({...item,printer:p.name,duplex:'simplex',manualDuplex:false},printers).ok)return [normal];
    const manual={...normal,manual:true,label:normal.label+'（手动双面）'};
    if(!supportsDuplex(p,item.paper))return [manual];
    if(!p.capabilities&&!manualMode(item))return [normal];
    // 额外选项的标识只在下拉框使用，向驱动发送真实 Windows 队列名。
    return [normal,{...manual,value:'manual://'+p.name}];
  });
}
export function outputValue(item,printers){
  if(!item.printer)return '';
  const selected=outputChoices(item,printers).find(p=>p.name===item.printer&&p.manual===manualMode(item));
  return selected?.value??'unavailable://';
}
export function outputPatch(item,printers,value){
  const p=outputChoices(item,printers).find(p=>p.value===value);
  return {printer:p?.name||value,manualDuplex:!!p?.manual};
}
export function validateItem(item, printers) {
  const explicit = item?.printer ? printers?.find((p) => p.name === item.printer) : null;
  if (item?.printer && !explicit) {
    return { ok: false, error: `打印项目指定的打印机「${item.printer}」未启用或已断开，请在打印机管理中检查。` };
  }
  const printer = explicit || printerFor(printers, item?.printer);
  const caps = printer?.capabilities;
  if (!printer) return { ok: false, error: '没有可用的打印机。' };
  if (!supportsPaper(printer, item.paper)) {
    const issues = [item.paper + ' 超出纸张范围'];
    if (item.color === 'color' && caps?.supportsColor === false) issues.push('黑白机无法彩印');
    return { ok:false, printer, error: (printer.displayName || printer.name) + '：' + issues.join('，') + '。请选择其他设备。' };
  }
  if(manualMode(item)&&isVirtualPrinter(printer))return {ok:false,error:'手动双面请选择实体打印机'};
  if (!caps) return { ok: true, printer, unknown: true };

  if (item.color === 'color' && !caps.supportsColor) {
    return {
      ok: false,
      printer,
      error: `打印项「${item.name || ''}」是彩色，但打印机「${printer.displayName}」是黑白机。请在打印设置里把该项目改成黑白，或换成彩色打印机。`,
    };
  }
  if (item.duplex && item.duplex !== 'simplex' && !manualMode(item) && !supportsDuplex(printer,item.paper)) {
    return { ok: false, printer, error: `打印机「${printer.displayName}」不支持 ${item.paper} 自动双面，请选择单面或更换打印机。` };
  }
  return { ok: true, printer };
}

export function validateLabelPaper(printers, printerName, paper, width, height) {
  if (paper==='custom' && !(Number(width)>=10 && Number(height)>=10)) return {ok:false,error:'自定义纸张宽高至少为 10 mm'};
  if (printerName && !printers.some(p => p.name === printerName)) return {ok:false,error:'标签打印机已不可用，请重新选择'};
  const printer = printerFor(printers, printerName);
  if (limitedWidth(printer) && (paper === 'A3' || (paper === 'custom' && Math.min(width,height)>216))) return {ok:false,error:'WF-3720 最大进纸宽度为 216 mm'};
  const caps = printer?.capabilities;
  if (!printer) return { ok: false, error: '没有可用的标签打印机。' };
  if (!caps) return { ok: true, printer };
  if (paper && paper !== 'auto' && paper !== 'custom' && !supportsPaper(printer, paper)) {
    return { ok: false, printer, error: `标签打印机「${printer.displayName}」不支持 ${paper}。` };
  }
  if (paper === 'custom') {
    if(printer.managed && !printer.virtual && !caps.papers.some(p=>{
      const dimensions=PAPER_MM[p.name];
      return dimensions && Math.min(width,height)<=dimensions[0]+1 && Math.max(width,height)<=dimensions[1]+1;
    })) return {ok:false,error:'自定义纸张超出门店设置的纸张范围'};
    const mmW = Number(width) || 0;
    const mmH = Number(height) || 0;
    if (caps.maxWidth && caps.maxHeight) {
      const maxW = Math.round(caps.maxWidth / INCH * 25.4);
      const maxH = Math.round(caps.maxHeight / INCH * 25.4);
      if (mmW > maxW + 1 || mmH > maxH + 1) {
        return { ok: false, printer, error: `标签尺寸超过打印机最大纸张（${maxW}×${maxH} mm）。` };
      }
    }
  }
  return { ok: true, printer };
}
