import { APP_VERSION } from '../lib/constants.js';
import { fulfillment } from '../lib/delivery.js';
import { useEffect, useMemo, useState, useRef } from 'react';
import {
  X, Printer, FolderOpen, Tags, Tag, ChevronDown, FileText, Check, Scissors, LayoutGrid, GripVertical,
  Trash2, Plus, Minus, Layers3, ListOrdered, SlidersHorizontal, Info,
} from 'lucide-react';
import { FileThumb } from './FileThumb.jsx';
import { Modal, Toggle, Select, Button } from './ui.jsx';
import { formatBytes, formatDate, money, stackAmount, parsePageRange, filePages } from '../lib/format.js';
import { planFiles, rowFor } from '../lib/orderSheet.js';
import { printCost } from '../lib/printRun.js';
import { isVirtualPrinter, manualMode, outputChoices, outputValue, outputPatch, printerFor, capabilitySummary, validateItem } from '../lib/printerCaps.js';
import { shouldMergePrint } from '../lib/print.js';
import {
  commonRequestedPrint, commonRequestedSpec, fileMatchesItem, findItemForSpec, itemSpecOf,
  normalizePrintOptions, printRequestMatches, printSpecText, requestedPrintOf, requestedSpecOf, specText,
} from '../lib/specs.js';

export function StackDetail({
  stack, duplicates, hashes, schemes=[], schemeId, schemeDisabled, onScheme, items, printers, settings, onPlan, onFileConfig, onClose, onPrint, onPrintLabel, onUpdateStack,
  onUpdateItem, onReveal, onRemoveFile, onAddFiles, onArchive, onCustomer, onDelivery, onOpenQueue, onOpenPreferences, onOpenImposition, onDropPaths, onReorderItems, onReorderFiles, onMarkPaid, notify,
}) {
  const order = stack.receiveOrder;
  const printable = (stack.files || []).filter((f) => f.role !== 'cover');
  const groups = new Map();
  for (const file of printable) {
    const spec = requestedSpecOf(file);
    if (!spec) continue;
    const label = specText(spec);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(file.id);
  }
  const initialPhonePrint = commonRequestedPrint(stack.files || []);
  const [selected, setSelected] = useState(() => new Set(printable.map((f) => f.id)));
  const [itemId, setItemId] = useState(() => {
    const match = findItemForSpec(items, commonRequestedSpec(stack.files || []));
    return match?.id || stack.itemId || items[0]?.id || '';
  });
  const [manual,setManual]=useState(null);
  const drag = useRef(null);
  const [dropTarget,setDropTarget] = useState(null);
  function endDrag() {
    drag.current = null;
    setDropTarget(null);
  }
  const [specWarning, setSpecWarning] = useState(null);
  const [copies, setCopies] = useState(() => initialPhonePrint?.copies || 1);
  const [collate, setCollate] = useState(() => initialPhonePrint?.collate ?? true);
  const [pageRange, setPageRange] = useState('');
  const [zoom, setZoom] = useState(1);
  const [fileCtx, setFileCtx] = useState(null);
  const item = items.find((i) => i.id === itemId) || items.find(i=>i.id===stack.itemId) || items[0];
  useEffect(()=>{
    if(!items.some(i=>i.id===itemId))setItemId(item?.id||'');
    setManual(null);setSpecWarning(null);
  },[schemeId]);
  const selectedFiles = (stack.files || []).filter((f) => selected.has(f.id));
  const mixed = groups.size > 1 && !commonRequestedSpec(selectedFiles) && selectedFiles.length > 1;
  const allSelected = printable.length > 0 && printable.every((f) => selected.has(f.id));

  // Merge policy follows the current selection: images merge by default, any
  // PDF/text file defaults to per-file jobs so documents never get concatenated.
  const [mergeOverride, setMergeOverride] = useState(null);
  const mergePrint = mergeOverride === null ? shouldMergePrint(selectedFiles) : mergeOverride;
  let pageCounts = [];
  let rangeError = '';
  try {
    pageCounts = selectedFiles.map((f) => pageRange.trim() ? parsePageRange(pageRange, filePages(f)).length : filePages(f));
  } catch (err) { rangeError = err.message; }
  const totalPages = pageCounts.reduce((sum, n) => sum + n, 0);
  const jobs = rangeError ? [] : planFiles(selectedFiles,items,printers,item,pageRange);
  const usePlan = !!order || selectedFiles.some(f=>f.configId||f.localCopies||requestedSpecOf(f));
  const jobError = jobs.find(j=>j.error);
  const cost = jobs.reduce((n,j)=>n+j.amount,0);
  function selectedTicket(){
    if(rangeError || !jobs.length || jobs.some(j=>!j.item || !j.pages))return notify(rangeError || '请选择有有效配置和页码的正文','warn');
    const files=jobs.map(j=>({...j.file,ticketRow:rowFor(j.file,j.item,usePlan?j.copies:copies,j.pages,pageRange)}));
    const routeItem=jobs.at(settings.labelOrder==='last'?-1:0).item;
    onPrintLabel({...stack,files,quoteAmount:usePlan?cost:estimate.amount,
      printedPrinter:routeItem.printer || printerFor(printers,'')?.name});
  }
  // 先选实际设备，再从能在它上面输出的双面档位中取价格。绝不回退到单面单价。
  const ratesFor=p=>items.filter(i=>['shortEdge','longEdge'].includes(i.duplex)&&validateItem({...i,printer:p.name,manualDuplex:true},printers).ok);
  const manualDevices=printers.filter(p=>!isVirtualPrinter(p)&&ratesFor(p).length);
  const manualCounts=mergePrint?[totalPages]:pageCounts;
  const device=manualDevices.find(p=>p.name===manual?.device);
  const rates=device?ratesFor(device):[];
  const rate=rates.find(i=>i.id===manual?.rate);
  const manualItem=rate?{...rate,printer:device.name,manualDuplex:true}:null;
  function chooseManual(p,previous){
    const list=ratesFor(p);
    const match=list.find(i=>i.id===previous?.id)||list.find(i=>i.paper===previous?.paper&&i.color===previous?.color&&i.duplex==='longEdge')||
      list.find(i=>i.paper===previous?.paper&&i.color===previous?.color);
    setManual({device:p.name,rate:match?.id||''});
  }
  const estimate = printCost(mergePrint ? [totalPages] : pageCounts, item, copies);
  useEffect(() => { setMergeOverride(null); }, [selected]);

  const autoAdjustForSelection = (next) => {
    const picked = (stack.files || []).filter((f) => next.has(f.id));
    const spec = commonRequestedSpec(picked);
    if (spec) {
      const match = findItemForSpec(items, spec);
      if (match && match.id !== itemId) setItemId(match.id);
    }
    const requestedPrint = commonRequestedPrint(picked);
    if (requestedPrint) {
      setCopies(requestedPrint.copies);
      setCollate(requestedPrint.collate);
    }
  };
  const toggleFile = (id) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
    if (next.size) autoAdjustForSelection(next);
  };
  const selectAll = () => {
    const next = allSelected ? new Set() : new Set(printable.map((f) => f.id));
    setSelected(next);
    if (!allSelected && next.size) autoAdjustForSelection(next);
  };

  // Use the actual drop target, not React's previous selection. A pending warning
  // keeps this exact batch, even when new files arrive while it is open.
  function submit(batch) {
    const files = batch.ids.map(id => stack.files.find(f => f.id === id));
    const target = items.find(i => i.id === batch.targetId);
    if (!target || files.some(f => !f)) return notify('文件或档位已变化，请重新选择','warn');
    onPrint?.(files,target,batch.options);
  }
  function handlePrint(files=selectedFiles, target=item, dropped=false) {
    if (!files.length || !target) return notify('请选择文件和打印档位','warn');
    const check = validateItem(target,printers);
    if (!check.ok) return notify(check.error,'error');
    if (pageRange.trim()) {
      try { for (const f of files) parsePageRange(pageRange,filePages(f)); }
      catch (err) { return notify(err.message,'error'); }
    }
    const options = {...normalizePrintOptions(copies,collate),pageRange,skipBlank:!!stack.skipBlank,
      mergePrint:mergeOverride ?? shouldMergePrint(files)};
    const batch = {ids:files.map(f=>f.id),targetId:target.id,options};
    const mismatches = [];
    for (const file of files) {
      if (fileMatchesItem(file,target) === false)
        mismatches.push({type:'spec',file,requested:requestedSpecOf(file)});
      const request = requestedPrintOf(file);
      if (request && !printRequestMatches(request,copies,collate))
        mismatches.push({type:'print',file,requested:request});
      if (dropped && ((file.configId && file.configId !== target.id) ||
          (file.localCopies && Number(file.localCopies) !== options.copies))) {
        const preset=items.find(i=>i.id===file.configId);
        mismatches.push({type:'local',file,requested:[file.configId && (preset?.name || '原档位已移除'),
          file.localCopies && file.localCopies+' 份'].filter(Boolean).join(' · ')});
      }
    }
    if (mismatches.length) {
      setSpecWarning({mismatches,batch,currentSpec:itemSpecOf(target),currentPrint:options,targetName:target.name});
      return;
    }
    submit(batch);
  }
  function dragOverItem(e,cfg) {
    if (!drag.current || !e.dataTransfer.types.includes('application/x-moprint-file')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect='copy';
    setDropTarget(cfg.id);
  }
  function dropFiles(e,cfg) {
    const batch=drag.current;
    if (!batch) return;
    e.preventDefault();
    e.stopPropagation();
    endDrag();
    if (batch.from!==e.dataTransfer.getData('application/x-moprint-file') || batch.scheme!==schemeId) return;
    const files=printable.filter(f=>batch.ids.has(f.id));
    if (!files.length) return notify('封面不参与正文拖放打印','warn');
    if (files.length!==batch.ids.size) return notify('文件已变化，请重新拖动','warn');
    setItemId(cfg.id);
    handlePrint(files,cfg,true);
  }

  return (
    <>
      <div className="detail-overlay" onDragEnd={endDrag}>
        <div className="detail-modal" role="dialog" aria-modal="true" aria-label={`${stack.title} 文件详情`}>
        <header className="detail-head">
          <div className="detail-title-wrap">
            <div>
              <h2>{stack.title} <button className="customer-link" disabled={stack.archived} onClick={onCustomer} title="选择客户">{stack.customer || '散客'} ▾</button> <button className="customer-link" onClick={onDelivery} disabled={stack.archived} title={stack.delivery?.address||'本单取件方式'}>{fulfillment(stack.delivery)} ▾</button></h2>
              <p>
                {stack.files?.length || 0} 个文件 · {formatBytes((stack.files || []).reduce((s, f) => s + (f.size || 0), 0))}
                <span className="dot-sep">·</span>
                最近更新 {formatDate(stack.updatedAt || stack.createdAt)}
                {stack.memberLinked && <span className="detail-paid">会员</span>}
                {['paid', 'collected'].includes(stack.payment) && <span className="detail-paid">已收款</span>}
              </p>
            </div>
          </div>
          <div className="detail-head-tools">
            <button type="button" className="soft-btn" onClick={() => onOpenQueue?.()}>
              <Printer size={16} /> 本机打印
            </button>
            <button type="button" className="soft-btn" onClick={() => onOpenPreferences?.(item?.printer || '', item)}>
              首选项
            </button>
            <label className="scheme-inline">
              <span>价格方案</span>
              <Select value={schemeId} disabled={schemeDisabled||schemes.length<2} onChange={e=>onScheme(e.target.value,item?.id)} aria-label="价格方案">
                {schemes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </label>
            <label className="scheme-inline">
              <span>打印档位</span>
              <Select value={item?.id||''} onChange={(e) => setItemId(e.target.value)} aria-label="打印档位">
                {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </Select>
            </label>
            <div className="mini-switch-row" title="跳过 PDF 中的空白页">
              <span>跳过空白页</span>
              <Toggle checked={!!stack.skipBlank} onChange={(v) => onUpdateStack?.(stack.id, { skipBlank: v })} label="跳过空白页" />
            </div>
            <div className="mini-switch-row" title="关闭窗口后清理已打印的文件记录">
              <span>关闭时清理已打印</span>
              <Toggle checked={!!stack.cleanupPrinted} onChange={(v) => onUpdateStack?.(stack.id, { cleanupPrinted: v })} label="关闭时清理已打印" />
            </div>
            <div className="zoom-control">
              <span>小</span>
              <input type="range" min="0.8" max="1.5" step="0.1" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="缩略图大小" />
              <span>大</span>
            </div>
            <button type="button" className="modal-close" onClick={onClose} aria-label="关闭堆叠详情"><X size={19} /></button>
          </div>
        </header>

        {order && (
          <div className="phone-order">
            <b>手机订单 {order.no}</b>
            {order.copies && <span>{order.copies} 份{order.copies > 1 ? (order.collate ? ' · 逐份' : ' · 逐页') : ''}</span>}
            {order.binding && <span>{[order.binding.name, order.binding.optionName].filter(Boolean).join(' · ')}（装订费 {money(order.binding.price)}，柜台另计）</span>}
            {order.estimated && <span>部分页数为估算，请核对</span>}
            {stack.delivery?.address&&<span>配送 · {stack.delivery.address}</span>}
            {(stack.delivery?.note??order.note) && <strong>留言　{stack.delivery?.note??order.note}</strong>}
          </div>
        )}
        {stack.files?.some(f=>f.convertError)&&<details style={{padding:'6px 16px',maxHeight:125,overflow:'auto',color:'var(--text)'}}>
          <summary style={{cursor:'pointer'}}>文件转换异常 · <b className="error-version">当前墨印 v{APP_VERSION}</b> · 查看详情</summary>
          {stack.files.filter(f=>f.convertError).map(f=><p key={f.id} style={{whiteSpace:'pre-wrap',userSelect:'text'}}>{f.name} · {f.convertError}</p>)}
        </details>}
        <div className="detail-items">
          {items.map((cfg, idx) => (
            <div
              key={cfg.id}
              className={`detail-item ${cfg.id === item?.id ? 'active' : ''} ${dropTarget === cfg.id ? 'print-target' : ''}`}
              onDragOverCapture={e=>dragOverItem(e,cfg)}
              onDropCapture={e=>dropFiles(e,cfg)}
              onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDropTarget(id=>id===cfg.id?null:id)}}
              role="button"
              tabIndex={0}
              onClick={() => setItemId(cfg.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setItemId(cfg.id); } }}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
              onDrop={(e) => {
                e.preventDefault();
                const from = e.dataTransfer.getData('application/x-moprint-config');
                if (from) onReorderItems?.(from, cfg.id);
              }}
            >
              {dropTarget===cfg.id && drag.current && <span className="print-target-note">
                {drag.current.ids.size ? (validateItem(cfg,printers).ok ?
                  '松开打印 '+drag.current.ids.size+' 个文件 · 各 '+copies+' 份' : '此档位不可用') : '封面不参与正文打印'}
              </span>}
              <span className="detail-item-no">{idx + 1}</span>
              <span className="detail-item-name">{cfg.name}</span>
              <button
                type="button"
                className="detail-item-grip"
                draggable
                title="拖动调整顺序"
                aria-label="拖动调整打印选项顺序"
                onClick={(e) => e.stopPropagation()}
                onDragStart={(e) => { e.dataTransfer.setData('application/x-moprint-config', cfg.id); e.dataTransfer.effectAllowed = 'move'; }}
              >
                <GripVertical size={13} />
              </button>
              <span className="detail-item-printer">
                <Printer size={11} />
                <select
                  className="detail-printer-select"
                  value={outputValue(cfg,printers)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => { e.stopPropagation(); if(validateItem({...cfg,...outputPatch(cfg,printers,e.target.value)},printers).ok)setItemId(cfg.id); onUpdateItem?.(cfg.id, outputPatch(cfg,printers,e.target.value)); }}
                  title={manualMode(cfg)?cfg.paper+' · 手动双面 · 需翻纸':capabilitySummary(printerFor(printers, cfg.printer),cfg.paper)}
                >
                  <option value="">{printers.some(p=>p.managed)?'门店默认':'系统默认'}</option>
                  {outputValue(cfg,printers)==='unavailable://' && <option hidden disabled value="unavailable://">请重新选择</option>}
                  {outputChoices(cfg,printers).map(p=><option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </span>
              <span className="detail-item-cap" style={!validateItem(cfg, printers).ok ? {color:'#ba3325'} : undefined}>{!validateItem(cfg, printers).ok && '不匹配 · '}{manualMode(cfg)?cfg.paper+' · 手动双面 · 需翻纸':capabilitySummary(printerFor(printers, cfg.printer),cfg.paper)}</span>
              <span className="detail-item-meta">
                <span>{cfg.paper} · {manualMode(cfg)?'手动双面':cfg.duplex === 'simplex' ? '单面' : cfg.duplex === 'shortEdge' ? '双面短边翻转' : '双面长边翻转'}</span>
                <b>{money(cfg.price)}<em>/{cfg.unit || '面'}</em></b>
              </span>
            </div>
          ))}
        </div>

        <div className="detail-files-head">
          <label className="check-all">
            <input type="checkbox" checked={allSelected} onChange={selectAll} />
            <span>{printable.length < stack.files.length ? '全选正文' : '全选'}</span>
          </label>
          {printable.some((f) => Number(f.printed) > 0) && printable.some((f) => !Number(f.printed)) &&
            <button type="button" className="link-btn" onClick={() => {
              const next = new Set(printable.filter((f) => !Number(f.printed)).map((f) => f.id));
              setSelected(next);
              setPageRange('');
              autoAdjustForSelection(next);
            }}>只选未打印</button>}
          {groups.size > 1 ? (
            <div className="spec-groups" aria-label="按手机规格选中文件">
              按规格选中
              {[...groups].map(([label, ids]) => (
                <button type="button" key={label}
                  aria-pressed={selectedFiles.length === ids.length && ids.every((id) => selected.has(id))}
                  onClick={() => {
                    const next = new Set(ids);
                    setSelected(next);
                    setPageRange('');
                    autoAdjustForSelection(next);
                  }}>
                  {label}（{ids.length}）
                </button>
              ))}
            </div>
          ) : <span>勾选后拖到上方档位打印 · 拖未勾选的只打印该文件 · 拖到其他文件可排序</span>}
          {settings.duplicateHighlight && !stack.archived && stack.files.some(f=>f.path&&!hashes?.has(f.path)) &&
            <span role="status">正在核对文件内容…</span>}
          <span className="detail-file-count">已选 {selectedFiles.length} / {stack.files?.length || 0}</span>
        </div>

        <div
          className="detail-files-wrap"
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
          onDrop={(e) => {
            e.preventDefault();
            const paths = Array.from(e.dataTransfer.files || []).map((f) => window.cloudPrint.getPathForFile(f)).filter(Boolean);
            if (paths.length) onDropPaths?.(paths, stack.id);
          }}
        >
          {stack.files?.length ? (
            <div className="detail-file-grid" style={{ '--thumb-scale': zoom }}>
              {stack.files.map((file) => {
                const picked = selected.has(file.id);
                const duplicate = duplicates?.get(file.id);
                const planned=jobs.find(j=>j.file.id===file.id);
                const match = picked ? fileMatchesItem(file, usePlan ? planned?.item : item) : null;
                const requested = requestedSpecOf(file);
                const requestedPrint = requestedPrintOf(file);
                const specClass = match === true ? 'spec-ok' : match === false ? 'spec-bad' : '';
                return (
                <div
                  key={file.id}
                  className={`detail-file ${picked ? 'selected' : ''} ${specClass} ${duplicate ? duplicate.kind===2 ? 'same-name' : 'is-duplicate' : ''}`}
                  onClick={() => toggleFile(file.id)}
                  draggable
                  onDragStart={(e) => {
                    const batch=file.role==='cover'?[]:picked?printable.filter(f=>selected.has(f.id)):[file];
                    drag.current={from:file.id,scheme:schemeId,ids:new Set(batch.map(f=>f.id))};
                    e.dataTransfer.setData('application/x-moprint-file', file.id);
                    e.dataTransfer.effectAllowed = 'copyMove';
                  }}
                  onDragEnd={endDrag}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-moprint-file')) {
                      e.stopPropagation();
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                    }
                  }}
                  onDrop={(e) => {
                    const from = e.dataTransfer.getData('application/x-moprint-file');
                    if (!from || !onReorderFiles) return;
                    e.preventDefault();
                    e.stopPropagation();
                    endDrag();
                    onReorderFiles(stack.id, from, file.id);
                  }}
                  onContextMenu={(e) => {
                    if (!(file.printed > 0) || ['paid', 'collected'].includes(stack.payment)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setFileCtx({ x: Math.min(e.clientX, window.innerWidth - 180), y: Math.min(e.clientY, window.innerHeight - 80), file });
                  }}
                  onDoubleClick={(e) => { e.stopPropagation(); window.cloudPrint.openFile(file.path).catch(() => {}); }}
                  role="checkbox"
                  aria-checked={picked}
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleFile(file.id); } }}
                >
                  <div className="detail-file-top">
                    <span className="file-drag-handle" title="拖动调整文件顺序"><GripVertical size={12} /></span>
                    <span className={`check-dot ${picked ? 'on' : ''} ${match === true ? 'ok' : match === false ? 'bad' : ''}`}>{picked ? <Check size={12} /> : null}</span>
                    <span className={`ext-badge ext-${String(file.ext).toLowerCase()}`}>{String(file.ext).toUpperCase()}</span>
                    <span className="detail-file-name" title={file.name}>{file.name}</span>
                    <button type="button" className="detail-file-remove" title="从堆叠中移除" onClick={(e) => { e.stopPropagation(); onRemoveFile?.(stack.id, file.id); }}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  {duplicate && <div className="duplicate-note" title={duplicate.title}>
                    <b>{duplicate.label}</b>
                    <span>{duplicate.text}{duplicate.more>0?' 等 '+(duplicate.more+1)+' 处':''}</span>
                  </div>}
                  <div className="detail-thumb-wrap">
                    <FileThumb file={file} width={440} />
                    {Number(file.printed) > 0 ? <span className="file-print-stamp">已打印 {file.printed} 份</span> : null}
                  </div>
                  {file.role!=='cover' && <div className="file-options" onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
                    <select title="此文件的打印档位" value={file.configId||''} onChange={e=>onFileConfig(stack.id,file.id,{configId:e.target.value})}>
                      <option value="">{requested?'按手机要求':'跟随当前档位'}{planned?.item?' · '+planned.item.name:''}</option>
                      {items.map(i=><option key={i.id} value={i.id}>{i.name} · {printerFor(printers,i.printer)?.displayName||'设备不可用'}</option>)}
                    </select>
                    <input title="此文件份数，留空跟随默认值" type="number" min="1" max="99" placeholder={String(requestedPrint?.copies||1)} value={file.localCopies||''} onChange={e=>onFileConfig(stack.id,file.id,{localCopies:e.target.value?Math.max(1,Math.min(99,Math.floor(+e.target.value))):null})}/>份
                    {planned?.error && <small>{planned.error}</small>}
                  </div>}
                  <div className="detail-file-meta">
                    {settings.duplicateHighlight && hashes?.get(file.path)===null &&
                      <span title="无法读取文件，仍会按路径和文件名检查">未核对内容</span>}
                    <span>{formatBytes(file.size)}</span>
                    <span>{(file.pages || 1)} 页</span>
                    <span>{formatDate(file.addedAt || stack.createdAt, false)}</span>
                    {file.role === 'cover' ? <span className="file-spec-badge">封面</span> : null}
                    {requested ? <span className="file-spec-badge">{specText(requested)}</span> : null}
                    {requestedPrint ? <span className="file-spec-badge phone-print-badge">{printSpecText(requestedPrint)}</span> : null}
                  </div>
                </div>
                );
              })}
            </div>
          ) : (
            <div className="detail-empty">
              <FileText size={34} strokeWidth={1.3} />
              <h3>这个堆叠还没有文件</h3>
              <p>把文件拖到窗口，或点击下方按钮添加。</p>
              <Button variant="primary" icon={Plus} disabled={stack.archived} title={stack.archived ? '请先恢复堆叠' : '添加文件'} onClick={() => onAddFiles?.(stack.id)}>添加文件</Button>
            </div>
          )}
        </div>

        <footer className="detail-foot">
          <div className="detail-foot-top">
            <div className="detail-summary">
              <b>{stack.title}</b>
              {usePlan && <span className="summary-amount">逐文件 · 已选 {jobs.length} 个 · {jobs.reduce((n,j)=>n+j.pages*j.copies,0)} 面 · {money(cost)} {jobError && ' · '+jobError.error}</span>}
              {!usePlan && <><span>· 已选 {selectedFiles.length} 个文件 · {copies} 份 · 共 {totalPages} 页</span>
              {mixed ? <span className="chip chip-warn">含不同规格，请按规格分组打印</span> : (
                <span className="summary-amount">预估打印费 {money(estimate.amount)} <em>（每份 {estimate.count} {item?.unit || '面'} × {copies} 份）</em></span>
              )}
              {item ? <span className="summary-config">· {item.name} · {printerFor(printers,item.printer)?.displayName || '请重新选择打印机'}</span> : null}
              </>}
              {(stack.delivery?.phone??stack.phone) && <span className="summary-config">· 手机 {stack.delivery?.phone??stack.phone}</span>}
              {stack.quoteAmount != null ? <span className="summary-config">· 手机整单预估 {money(stack.quoteAmount)}</span> : null}
              {stack.coverage ? <span className="summary-config">· 覆盖率 {(stack.coverage * 100).toFixed(1)}%</span> : null}
            </div>
            <div className="detail-print-controls">
              <div className="mini-switch-row" title="开启后逐份打印。关闭时单面逐页、双面逐张，保留正反面顺序。">
                <span>逐份打印</span>
                <Toggle checked={collate} onChange={setCollate} label="逐份打印" />
                <em className="merge-hint">{collate ? '逐份' : item?.duplex === 'simplex' ? '逐页' : '逐张'}</em>
              </div>
              <div className="mini-switch-row merge-print-switch" title="开启后多个文件合并成一个打印任务；关闭后按文件顺序逐个发送。含 PDF 时默认关闭，纯图片默认开启。">
                <span>合并打印</span>
                <Toggle checked={mergePrint} onChange={(v) => setMergeOverride(v)} label="合并打印" />
                <em className="merge-hint">{mergePrint ? '多文件合一' : '逐文件发送'}</em>
              </div>
              <label className="inline-field">
                <span>页码</span>
                <input value={pageRange} onChange={(e) => setPageRange(e.target.value)} placeholder="全部" title="对每个文件分别选页，例如 1,3-5" aria-invalid={!!rangeError} aria-label="页码范围" />
              </label>
              <label className="inline-field copies-field">
                <span>打印份数</span>
                <div className="quick-copy-chips">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <button key={n} type="button" className={copies === n ? 'active' : ''} onClick={() => setCopies(n)}>{n}</button>
                  ))}
                </div>
                <div className="stepper small">
                  <button type="button" onClick={() => setCopies(Math.max(1, copies - 1))} aria-label="减少份数"><Minus size={12} /></button>
                  <input value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(99, Number(e.target.value.replace(/\D/g, '')) || 1)))} aria-label="份数" />
                  <button type="button" disabled={copies >= 99} onClick={() => setCopies(copies + 1)} aria-label="增加份数"><Plus size={12} /></button>
                </div>
              </label>
              {usePlan && <button type="button" className="primary-print-btn plan-print" disabled={!jobs.length || !!rangeError} onClick={()=>onPlan(selectedFiles,item,pageRange)}>按文件配置一键打印</button>}
              <button type="button" className="primary-print-btn" onClick={()=>handlePrint()} disabled={!selectedFiles.length}>
                <Printer size={17} />
                {manualMode(item)?'手动双面打印':usePlan?'统一档位打印':'打印所选 '+(selectedFiles.length || '')+' 个'}
              </button>
            </div>
          </div>
          <div className="detail-action-row">
            <button type="button" className="tool-chip" onClick={() => onReveal?.(stack.files?.[0]?.path || stack.folder)}><FolderOpen size={14} /> 打开文件夹</button>
            <button type="button" className="tool-chip" disabled={!selectedFiles.length} onClick={selectedTicket}><Tags size={14} /> 所选订单页（{jobs.length}）</button>
            <button type="button" className="tool-chip" onClick={() => { onArchive?.(stack.id, false); onClose?.(); }}><Tag size={14} /> {stack.archived ? '恢复到工作台' : '归档'}</button>
            <button type="button" className="tool-chip" disabled={stack.archived} title={stack.archived ? '请先恢复堆叠' : '添加文件'} onClick={() => onAddFiles?.(stack.id)}><Plus size={14} /> 添加文件</button>
            <button type="button" className="tool-chip manual-open" disabled={!selectedFiles.length||!item} onClick={()=>{
              if(rangeError)return notify(rangeError,'warn');
              if(!manualDevices.length)return notify('没有可用的双面价格档位，请先在打印设置中添加','warn');
              chooseManual(manualDevices.find(p=>p.name===item.printer)||manualDevices.find(p=>p.isDefault)||manualDevices[0],item);
            }}><Printer size={14}/> 手动双面</button>
            <button type="button" className="tool-chip" onClick={() => onOpenImposition?.(selectedFiles, 'long')}><Scissors size={14} /> 长图分割</button>
            <button type="button" className="tool-chip" disabled={!selectedFiles.length} onClick={() => onOpenImposition?.(selectedFiles, 'split')}><LayoutGrid size={14} /> 文件拼版</button>
            <span className="detail-foot-note"><Info size={13} /> 双击打开文件 · 拖到上方档位打印</span>
          </div>
        </footer>
        {fileCtx ? (
          <div className="context-menu file-context" style={{ left: fileCtx.x, top: fileCtx.y }} onMouseLeave={() => setFileCtx(null)}>
            <button type="button" onClick={() => { onMarkPaid?.(stack); setFileCtx(null); }}>登记收款</button>
            <button type="button" onClick={() => setFileCtx(null)}>取消</button>
          </div>
        ) : null}
        </div>
      </div>
      {manual&&<Modal open size="sm" className="manual-dialog" title="手动双面" subtitle="先打印正面，等你翻纸确认后再打印背面。" onClose={()=>setManual(null)}
        footer={<><Button onClick={()=>setManual(null)}>取消</Button>
          <Button className="manual-start" variant="primary" disabled={!manualItem||!totalPages} onClick={()=>{
            setManual(null);
            onPrint(selectedFiles,manualItem,{copies,pageRange,skipBlank:!!stack.skipBlank,mergePrint,collate,manual:manualItem.duplex});
          }}>打印正面</Button></>}>
        <div className="manual-fields">
          <label>输出设备<Select value={manual.device} onChange={e=>chooseManual(manualDevices.find(p=>p.name===e.target.value),rate||item)}>
            {manualDevices.map(p=><option key={p.name} value={p.name}>{p.displayName||p.name}</option>)}</Select></label>
          <label>双面价格档位<Select className="manual-rate" value={rate?.id||''} onChange={e=>setManual({...manual,rate:e.target.value})}>
            <option value="" disabled>请选择双面档位</option>
            {rates.map(i=><option key={i.id} value={i.id}>{i.name} · {money(i.price)}/{i.unit||'面'}</option>)}
          </Select></label>
          {manualItem&&<p>{rate.paper} · {rate.color==='color'?'彩色':'黑白'} · {rate.duplex==='shortEdge'?'短边翻':'长边翻'} · {copies} 份 · 预计 {money(printCost(manualCounts,manualItem,copies).amount)}</p>}
          {usePlan&&<p className="manual-note">本次将覆盖所选文件各自的档位和份数，请核对手机订单要求。</p>}
          <p>{mergePrint?'合并后连续配对':'每个文件从新纸开始，逐个翻纸'}。单页无需翻纸。先用两页试印，确认进纸面和方向。请关闭驱动的逆序打印和跳过空白页。</p>
        </div>
      </Modal>}
      {specWarning ? (
        <Modal
          open
          onClose={() => setSpecWarning(null)}
          closeOnOverlay={false}
          title="请确认打印设置"
          subtitle={specWarning.targetName+" · "+specWarning.batch.ids.length+" 个文件 · 各 "+specWarning.currentPrint.copies+" 份"}
          size="md"
          footer={(
            <>
              <Button variant="ghost" size="sm" onClick={() => setSpecWarning(null)}>返回修改</Button>
              <Button variant="primary" size="sm" icon={Printer} onClick={() => { setSpecWarning(null); submit(specWarning.batch); }}>
                忽略并继续打印
              </Button>
            </>
          )}
        >
          <div className="spec-warning-list">
            {specWarning.mismatches.map(({ type, file, requested }, index) => (
              <div className="spec-warning-row" key={`${file.id}_${type}_${index}`}>
                <b>{file.name}</b>
                {type === 'local' ? <span>文件单独设置：{requested}</span> : type === 'spec' ? (
                  <>
                    <span>手机选择：{specText(requested)}</span>
                    <span>当前电脑：{specText(specWarning.currentSpec)}</span>
                  </>
                ) : (
                  <>
                    <span>手机选择：{printSpecText(requested)}</span>
                    <span>当前电脑：{printSpecText(specWarning.currentPrint)}</span>
                  </>
                )}
              </div>
            ))}
          </div>
          <p className="spec-warning-note">
            这些文件会按电脑端当前设置打印。可返回修改规格；如需照常打印，请点击「忽略并继续打印」。
          </p>
        </Modal>
      ) : null}
    </>
  );
}
