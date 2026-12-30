'use strict';
const fs = require('fs');
const crypto = require('crypto');

// Never treat gateways, multicast entries or ambiguous ARP mappings as clients.
function peerMac(ip, arp, routes) {
  const hops = routes.split('\n').map(s=>s.trim().split(/\s+/))
    .filter(p=>p.length===5 && require('net').isIPv4(p[0]) && require('net').isIPv4(p[3]));
  if (!hops.some(p=>p[0]==='0.0.0.0') || hops.some(p=>p[2]===ip || p[3]===ip)) return '';
  const entries = arp.split('\n').map(s=>s.trim().toLowerCase().split(/\s+/))
    .filter(p=>require('net').isIPv4(p[0]));
  const matches = entries.filter(p=>p[0]===ip);
  if (matches.length!==1) return '';
  const mac = matches[0][1];
  if (!/^[0-9a-f]{2}(-[0-9a-f]{2}){5}$/.test(mac) || parseInt(mac.slice(0,2),16)%2 || mac==='00-00-00-00-00-00') return '';
  return entries.some(p=>p[0]!==ip && p[1]===mac) ? '' : mac;
}

async function windowsTables(){
  if (process.platform!=='win32') return ['', ''];
  const run = async (file,args) => {
    const exe = require('path').join(process.env.SystemRoot,'System32',file);
    return (await require('util').promisify(require('child_process').execFile)(
      exe,args,{windowsHide:true,timeout:1800})).stdout;
  };
  return Promise.all([run('arp.exe',['-a']),run('route.exe',['PRINT','-4'])]);
}

// Cookie only establishes continuity of a browser profile. Never grant membership
// or return contact details based on it. Keep IPs in memory only.
class MobileAccess {
  constructor(file, enabled=()=>false, tables=windowsTables) {
    this.enabled = enabled;
    this.tables = tables;
    this.file = file;
    this.recent = new Map();
    if (fs.existsSync(file)) {
      const { secret, blocked } = JSON.parse(fs.readFileSync(file,'utf8'));
      if (!/^[a-f0-9]{64}$/.test(secret) || !Array.isArray(blocked)) throw Error('访问设置损坏');
      this.secret = secret;
      this.blocked = new Set(blocked);
    } else {
      this.secret = crypto.randomBytes(32).toString('hex');
      this.blocked = new Set();
      this.save(this.blocked);
    }
    this.cookie = 'moyin_' + this.sign('store').slice(0,12);
  }
  sign(id) {
    return crypto.createHmac('sha256',this.secret).update(id).digest('hex');
  }
  save(set) {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp,JSON.stringify({secret:this.secret,blocked:[...set]}),{mode:0o600});
    fs.renameSync(tmp,this.file);
    this.blocked = set;
  }
  read(req) {
    const pair = (req.headers.cookie || '').split(/;\s*/).find(s=>s.startsWith(this.cookie+'='));
    const [id,mac] = pair?.slice(this.cookie.length+1).split('.') || [];
    return /^[a-f0-9]{16}$/.test(id) && mac === this.sign(id) ? id : '';
  }
  open(req,res) {
    const id = req.browserId || crypto.randomBytes(8).toString('hex');
    res.setHeader('Set-Cookie',this.cookie+'='+id+'.'+this.sign(id)+'; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax'+(req.socket.encrypted?'; Secure':''));
    this.touch(id,req);
    return id;
  }
  touch(id,req,order) {
    const row = this.recent.get(id);
    this.recent.delete(id);
    this.recent.set(id,{id,network:req.network,ip:req.socket.remoteAddress,time:Date.now(),order:order||row?.order});
    if(this.recent.size>100) this.recent.delete(this.recent.keys().next().value);
  }
  async identify(ip) {
    if(!this.enabled() || !require('net').isIPv4(ip) || ip.startsWith('127.')) return '';
    try {
      // Share concurrent reads only. Never cache a previous occupant of a DHCP address.
      this.reading ||= this.tables().finally(()=>{this.reading=null});
      const mac=peerMac(ip,...await this.reading);
      return mac && this.enabled() ? 'mac:'+this.sign('network:'+mac) : '';
    } catch { return ''; }
  }
  denied(req) {
    return this.blocked.has(req.browserId) || !!(req.network && this.enabled() && this.blocked.has(req.network));
  }
  async view(id,block) {
    if (id?.startsWith('mac:') && block) {
      const row=[...this.recent.values()].find(r=>r.network===id && Date.now()-r.time<45000);
      if (!row || await this.identify(row.ip)!==id) throw Error('请刷新访问记录');
      const next=new Set(this.blocked);
      next.add(id);
      this.save(next);
    }
    return this.list(id,block);
  }
  list(id,block) {
    if (id && typeof block==='boolean' && (this.recent.has(id)||this.blocked.has(id))) {
      const next = new Set(this.blocked);
      if(block) next.add(id); else next.delete(id);
      this.save(next);
    }
    return [...new Set([...this.blocked,...[...this.recent.keys()].reverse()])]
      .map(id=>({id,...this.recent.get(id),blocked:this.blocked.has(id)}));
  }
}
module.exports = { MobileAccess, peerMac };
