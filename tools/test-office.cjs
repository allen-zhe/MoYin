'use strict';
// Use an isolated resources folder: never move or rename installed binaries.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const Module = require('module');
const root = fs.mkdtempSync(path.join(require('os').tmpdir(),'moyin-office-'));
const original = Module._load;
process.resourcesPath = root;
Module._load = function(id,...args) {
  if(id==='electron') return {app:{isPackaged:true,getPath:()=>root}};
  return original.call(this,id,...args);
};
const {prepareOfficeFile,convertOffice} = require('../electron/office');
Module._load = original;
const cp = require('child_process');
const exec = cp.execFile;
const calls=[];
const real=process.argv.includes('--real');
const sample = path.join(root,'测试.docx');
fs.writeFileSync(sample,'test');
async function run(){
  if (!real) {
    process.env.MOPRINT_SOFFICE='';
    const exists=fs.existsSync;
    fs.existsSync=p=>!String(p).endsWith('soffice.exe')&&exists(p);
    await assert.rejects(convertOffice(sample),/修复墨印/);
    for(const file of ['print-job.exe','office-conv32.exe','office-conv.exe']) fs.writeFileSync(path.join(root,file),'');
    // Load a fresh module to simulate a missing 64-bit COM registration.
    cp.execFile=(exe,args,options,cb)=>{
      calls.push(path.basename(exe));
      if(exe.endsWith('office-conv.exe')) return cb({code:5},'','0x80040154');
      fs.writeFileSync(args[1],'%PDF-test\n%%EOF');
      cb(null);
    };
    delete require.cache[require.resolve('../electron/office')];
    Module._load=function(id,...args){return id==='electron'?{app:{isPackaged:true,getPath:()=>root}}:original.call(this,id,...args)};
    const convert=require('../electron/office').convertOffice;
    Module._load=original;
    cp.execFile=exec;
    const [a,b]=await Promise.all([convert(sample),convert(sample)]);
    assert.equal(a,b);
    assert.deepEqual(calls,['office-conv.exe','office-conv32.exe']);
    fs.writeFileSync(a,'%PDF-partial');
    await convert(sample);
    assert.equal(calls.length,4);
    await convert(sample,'office');
    assert.equal(calls.length,6);
    console.log('Missing components, COM fallback, concurrent cache, partial PDF and engine isolation passed');
    return;
  }
  fs.copyFileSync('build/MoPrint.PrintJob.exe',path.join(root,'print-job.exe'));
  for(const ext of ['docx','xlsx','pptx']){
    const result=await prepareOfficeFile(path.resolve('release/office-compat/中文测试.'+ext),'office');
    assert.equal(result.pages,1);
    console.log(ext,'recovered without standalone converters');
  }
}
run().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>fs.rmSync(root,{recursive:true,force:true}));
