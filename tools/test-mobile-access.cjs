const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {MobileAccess} = require('../electron/mobileAccess');
const {ReceiveServer} = require('../electron/receiver');
const {normalizeState} = require('../electron/defaults');

async function run(){
  const old = normalizeState({customers:[{id:'b',name:'小王'},{id:'a',name:'小王'}]});
  assert.deepEqual(old.customers.map(c=>c.serial),[2,1]);
  assert.equal(normalizeState({...old,customers:[]}).customerSerial,2);
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'moyin-access-'));
  const file = path.join(dir,'access.json');
  const receiver = new ReceiveServer({access:new MobileAccess(file)});
  const server = http.createServer((req,res)=>receiver.handle(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const base = 'http://127.0.0.1:'+server.address().port;
    const page = '/r/'+receiver.token;
    const request = (url,cookie='',method='GET')=>fetch(base+url,{headers:{cookie},method});
    const issue = async cookie=>(await request(page,cookie)).headers.get('set-cookie').split(';')[0];
    const first = await issue(), second = await issue();
    assert.notEqual(first,second);
    assert.equal(await issue(first),first);
    const id = receiver.access.read({headers:{cookie:first}});
    receiver.access.list(id,true);
    receiver.access = new MobileAccess(file);
    for(const url of ['/',page,'/api/status','/api/areas','/api/upload','/api/estimate','/api/quote']){
      assert.equal((await request(url,first,/upload|estimate|quote/.test(url)?'POST':'GET')).status,404);
    }
    assert.equal((await request(page,second)).status,200);
    assert.equal((await request('/api/status?token='+receiver.token)).status,200);
    assert.equal((await request('/api/upload?token='+receiver.token,'','POST')).status,403);
    receiver.access.list(id,false);
    assert.equal((await request(page,first)).status,200);
    let enabled=false, calls=0;
    const ip='192.168.1.15', mac='02-11-22-33-44-55';
    const routes='0.0.0.0 0.0.0.0 192.168.1.1 192.168.1.2 25';
    let arp=ip+' '+mac+' dynamic';
    const tables=async()=>{calls++;return [arp,routes]};
    const create=()=>new MobileAccess(file,()=>enabled,tables);
    let access=create();
    assert.equal(await access.identify(ip),'');
    assert.equal(calls,0);
    enabled=true;
    const network=await access.identify(ip);
    assert.match(network,/^mac:/);
    access.touch(id,{network,socket:{remoteAddress:ip}});
    await access.view(network,true);
    assert.ok(!fs.readFileSync(file,'utf8').includes(mac));
    access=create();
    assert.ok(access.denied({network:await access.identify(ip)}));
    const identify=access.identify.bind(access);
    access.identify=()=>identify(ip);
    receiver.access=access;
    assert.equal((await request(page,second)).status,404);
    assert.equal((await request(page)).status,404);
    enabled=false;
    assert.equal((await request(page,second)).status,200);
    enabled=true;
    arp='192.168.1.1 '+mac+' dynamic';
    assert.equal(await identify('192.168.1.1'),'');
    arp+='\n'+ip+' '+mac+' dynamic';
    assert.equal(await identify(ip),'');
    arp=ip+' '+mac+' dynamic';
    await access.view(network,false);
    assert.equal((await request(page)).status,200);
    console.log('Experimental MAC blocking, gateway, duplicate, restart, off switch and unblock passed');
    console.log('Number migration, same-IP isolation, cookie reuse, persistent 404, diagnostic probe and unblock passed');
  } finally {
    server.close();
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
}
run().catch(err=>{console.error(err);process.exitCode=1});
