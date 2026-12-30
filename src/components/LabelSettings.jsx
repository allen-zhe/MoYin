import { AddressFields } from './Delivery.jsx';
import { editAddress,forOrder,validateAddress } from '../lib/delivery.js';
import { useState, useEffect } from 'react';
import { Modal, Button, Toggle } from './ui.jsx';
import { money } from '../lib/format.js';
import { makeQr } from '../lib/label.js';
import { SheetPreview } from './SheetPreview.jsx';
import { followsBody, sheetQuote, labelTarget, sheetData, sheetHtml } from '../lib/orderSheet.js';

const sample = {id:'sample_000022',title:'示例订单',customer:'示例顾客',phone:'',delivery:{code:'22-1',method:'自取'},
  files:[{name:'课程讲义.pdf',pages:4,requestedCopies:18}],frozenAmount:18};
const sampleItem={paper:'A4',duplex:'longEdge',color:'mono'};
const options = {contact:'客户与配送',qr:'订单二维码',amount:'订单金额',note:'备注',paper:'纸张',color:'颜色',duplex:'单双面',layout:'版面',range:'范围',pages:'页数',sheets:'用纸',copies:'份数'};

export function LabelSettings({areas,open,items,settings:s,printers,onClose,onChange,onPrintTest,onOpenPreferences,target,onSubmit,onDelivery,busy}) {
  const [qr,setQr]=useState('');
  const [error,setError]=useState('');
  const compact=s.labelTemplate==='compact';
  const [draft,setDraft]=useState(null);
  const issue=draft?validateAddress(draft):'';
  const stack=target ? draft?{...target,delivery:forOrder(draft)}:target : sample;
  const native=printers.filter(p=>!p.virtual);
  const route=labelTarget(s,target || {...sample,printedPrinter:native.find(p=>p.isDefault)?.name || native[0]?.name},printers);
  const quote=route.error?{fee:0}:sheetQuote(s,stack,items,route);
  const fee=target?quote.fee:0;
  const data=sheetData(stack,sampleItem,s);
  data.amount=Math.round((data.amount+fee)*100)/100;
  data.fee=fee;
  if(fee)data.paid=false;
  data.printerIndex=s.printerIndexes?.[route.device]||'';
  const code=JSON.stringify([data.short,data.customer,data.pages,data.amount,data.hideCustomer,data.hideAmount]);
  useEffect(()=>{
    if(!open)return;
    let alive=true;
    makeQr(data,256).then(img=>{if(alive)setQr(img)}).catch(()=>{if(alive)setQr('')});
    return ()=>{alive=false};
  },[open,code]);
  if(!open)return null;
  const field=(key,label,defaultValue='',type='text')=><label>{label}<input type={type} min={type==='number'?0:undefined} step="any" value={s[key]??defaultValue} onChange={e=>onChange({[key]:type==='number'?Number(e.target.value):e.target.value})}/></label>;
  const toggle=(key,label)=><label>{label}<Toggle label={label} checked={!!s[key]} onChange={v=>onChange({[key]:v})}/></label>;
  async function picture(file){
    if(!file)return;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error();
      const img=await createImageBitmap(file);
      const c=document.createElement('canvas'),k=Math.min(1,1400/Math.max(img.width,img.height));
      c.width=Math.max(1,Math.round(img.width*k)); c.height=Math.max(1,Math.round(img.height*k));
      const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);img.close();
      onChange({labelPicture:c.toDataURL('image/jpeg',0.9)});setError('');
    }catch{setError('请选择 8 MB 内的 PNG、JPEG 或 WebP 图片')}
  }
  return <Modal open onClose={onClose} title={target?'确认打印订单页':'订单页与取件标签'} size="lg" className="label-settings-modal"
    subtitle={target?'本次包含 '+data.fileCount+' 个文件，预览确认后送印。':'模板和打印偏好自动保存在本机。测试打印不收费。'}
    footer={<><span>{route.error || route.device} {fee>0?' · 加收 '+money(fee):''}</span>
      <Button variant="ghost" onClick={onClose}>关闭</Button>
      <Button variant="primary" disabled={busy||!!issue||!!route.error||!!(target&&quote.error)} onClick={target?()=>{if(draft)onDelivery(stack.delivery);onSubmit(stack)}:onPrintTest}>{busy?'正在送印…':target?'确认打印':'打印测试页'}</Button></>}>
    <div className="ticket-editor">
      <div className="ticket-controls">
        <label>模板<select value={s.labelTemplate||'sheet'} onChange={e=>onChange({labelTemplate:e.target.value})}><option value="sheet">完整订单页</option><option value="compact">小型取件标签</option></select></label>
        {toggle('autoLabel','自动打印订单页')}
        <label>订单页顺序<select value={s.labelOrder || 'first'} onChange={e=>onChange({labelOrder:e.target.value})}><option value="first">第一张 · 正文之前</option><option value="last">最后一张 · 正文之后</option></select></label>
        <small>按提交顺序排列。先打时金额和用纸为预估，跨设备出纸顺序由打印机决定。</small>
        <label>{s.labelOrder==='last'?'跟随最后一台正文打印机':'跟随第一台正文打印机'}<Toggle label="跟随正文打印机" checked={followsBody(s)} onChange={labelFollow=>onChange({labelFollow})}/></label>
        {!followsBody(s) && <label>输出设备<select className="label-device" value={s.labelPrinter||''} onChange={e=>onChange({labelPrinter:e.target.value})}><option value="">{printers.some(p=>p.managed)?'门店默认':'系统默认'}</option>
                  {s.labelPrinter && !printers.some(p=>p.name===s.labelPrinter) && <option hidden disabled value={s.labelPrinter}>请重新选择</option>}{native.map(p=><option key={p.name} value={p.name}>{p.displayName||p.name}</option>)}</select></label>}
        <button className="tool-chip" onClick={()=>onOpenPreferences(route.device)} disabled={!route.device}>打印机首选项</button>
        <label>纸张<select value={s.labelPaper==='auto'?'A4':s.labelPaper} onChange={e=>onChange({labelPaper:e.target.value})}>{['A4','A5','B5','A3','custom'].map(p=><option key={p} value={p}>{p==='custom'?'自定义':p}</option>)}</select></label>
        {s.labelPaper==='custom'&&<>{field('labelWidth','宽度 mm',210,'number')}{field('labelHeight','高度 mm',297,'number')}</>}
        <label>方向<select value={s.labelOrientation} onChange={e=>onChange({labelOrientation:e.target.value})}><option value="portrait">纵向</option><option value="landscape">横向</option></select></label>
        <div className="sheet-color">输出颜色<div role="group" aria-label="订单页颜色">
          {['黑白','彩色'].map((name,i)=><button type="button" key={name} aria-pressed={!!s.labelColor===!!i} onClick={()=>onChange({labelColor:!!i})}>{name}</button>)}
        </div></div>
        {toggle('labelPaid','订单页收费 · 每单一次')}
        {s.labelPaid&&<small role="status">{stack.labelCharged?'本单已收费，重打不再收费':quote.error || route.error ||
          '按当前方案 · '+quote.rate.name+' · '+money(quote.fee)+' / 单'}</small>}
        {target&&!target.archived&&<details open><summary>本单取件与配送</summary>
          <label>取件码<input maxLength={40} value={draft?.code??target.delivery?.code??data.short}
            onChange={e=>setDraft({...editAddress(target.delivery,target.phone),note:data.note,...draft,code:e.target.value})}/></label>
          <AddressFields areas={areas} value={draft??{...editAddress(target.delivery,target.phone),note:data.note}} onChange={setDraft}/>
          {issue&&<p className="customer-warning">{issue}</p>}
          {draft&&<button className="tool-chip" disabled={!!issue||busy} onClick={()=>{onDelivery(stack.delivery);setDraft(null)}}>保存本单信息</button>}
        </details>}
        <h4>商家内容</h4>{field('labelShopName','店名','墨印')}
        <textarea aria-label="页脚文字" placeholder="输入取件提醒、营业时间或店铺介绍" rows={3} value={s.labelFooter??''} onChange={e=>onChange({labelFooter:e.target.value})}/>
        {!compact?<><label>页脚图片<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>picture(e.target.files[0])}/></label>
        {error && <p>{error}</p>}
        {s.labelPicture&&<>{field('labelImageWidth','图片宽度 %',65,'number')}<button className="tool-chip" onClick={()=>onChange({labelPicture:''})}>移除图片</button></>}
        {field('labelFont','字号（7–16 磅）',10,'number')}
        <label>隐藏手机号中段<Toggle label="隐藏手机号中段" checked={s.labelMask!==false} onChange={labelMask=>onChange({labelMask})}/></label>
        <h4>显示字段</h4><div className="ticket-fields">{Object.entries(options).map(([key,text])=><label key={key}><input type="checkbox" checked={s.labelFields?.[key]!==false} onChange={e=>onChange({labelFields:{...s.labelFields,[key]:e.target.checked}})}/>{text}</label>)}</div></>:<>
        <label>位置<select value={s.labelPosition} onChange={e=>onChange({labelPosition:e.target.value})}>{['左上','上中','右上','左中','居中','右中','左下','下中','右下'].map((x,i)=><option key={x} value={['top-left','top-center','top-right','center-left','center','center-right','bottom-left','bottom-center','bottom-right'][i]}>{x}</option>)}</select></label>
        {field('labelScale','缩放倍数',1,'number')}
        <label>设备编号<input type="number" min="1" max="99" value={s.printerIndexes?.[route.device]||''} onChange={e=>onChange({printerIndexes:{...s.printerIndexes,[route.device]:e.target.value}})}/></label></>}
      </div>
      <SheetPreview html={sheetHtml(data,qr,s)} settings={s} onChange={onChange}/>
    </div>
  </Modal>;
}
