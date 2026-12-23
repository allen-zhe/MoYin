import {build} from 'esbuild';
import {strict as assert} from 'node:assert';
const bundle=await build({stdin:{contents:`
  export * from './src/lib/devices.js';
  export * from './src/lib/printerCaps.js';
  export * from './src/lib/virtualPrinter.js';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm'});
const {resolveDevices,deviceRows,storePrinters,saveDevices,validateItem,validateLabelPaper,withVirtualPrinter,printerFor,choosePrinter}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const raw=withVirtualPrinter(['EPSON WF-3720 Series','Queue B','Queue C'].map((name,i)=>({name,isDefault:!i,capabilities:{supportsColor:true,canDuplex:true,papers:[{name:'A4'},{name:'A3'}]}})));
const devices=deviceRows(raw);
assert.deepEqual(devices[0].papers,['A4']);
Object.assign(devices[0],{alias:'前台',color:false,duplexPapers:[]});
devices[1].alias='后场';
devices[2].enabled=false;
const config={devices,defaultName:devices[1].name};
const list=storePrinters(raw,config);
assert.equal(list.length,2);
assert.equal(storePrinters(raw,{...config,pdfCheck:true}).length,3);
assert.equal(list[0].displayName,'前台');
assert.equal(printerFor(list,'').name,'Queue B');
const item={printer:raw[0].name,color:'mono',paper:'A4',duplex:'simplex',devmode:'old'};
assert.ok(validateItem(item,list).ok);
for(const change of [{color:'color'},{paper:'A3'},{duplex:'longEdge'},{printer:'Queue C'},{printer:'前台'}])
  assert.equal(validateItem({...item,...change},list).ok,false);
assert.equal(validateLabelPaper(list,item.printer,'A3').ok,false);
assert.equal(validateLabelPaper(list,item.printer,'custom',297,420).ok,false);
const color={...item,color:'color'};
assert.equal(choosePrinter(color,list),'Queue B');
const state={settings:{},schemes:[{items:[item,color]}]};
assert.equal(saveDevices(state,raw,config,false).schemes[0].items[1],color);
const matched=saveDevices(state,raw,config,true).schemes[0].items;
assert.equal(matched[0],item);
assert.equal(matched[1].printer,'Queue B');
assert.equal(matched[1].devmode,'');
const offline=raw.filter(p=>p.name!=='Queue B');
assert.ok(deviceRows(offline,config).find(d=>d.alias==='后场'));
assert.equal(validateItem({...item,printer:''},storePrinters(offline,config)).ok,false);
assert.equal(validateItem({...item,printer:'Queue B'},storePrinters(offline,config)).ok,false);
assert.equal(storePrinters([...raw,{name:'extra'}],config).length,2);
assert.equal(storePrinters(raw,config)[1].displayName,'后场');
console.log('Device allowlist, names, capability restrictions, assignment, offline and reconnect passed');

const old={devices:[{name:raw[0].name,alias:'小型机',enabled:true,papers:['A4','A5','B5'],duplex:true}],defaultName:raw[0].name};
const small=storePrinters(raw,old);
assert.deepEqual(small[0].capabilities.duplexPapers,['A4']);
for(const paper of ['A5','B5']){
  assert.ok(validateItem({...item,paper},small).ok);
  for(const duplex of ['longEdge','shortEdge']){
    assert.ok(validateItem({...item,duplex},small).ok);
    assert.equal(validateItem({...item,paper,duplex},small).ok,false);
    assert.equal(choosePrinter({...item,paper,duplex},small),'');
  }
}
const newer={...old,devices:[{...old.devices[0],duplexPapers:['B5']}]};
assert.ok(validateItem({...item,paper:'B5',duplex:'longEdge'},storePrinters(raw,newer)).ok);
assert.equal(validateItem({...item,duplex:'longEdge'},storePrinters(raw,newer)).ok,false);
console.log('Explicit duplex sizes, legacy profiles and optional PDF target passed');

const bound={schemes:[{items:[item,{printer:'Queue B'}]}],settings:{}};
const legacy=[...raw,{name:'OneNote (Desktop)'},{name:'Queue B (FAX)'},{name:'Microsoft Print to PDF'}];
assert.deepEqual(storePrinters(legacy,resolveDevices(legacy,bound)).map(p=>p.name),[raw[0].name,'Queue B']);
assert.deepEqual(storePrinters(legacy,null),[]);
assert.deepEqual(storePrinters(legacy,resolveDevices(legacy,{schemes:[],settings:{}})),[]);
const saved={...bound,settings:{printerList:old}};
assert.deepEqual(storePrinters(legacy,resolveDevices(legacy,saved)).map(p=>p.name),[raw[0].name]);
console.log('Saved allowlist takes precedence over legacy assignments');

const unknown=[{name:item.printer,isDefault:true}];
const detected=storePrinters(unknown,resolveDevices(unknown,bound));
assert.equal(validateItem(item,detected).unknown,true);
assert.equal(validateItem({...item,paper:'A3'},detected).ok,false);
