import {build} from 'esbuild';
import {PDFDocument,rgb,degrees} from 'pdf-lib';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const pkg=await build({entryPoints:['src/lib/layoutPdf.js'],platform:'node',format:'cjs',bundle:true,write:false});
const m={exports:{}};
new Function('module','exports','require',pkg.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
const {layoutPdf}=m.exports;
const mm=72/25.4;
const doc=await PDFDocument.create();
for(const [w,h,angle] of [[420,297,0],[297,420,0],[420,297,90]]){
  const p=doc.addPage([w*mm,h*mm]);
  p.drawRectangle({x:0,y:0,width:w*mm,height:h*mm,color:rgb(0,0,1)});
  p.drawRectangle({x:0,y:w>h?0:h*mm/2,width:(w>h?w/2:w)*mm,height:(w>h?h:h/2)*mm,color:rgb(1,0,0)});
  p.setRotation(degrees(angle));
}
const bytes=await doc.save();
for(const pos of ['split','reverse','pair','top','bottom']){
  const split=['split','reverse'].includes(pos);
  const result=await layoutPdf([{bytes}],split?'split':'invoice',pos,pos==='reverse');
  const pdf=await PDFDocument.load(result.bytes);
  assert.equal(pdf.getPageCount(),split?6:pos==='pair'?2:3);
  for(const [i,p] of pdf.getPages().entries()){
    assert.ok(Math.abs(p.getWidth()/mm-(split&&i>=2?297:210))<.01);
    assert.ok(Math.abs(p.getHeight()/mm-(split&&i>=2?210:297))<.01);
  }
  if(process.argv.includes('--samples'))fs.writeFileSync('release/layout-ui/'+pos+'.pdf',result.bytes);
}
console.log('Split, reversed, rotated, odd invoice count and A4 size passed');
