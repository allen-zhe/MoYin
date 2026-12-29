import { useEffect, useRef, useState } from 'react';
import { layoutKey, sheetSize } from '../lib/orderSheet.js';

const px = 96 / 25.4;
const clamp = (v,min,max) => Math.max(min,Math.min(v,max));

// 指针和元素矩形都在 iframe 坐标系中，吸附距离按屏幕上的像素计算。
function createGuides(doc,part,rect,bounds,card,zoom) {
  const frame=doc.defaultView.frameElement;
  const scale=frame.getBoundingClientRect().width/frame.clientWidth || 1;
  const inset=card?3.95*px*zoom:bounds.right*.04;
  const left=bounds.left+inset, right=bounds.right-inset;
  const center=(left+right)/2;
  const middle=(bounds.top+bounds.bottom)/2;
  const xs=[[left,rect.left],[center,(rect.left+rect.right)/2],[right,rect.right]];
  const ys=[[middle,(rect.top+rect.bottom)/2]];
  for(const other of doc.querySelectorAll('[data-part]')){
    if(other===part)continue;
    const b=other.getBoundingClientRect();
    if(!b.width || !b.height || b.bottom<=bounds.top || b.top>=bounds.bottom)continue;
    xs.push([b.left,rect.left],[b.right,rect.right],[(b.left+b.right)/2,(rect.left+rect.right)/2]);
    ys.push([b.top,rect.top],[b.bottom,rect.bottom],[(b.top+b.bottom)/2,(rect.top+rect.bottom)/2]);
  }
  const layer=doc.createElement('div');
  layer.className='alignment-guides';
  layer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:9999;overflow:hidden';
  doc.body.append(layer);
  function line(vertical,at){
    const el=doc.createElement('i');
    el.style.cssText=vertical
      ? 'position:absolute;top:'+bounds.top+'px;height:'+(bounds.bottom-bounds.top)+'px;border-left:'+Math.ceil(1/scale)+'px dashed #4285ed80'
      : 'position:absolute;left:'+bounds.left+'px;width:'+(bounds.right-bounds.left)+'px;border-top:'+Math.ceil(1/scale)+'px dashed #4285ed80';
    layer.append(el);
    if(at!=null)el.style.left=at+'px';
    else { el.hidden=true; el.style.borderColor='#e21b86'; el.style[vertical?'borderLeftStyle':'borderTopStyle']='solid'; }
    return el;
  }
  for(const x of [left,center,right])line(true,x);
  const vertical=line(true),horizontal=line(false);
  function snap(delta,min,max,targets,guide,axis){
    let distance=5/scale, result=delta;
    guide.hidden=true;
    for(const [target,anchor] of targets){
      const candidate=target-anchor;
      const gap=Math.abs(candidate-delta);
      if(candidate<min || candidate>max || gap>=distance)continue;
      distance=gap;
      result=candidate;
      guide.hidden=false;
      guide.style[axis]=target+'px';
    }
    return result;
  }
  return {
    align(dx,dy,free){
      layer.hidden=free;
      if(free)return [dx,dy];
      return [snap(dx,bounds.left-rect.left,bounds.right-rect.right,xs,vertical,'left'),
        snap(dy,bounds.top-rect.top,bounds.bottom-rect.bottom,ys,horizontal,'top')];
    },
    remove:()=>layer.remove()
  };
}

export function SheetPreview({settings,html,onChange}) {
  const host=useRef(null);
  const latest=useRef();
  latest.current={settings,onChange};
  const [width,setWidth]=useState(0);
  const [height,setHeight]=useState(0);
  const [w,h]=sheetSize(settings).map(mm=>mm*px);
  const scale=Math.min(1,width/w);
  const key=layoutKey(settings);
  const offsets=settings.labelOffsets?.[key] || {};
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>setWidth(entry.contentRect.width));
    observer.observe(host.current);
    return ()=>observer.disconnect();
  },[]);

  function bind(event) {
    const doc=event.currentTarget.contentDocument;
    if(!doc?.body)return;
    // 预览与送印使用同一份 HTML。仅在预览文档中添加拖动提示。
    const style=doc.createElement('style');
    style.textContent='html{overflow:hidden} th[data-column]{cursor:ew-resize} th[data-destination]{background:#bfdcff}body{user-select:none} [data-part]{cursor:grab;touch-action:none} [data-part]:hover,[data-moving]{outline:2px dashed #2473dd;outline-offset:2px;background:#2473dd12} [data-moving]{cursor:grabbing;position:relative;z-index:10}';
    doc.head.append(style);
    if(!latest.current.settings.labelColor)style.textContent+='body> :not(.alignment-guides){filter:grayscale(1)}';
    setHeight(Math.ceil(Math.max(h,doc.body.scrollHeight,doc.body.getBoundingClientRect().height)));
    doc.addEventListener('dragstart',e=>e.preventDefault());
    doc.addEventListener('pointerdown',e=>{
      const part=e.target.closest('[data-part]');
      if(e.button!==0 || !part)return;
      e.preventDefault();
      const {settings:s,onChange:save}=latest.current;
      const entries=s.labelOffsets?.[key] || {};
      const name=part.dataset.part;
      const start={x:0,y:0,...entries[name]};
      const header=e.target.closest('th[data-column]');
      const headers=header?[...part.querySelectorAll('th[data-column]')]:[];
      let destination;
      const rect=part.getBoundingClientRect();
      const card=part.closest('.label-card');
      const zoom=card?card.getBoundingClientRect().width/(92*px):1;
      const page=Math.floor(rect.top/h)*h;
      const bounds=card?.getBoundingClientRect() || {left:0,right:w,top:page,bottom:page+h};
      const guides=header?null:createGuides(doc,part,rect,bounds,card,zoom);
      const move=(delta,min,max)=>min>max?0:clamp(delta,min,max);
      let next;
      part.setPointerCapture(e.pointerId);
      part.dataset.moving='';
      const drag=m=>{
        if(m.pointerId!==e.pointerId)return;
        if(header) {
          destination?.removeAttribute('data-destination');
          destination=headers.find(th=>{
            const r=th.getBoundingClientRect();
            return m.clientX>=r.left && m.clientX<=r.right;
          });
          if(destination)destination.dataset.destination='';
          return;
        }
        const [dx,dy]=guides.align(
          move(m.clientX-e.clientX,bounds.left-rect.left,bounds.right-rect.right),
          move(m.clientY-e.clientY,bounds.top-rect.top,bounds.bottom-rect.bottom),m.altKey);
        next={...start,x:+(start.x+dx/px/zoom).toFixed(2),y:+(start.y+dy/px/zoom).toFixed(2)};
        part.style.translate=next.x+'mm '+next.y+'mm';
      };
      // 部分设备在缩放预览中会将后续事件交给文档根节点。
      const finish=event=>{
        if(event.pointerId!==e.pointerId)return;
        doc.removeEventListener('pointermove',drag);
        doc.removeEventListener('pointerup',finish);
        doc.removeEventListener('pointercancel',finish);
        part.removeEventListener('lostpointercapture',finish);
        guides?.remove();
        delete part.dataset.moving;
        part.style.translate='';
        if(destination){
          destination.removeAttribute('data-destination');
          if(destination!==header){
            const columns=headers.map(th=>th.dataset.column);
            columns.splice(headers.indexOf(header),1);
            columns.splice(headers.indexOf(destination),0,header.dataset.column);
            next={...start,columns};
          }
        }
        if(next && event.type!=='pointercancel')save({labelOffsets:{...s.labelOffsets,[key]:{...entries,[name]:next}}});
      };
      doc.addEventListener('pointermove',drag);
      doc.addEventListener('pointerup',finish);
      doc.addEventListener('pointercancel',finish);
      part.addEventListener('lostpointercapture',finish);
    });
  }
  return <div className="ticket-preview">
    <div className="sheet-tools">拖动自动对齐 · 按住 Alt 自由移动{settings.labelTemplate!=='compact' && ' · 拖表头换列序'}
      <button className="tool-chip" disabled={!Object.keys(offsets).length}
        onClick={()=>onChange({labelOffsets:{...settings.labelOffsets,[key]:{}}})}>恢复布局</button>
    </div>
    <div ref={host}>
      <div style={{width:w*scale,height:Math.max(height,h)*scale,margin:'auto',overflow:'hidden'}}>
        <iframe key={!!settings.labelColor?'color':'mono'} title="订单页预览" sandbox="allow-same-origin" srcDoc={html} onLoad={bind}
          style={{width:w,height:Math.max(height,h),transform:'scale('+scale+')',transformOrigin:'top left'}}/>
      </div>
    </div>
  </div>;
}
