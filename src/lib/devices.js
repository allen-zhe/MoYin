import { supportsPaper, isVirtualPrinter, validateItem, choosePrinter } from './printerCaps.js';

export const papers=['A4','A3','A5','B5','Letter','5寸','6寸','7寸','8寸'];
// 旧版只有整机双面标志。只推断 A4，其余纸型须商家逐项确认。
function upgrade(d) {
  const {duplex, ...device}=d;
  const selected=d.duplexPapers ?? (duplex?['A4']:[]);
  return {...device,duplexPapers:d.papers.filter(k=>selected.includes(k))};
}

export function suggested(p) {
  const known=p.capabilities?.papers?.length;
  return upgrade({name:p.name,alias:p.displayName||p.name,enabled:!isVirtualPrinter(p),
    papers:known?papers.filter(k=>supportsPaper(p,k)):['A4'],
    color:!!p.capabilities?.supportsColor, duplex:!!p.capabilities?.canDuplex});
}

// 以 Windows 队列名绑定，别名只用于显示。新设备需手动加入，缺席设备保留配置。
export function deviceRows(raw, config) {
  const rows=raw.filter(p=>!p.virtual).map(p=>{
    const saved=config?.devices.find(d=>d.name===p.name);
    return saved || {...suggested(p),...(config?{enabled:false}:{})};
  });
  return rows.concat((config?.devices||[]).filter(d=>!rows.some(r=>r.name===d.name))).map(upgrade);
}

// 老版本已有打印档位，但未必保存过门店清单。此时只恢复显式绑定的实体队列。
export function resolveDevices(raw,state){
  const config=state?.settings?.printerList;
  if(config && Array.isArray(config.devices))return config;
  const bound=new Set((state?.schemes||[]).flatMap(s=>s.items.map(i=>i.printer)).filter(Boolean));
  if(state?.settings?.labelPrinter)bound.add(state.settings.labelPrinter);
  const devices=raw.filter(p=>bound.has(p.name)&&!isVirtualPrinter(p)).map(suggested);
  const preferred=devices.find(d=>raw.some(p=>p.isDefault&&p.name===d.name))||devices[0];
  return {inferred:true,defaultName:preferred?.name,devices,pdfCheck:false};
}

export function storePrinters(raw, config) {
  if(!config)return [];
  const active=[];
  for(const p of raw){
    if(p.virtual){if(config.pdfCheck)active.push({...p,managed:true});continue}
    const d=config.devices.find(d=>d.name===p.name);
    if(!d?.enabled)continue;
    // 未配置时，驱动还未返回的参数保持未知，不能把所有档位都强行改成黑白。
    if(config.inferred && !p.capabilities){
      active.push({...p,managed:true,isDefault:p.name===config.defaultName});
      continue;
    }
    const {duplexPapers}=upgrade(d);
    active.push({...p,displayName:d.alias,managed:true,isDefault:p.name===config.defaultName,
      capabilities:{...p.capabilities,supportsColor:d.color,canDuplex:duplexPapers.length>0,duplexPapers,papers:d.papers.map(name=>({name}))}});
  }
  return active;
}

export function saveDevices(state,raw,config,match) {
  const list=storePrinters(raw,config).filter(p=>!p.virtual);
  const changedDefault=state.settings.printerList?.defaultName!==config.defaultName;
  const schemes=state.schemes.map(s=>({...s,items:s.items.map(i=>{
    // DEVMODE 是某一驱动的二进制首选项，默认队列改变后不可跨机沿用。
    if(!i.printer && changedDefault && i.devmode)i={...i,devmode:''};
    if(!match || i.printer && (raw.some(p=>p.virtual&&p.name===i.printer)||validateItem(i,list).ok))return i;
    const printer=choosePrinter(i,list);
    return printer && printer!==i.printer?{...i,printer,manualDuplex:false,devmode:''}:i;
  })}));
  return {...state,schemes,settings:{...state.settings,printerList:config,printerAssignVersion:1,colorFixVersion:1}};
}
