import {useState} from 'react';
import {Printer,RefreshCw} from 'lucide-react';
import {Modal,Button,Toggle} from './ui.jsx';
import {deviceRows,papers,suggested} from '../lib/devices.js';
import {capabilitySummary,supportsPaper} from '../lib/printerCaps.js';

export function PrinterManager({raw,config,first,refresh,onClose,onSave}){
  const [changes,setChanges]=useState({});
  const [selected,select]=useState(config?.defaultName);
  const [preferred,setPreferred]=useState(config?.defaultName);
  const [pdfCheck,setPdfCheck]=useState(!!config?.pdfCheck);
  const [match,setMatch]=useState(first);
  const rows=deviceRows(raw,config).map(d=>changes[d.name]||d);
  const live=name=>raw.find(p=>p.name===name);
  const enabled=rows.filter(d=>d.enabled&&live(d.name));
  const main=enabled.find(d=>d.name===preferred)||enabled.find(d=>live(d.name).isDefault)||enabled[0];
  const d=rows.find(r=>r.name===selected)||main||rows[0];
  const p=d&&live(d.name);
  function patch(change,row=d){setChanges(prev=>({...prev,[row.name]:{...row,...change}}))}
  const aliases=rows.filter(r=>r.enabled).map(r=>r.alias.trim().toLowerCase());
  const invalid=rows.find(r=>r.enabled&&(!r.papers.length||!r.alias.trim()));
  const error=invalid?'请补全名称和纸张 · '+invalid.name:new Set(aliases).size!==aliases.length?'启用的打印机不能重名':!main?'请选择至少一台已连接的打印机':'';
  const mismatch=p?.capabilities && (d.color&&!p.capabilities.supportsColor||d.duplexPapers.length>0&&!p.capabilities.canDuplex||d.papers.some(k=>!supportsPaper(p,k)));
  function save(){
    if(error)return;
    const devices=rows.map(r=>({...r,alias:r.alias.trim()||r.name}));
    onSave({defaultName:main.name,devices,pdfCheck},match);
  }
  return <Modal open title={first?'配置门店打印机':'打印机管理'} size="lg" className="pm" onClose={onClose} closeOnOverlay={false}
    subtitle="选择要使用的 Windows 打印机，设置店内名称和接单范围。仅在墨印中生效。"
    footer={<><span className="pm-note">{error||'已启用 '+enabled.length+' 台 · 门店默认使用 '+main.alias}</span>
      <Button variant="ghost" onClick={onClose}>{first?'稍后设置':'取消'}</Button>
      <Button variant="primary" className="pm-save" disabled={!!error} onClick={save}>保存设置</Button></>}>
    <div className="pm-layout">
      <section className="pm-rail"><header>系统打印机 · {rows.length}<button onClick={refresh} title="刷新设备列表"><RefreshCw size={15}/>刷新</button></header>
        {rows.map(r=><div key={r.name} className="pm-row">
          <input type="checkbox" aria-label={'启用 '+r.name} checked={r.enabled} onChange={e=>{select(r.name);patch({enabled:e.target.checked},r)}}/>
          <button className="pm-device" onClick={()=>select(r.name)} aria-pressed={d===r}>
          <Printer size={19}/><span>{r.alias||r.name}<small>{!live(r.name)?'未连接':!r.enabled?'未启用':(main===r?'默认 · ':'')+(r.color?'彩色':'黑白')+' · '+r.papers.join(' / ')}</small></span>
          </button></div>)}
      </section>
      {!d?<div>尚未发现系统打印机，请先在 Windows 添加设备，然后刷新列表。</div>:
      <section className="pm-fields">
        <header><div><strong>{d.name}</strong><small>{p?'驱动参考 · '+capabilitySummary(p):'设备未连接，原设置已保留'}</small></div>
          <span style={{display:"flex",alignItems:"center",gap:8,flexShrink:0}}>启用<Toggle label="启用打印机" checked={d.enabled} onChange={enabled=>{select(d.name);patch({enabled})}}/></span></header>
        <label>店内名称<input className="pm-alias" maxLength={48} value={d.alias} onChange={e=>patch({alias:e.target.value})} placeholder="例如 前台黑白机"/></label>
        <div>可用纸张 <small>可多选</small><div className="pm-papers">{papers.map(k=>
          <button key={k} aria-pressed={d.papers.includes(k)} onClick={()=>patch({papers:d.papers.includes(k)?d.papers.filter(x=>x!==k):[...d.papers,k],duplexPapers:d.duplexPapers.filter(x=>x!==k)})}>{k==='B5'?'B5 (JIS)':k}</button>)}</div></div>
        <div>自动双面 <small>只勾选能自动翻面的纸张，未勾选的仅单面</small>
          <div className="pm-papers pm-duplex">{papers.filter(k=>d.papers.includes(k)).map(k=>
            <button key={k} aria-pressed={d.duplexPapers.includes(k)} onClick={()=>patch({duplexPapers:d.duplexPapers.includes(k)?d.duplexPapers.filter(x=>x!==k):[...d.duplexPapers,k]})}>
              {d.duplexPapers.includes(k)?'✓ ':''}{k}</button>)}</div>
        </div>
        <div className="pm-options"><div>颜色<div>
          {[false,true].map(color=><button key={String(color)} aria-pressed={d.color===color} onClick={()=>patch({color})}>{color?'黑白和彩色':'仅黑白'}</button>)}
        </div></div></div>
        <header><label><input type="radio" checked={main===d} disabled={!d.enabled||!p} onChange={()=>setPreferred(d.name)}/> 设为门店默认</label>
          {p&&<button onClick={()=>{const {papers,color,duplexPapers}=suggested(p);patch({papers,color,duplexPapers})}}>恢复驱动建议</button>}</header>
        {mismatch&&<small className="pm-warning">选择的规格超出驱动报告范围。墨印会按这里的选择校验，但设备仍可能拒绝任务，请先试印。</small>}
      </section>}
    </div>
    <label className="pm-match"><input type="checkbox" checked={pdfCheck} onChange={e=>setPdfCheck(e.target.checked)}/> 显示墨印 PDF 检查机 <small>仅用于导出检查文件，不参与自动分配</small></label>
    <label className="pm-match"><input type="checkbox" checked={match} onChange={e=>setMatch(e.target.checked)}/> 自动匹配未指定或不兼容的打印档位 <small>保留仍可用的绑定，不更改纸张、颜色和价格</small></label>
  </Modal>
}
