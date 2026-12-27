import { PDFDocument, degrees, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from 'pdf-lib';

const mm=72/25.4;
const a=210*mm,b=297*mm;

// 先还原 PDF 的显示方向，再在成品页内定位。坐标以左下角为原点。
function draw(page,src,x,y,scale,turn=0){
  const r=(src.rotation+turn)%360;
  const w=src.object.width*scale,h=src.object.height*scale;
  const [dx,dy]=({0:[0,0],90:[0,w],180:[w,h],270:[h,0]})[r];
  const options={x:x+dx,y:y+dy,width:w,height:h,rotate:degrees(-r)};
  if(src.image)page.drawImage(src.object,options);
  else page.drawPage(src.object,options);
}

export async function layoutPdf(inputs,mode,position='pair',reverse=false){
  const out=await PDFDocument.create();
  let count=0,sheet;
  function place(object,rotation,image=false){
    const src={object,rotation,image};
    const [w,h]=rotation%180?[object.height,object.width]:[object.width,object.height];
    if(!(w>0&&h>0))throw new Error('无效的页面尺寸');
    if(mode==='split'){
      const wide=w>h;
      const [W,H]=wide?[a,b]:[b,a];
      const scale=wide?Math.min(2*W/w,H/h):Math.min(W/w,2*H/h);
      // 两张纸共用同一个比例和接缝。遇到奇数宽度也不丢弃中线。
      for(const i of reverse?[1,0]:[0,1]){
        const page=out.addPage([W,H]);
        draw(page,src,wide?(1-i)*W-w*scale/2:(W-w*scale)/2,
          wide?(H-h*scale)/2:i*H-h*scale/2,scale);
      }
    }else{
      const bottom=position==='bottom'||(position==='pair'&&count%2===1);
      if(position!=='pair'||count%2===0)sheet=out.addPage([a,b]);
      const height=148*mm,base=bottom?0:b-height;
      const scale=Math.min(a/Math.max(w,h),height/Math.min(w,h));
      sheet.pushOperators(pushGraphicsState(),rectangle(0,base,a,height),clip(),endPath());
      draw(sheet,src,(a-Math.max(w,h)*scale)/2,base+(height-Math.min(w,h)*scale)/2,scale,h>w?90:0);
      sheet.pushOperators(popGraphicsState());
    }
    count++;
  }
  for(const input of inputs){
    if(input.image){place(await out.embedPng(input.image),0,true);continue}
    const doc=await PDFDocument.load(input.bytes);
    // 有签章或批注时嵌入页面会漏掉外观，改用已渲染的可见页。
    if(doc.getPages().some(p=>p.node.Annots()?.size()||!p.node.Contents())){
      if(!input.render)throw new Error('页面含批注，请先扁平化');
      for(const img of await input.render())place(await out.embedPng(img.dataUrl),0,true);
      continue;
    }
    for(const page of doc.getPages()){
      const {x,y,width,height}=page.getCropBox();
      const embedded=await out.embedPage(page,{left:x,bottom:y,right:x+width,top:y+height});
      place(embedded,(page.getRotation().angle%360+360)%360);
    }
  }
  if(!count)throw new Error('没有可处理的页面');
  return {bytes:await out.save(),count};
}
