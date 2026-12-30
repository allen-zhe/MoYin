'use strict';
const path = require('path');
const {execFileSync} = require('child_process');

// Check packaged resources, not the source build folder. No Office session or printer is started.
module.exports = async function checkOffice({appOutDir}) {
  for (const [file,args,bits] of [
    ['office-conv.exe',[],64], ['office-conv32.exe',[],32], ['print-job.exe',['--office'],64]
  ]) {
    const bin = path.join(appOutDir,'resources',file);
    const result = execFileSync(bin,[...args,'--check'],{encoding:'utf8',timeout:10000,windowsHide:true});
    if (result.trim() !== 'MoPrint.OfficeConv/1 '+bits) throw Error('Office 转换组件校验失败 '+file);
    console.log('[office] verified '+file);
  }
};
