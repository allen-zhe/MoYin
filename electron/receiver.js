'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { loadTls, checkDns } = require('./receiveTls');
const { pipeline } = require('stream/promises');
const crypto = require('crypto');
const {mobilePricing} = require('./mobileOrder');
const Busboy = require('busboy');
const { lanInterfaces, checkLocal } = require('./receiveNetwork');

const ALLOWED_EXT = new Set([
  '.pdf', '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff', '.txt',
  '.doc', '.docx', '.rtf', '.xls', '.xlsx', '.xlsm', '.csv', '.ppt', '.pptx', '.pptm',
]);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff']);

function isImageExt(ext) {
  const value = String(ext || '').toLowerCase();
  return IMAGE_EXT.has(value) || IMAGE_EXT.has(`.${value}`);
}

const PAPER_DEFAULT_DUPLEX = { A4: 'longEdge', A3: 'shortEdge' };

function makeToken() {
  return crypto.randomBytes(4).toString('hex');
}

function lanAddress() {
  return lanInterfaces()[0]?.address || '';
}

function safeName(input) {
  const base = path.basename(String(input || 'file')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  const ext = path.extname(base);
  return base.length > 120 ? base.slice(0, Math.max(1, 120 - ext.length)) + ext : (base || 'file');
}

const MAX_FILES = 12;
const MAX_BYTES = 200 * 1024 * 1024;

function reserveFile(dir, name) {
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  for (let n = 1; n < 10000; n++) {
    const target = path.join(dir, n === 1 ? name : stem + '-' + n + ext);
    try {
      const fd = fs.openSync(target, 'wx');
      return { target, out: fs.createWriteStream(target, { fd }) };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('同名文件过多，请改名后重试。');
}

function cleanFiles(files) {
  for (const file of files) {
    try { fs.unlinkSync(file.path); } catch { /* already removed */ }
  }
}

// Reserve names up front. Keep multipart order even when small files finish first.
async function readFiles(req, dir, limit) {
  const parser = Busboy({
    headers: req.headers, defParamCharset: 'utf8',
    limits: { files: limit, fileSize: MAX_BYTES + 1, fields: 20, fieldSize: 16384 },
  });
  const fields = Object.create(null);
  const files = [];
  const writes = [];
  let error = '';
  parser.on('field', (key, value, info) => {
    if (info.valueTruncated) error = '订单信息过长。';
    fields[key] = value;
  });
  parser.on('fieldsLimit', () => { error = '订单信息过多。'; });
  parser.on('filesLimit', () => { error = '文件数量超出限制，请分单提交。'; });
  parser.on('file', (_, stream, info) => {
    const name = safeName(info.filename);
    const ext = path.extname(name).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) error = '不支持的文件类型：' + (ext || '未知');
    if (error) return stream.resume();
    let sink;
    try { sink = reserveFile(dir, name); }
    catch { error = '电脑无法保存文件，请联系店员检查接收目录。'; return stream.resume(); }
    const file = {
      id: crypto.randomUUID(), name, path: sink.target, size: 0,
      ext: ext.slice(1), receivedAt: Date.now(), source: 'receive',
    };
    files.push(file);
    stream.on('data', (chunk) => { file.size += chunk.length; });
    stream.on('limit', () => { error = '单个文件不能超过 200 MB。'; });
    writes.push(pipeline(stream, sink.out).catch(() => {
      error = '文件写入失败，请检查电脑磁盘空间。';
      parser.destroy(new Error(error));
    }));
  });
  try { await pipeline(req, parser); }
  catch { error ||= '传输中断，请重新提交。'; }
  await Promise.all(writes);
  if (!files.length) error ||= '没有收到文件。';
  if (files.some((f) => !f.size)) error ||= '不能提交空文件。';
  if (error) {
    cleanFiles(files);
    throw new Error(error);
  }
  // 文件流关闭后再记时间，供自动清理时识别原始接收件。缺少时间时禁止自动清理。
  for (const file of files) {
    try { file.mtime = fs.statSync(file.path).mtimeMs; }
    catch { /* 允许保留文件记录，清理时缺少 mtime 会跳过。 */ }
  }
  return { fields, files };
}

function setSpec(file, spec) {
  file.role = spec.role === 'cover' ? 'cover' : 'print';
  file.requestedPaper = spec.paper === 'A3' ? 'A3' : 'A4';
  file.requestedColor = spec.color === 'color' ? 'color' : 'mono';
  file.requestedDuplex = isImageExt(file.ext) ? 'simplex'
    : ['simplex', 'longEdge', 'shortEdge'].includes(spec.duplex) ? spec.duplex : PAPER_DEFAULT_DUPLEX[file.requestedPaper];
}

// 手机共享的是门店名录，绝不从客户档案或已收订单反向推导地址。
function publicAreas(getAreas) {
  try {
    return getAreas().map(({name,buildings,buildingLabel,unitLabel,unitMode,units})=>({
      buildingLabel:typeof buildingLabel==='string'?buildingLabel:undefined,
      unitLabel:typeof unitLabel==='string'?unitLabel:undefined,
      unitMode:['none','free','list'].includes(unitMode)?unitMode:undefined,
      units:unitMode==='list'&&Array.isArray(units)?units.filter(u=>typeof u==='string'):undefined,
      name, buildings:buildings.filter(b=>typeof b==='string' && b.trim())
    })).filter(a=>typeof a.name==='string' && a.name.trim() && a.buildings.length);
  } catch { return []; }
}

function readDelivery(fields,areas) {
  // 兼容升级前打开的自提页面。自提时丢弃所有隐藏的地址字段。
  if (fields.fulfillment==null || fields.fulfillment==='pickup') return {method:'到店自提'};
  if (fields.fulfillment!=='delivery') throw new Error('请重新选择取件方式。');
  const area=areas.find(a=>a.name===fields.area);
  if (!area || !area.buildings.includes(fields.building)) throw new Error('配送范围已更新，请重新选择小区和楼栋。');
  const unit=(fields.unit||'').trim(), room=(fields.room||'').trim();
  if(unit && (area.unitMode==='none'||(area.unitMode==='list'&&!area.units?.includes(unit))))throw new Error('地址选项已变化，请重新选择。');
  if(!room || room.length>24 || unit.length>20 || /[\x00-\x1f\x7f]/.test(unit+room))throw new Error('请检查单元和房号。');
  return {method:'配送',area:area.name,building:fields.building,unit,room};
}

function readOrder(files, fields, bindings,areas) {
  const name = (fields.name ?? fields.nickname ?? '').trim().slice(0, 40);
  const phone = (fields.phone || '').replace(/[\s()-]/g,'').replace(/^(?:\+86|0086)/,'');
  if (!name) throw new Error('请填写姓名。');
  if ((fields.fulfillment!=='pickup'||fields.phone?.trim()) && !/^1\d{10}$/.test(phone)) throw new Error('手机号需要是 11 位数字。');
  const copies = Math.max(1, Math.min(99, Math.floor(Number(fields.copies)) || 1));
  const collate = copies < 2 || !['false', '0', 'off'].includes(String(fields.collate).toLowerCase());
  const binding = fields.binding ? JSON.parse(fields.binding) : null;
  const specs = fields.specs ? JSON.parse(fields.specs) : files.map(() => fields);
  if (!Array.isArray(specs) || specs.length !== files.length) throw new Error('文件与规格不匹配。');
  files.forEach((file, i) => {
    setSpec(file, specs[i]);
    if (file.role === 'print') Object.assign(file, { requestedCopies: copies, requestedCollate: collate });
  });
  const covers = files.filter((f) => f.role === 'cover');
  const first = files.find((f) => f.role === 'print');
  if (!first) throw new Error('请至少添加一个正文文件。');
  if (files.length - covers.length > MAX_FILES) throw new Error('每单最多 12 个正文文件。');
  if (covers.length > 1 || (covers.length && !bindings.some((b) => b.id === binding?.id && b.cover))) {
    throw new Error('请确认装订方式支持上传一份封面。');
  }
  return {
    name, ...(fields.name==null?{nickname:name}:{}), phone, delivery:readDelivery(fields,areas), copies, collate, binding, note: (fields.note || '').trim().slice(0, 120),
    paper: first.requestedPaper, color: first.requestedColor, duplex: first.requestedDuplex,
  };
}

// 仅下发当前方案的公开计价字段，不传客户资料、成本或打印机配置。
function pricingKey(state) {
  const {scheme,list,auto}=mobilePricing(state);
  return crypto.createHash('sha256').update(JSON.stringify([list,auto,(list||auto)?scheme?.id:null])).digest('hex').slice(0,20);
}
function mobilePage(token, bindings, areas=[], state={}, siteKey="local") {
  const {scheme,list,auto:autoQuote}=mobilePricing(state);
  const prices = !list ? null : (scheme?.items || []).map(item => ({
    name:item.name, unit:item.unit || '面', price:Number(item.price)||0, mode:item.priceMode,
    tiers:(item.tiers||[]).map(({qty,price})=>({qty,price})),
    discount:item.amountDiscount?.enabled ? { threshold:item.amountDiscount.threshold, rate:item.amountDiscount.rate } : null,
  }));
  if (!prices) bindings = bindings.map(({price,options,...b})=>({...b,options:options?.map(({price,...o})=>o)}));
  const asset = (name) => fs.readFileSync(path.join(__dirname, 'mobile', name), 'utf8');
  const config = { pricingKey:pricingKey(state), siteKey, prices, autoQuote, token, bindings, areas, paperDefault: PAPER_DEFAULT_DUPLEX,
    extensions: [...ALLOWED_EXT], images: [...IMAGE_EXT], maxFiles: MAX_FILES, maxBytes: MAX_BYTES };
  return asset('index.html')
    .replace('/* styles */', () => asset('style.css'))
    .replace('<!-- access-notice -->',state.settings?.mobileAccessNotice === true
      ? '<small>本站使用浏览器 Cookie 管理访问，门店可查看连接 IP 并核对局域网接口标识。</small>' : '')
    .replace('<!-- printer -->', () => asset('printer.svg'))
    .replace('/* config */', () => 'const config = ' + JSON.stringify(config).replace(/</g, '\\u003c') + ';')
    .replace('/* client */', () => asset('order.js'));
}

class ReceiveServer {
  constructor({ access, onFiles, onLog, resolveDir, quote, getBindings, getAreas, getPricing, quoteCart } = {}) {
    this.onFiles = onFiles || (() => {});
    this.onLog = onLog || (() => {});
    this.resolveDir = resolveDir || (() => '');
    this.quote = quote || (async () => null);
    this.access = access;
    this.getPricing = getPricing || (()=>({}));
    this.allowQuote = () => mobilePricing(this.getPricing()).auto;
    this.getAreas = getAreas || (()=>[]);
    this.getBindings = getBindings || (() => []);
    this.quoteCart = quoteCart || (async () => null);
    this.server = null;
    this.tlsInfo = null;
    this.startError = '';
    this.port = 0;
    this.token = makeToken();
    this.preferredPort = 0;
    this.transition = Promise.resolve();
    this.visits = new Map();
    this.startedAt = 0;
    this.receipts = new Map();
  }

  info(preferredAddress) {
    const interfaces = lanInterfaces();
    const address = (interfaces.find((entry) => entry.address === preferredAddress) || interfaces[0])?.address || '';
    const running = !!this.server?.listening;
    const hostname = this.tlsInfo?.hostname || '';
    const base = hostname ? 'https://' + hostname : 'http://' + address;
    return {
      running, interfaces, address, port: running ? this.port : 0, preferredPort: this.preferredPort,
      token: running ? this.token : '',
      hostname, expires: this.tlsInfo?.expires, startError: this.startError,
      url: running && address ? `${base}:${this.port}/r/${this.token}` : '',
      startedAt: this.startedAt,
      lastVisit: running ? this.visits.get(address) || null : null,
    };
  }

  async diagnose(preferredAddress) {
    const info = this.info(preferredAddress);
    const [localOK, dnsError] = await Promise.all([
      checkLocal(info),
      info.hostname && info.address ? checkDns(info.hostname, info.address) : '',
    ]);
    const current = this.info(preferredAddress);
    // HTTPS 地址只含域名，换网后 URL 可能完全相同，旧网卡的自检不能沿用。
    if (current.url !== info.url || current.address !== info.address) return current;
    return { ...current, localOK, dnsError };
  }

  // 启动、切换协议和刷新地址可能重叠。串行切换保证只有一个监听器持有当前连接码。
  schedule(action) {
    const task = this.transition.then(action);
    this.transition = task.catch(() => {});
    return task;
  }

  start(preferredPort = 18666, config) {
    return this.schedule(async () => {
      const port = Number(preferredPort);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('无效的接收端口。');
      let secure;
      try { secure = loadTls(config); }
      catch (err) {
        await this.closeListener();
        this.startError = err.message;
        throw err;
      }
      this.startError = '';
      // 端口占用时实际端口可能顺延。配置未变时刷新不换码，续签后同路径的证书内容变化仍需重启。
      if (this.server?.listening && this.tlsInfo?.id === secure?.id && (port === this.preferredPort || port === this.port)) {
        this.preferredPort = port;
        return this.info();
      }
      await this.closeListener();
      this.preferredPort = port;
      this.token = makeToken();
      this.receipts.clear();
      this.visits.clear();
      const ports = port ? [port, port + 1, port + 2, 18688, 18689, 0] : [0];
      let lastError;
      for (const p of new Set(ports.filter((n) => n <= 65535))) {
        const handler = (req, res) => {
          req.on('error',()=>res.destroy());
          this.handle(req, res).catch(()=>res.destroy());
        };
        const server = secure ? https.createServer(secure.options, handler) : http.createServer(handler);
        server.keepAliveTimeout = 20000;
        try {
          await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(p, '0.0.0.0', () => {
              server.off('error', reject);
              resolve();
            });
          });
        } catch (err) {
          lastError = err;
          continue;
        }
        this.server = server;
        if (secure) {
          const { id, hostname, expires } = secure;
          this.tlsInfo = { id, hostname, expires };
        }
        this.port = server.address().port;
        this.startedAt = Date.now();
        this.onLog(`手机传输已启动，端口 ${this.port}`);
        return this.info();
      }
      throw lastError || new Error('无法启动手机传输服务');
    });
  }

  stop() {
    return this.schedule(async () => {
      await this.closeListener();
      this.startError = '';
      return this.info();
    });
  }

  async closeListener() {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    this.tlsInfo = null;
    await new Promise((resolve) => server.close(() => resolve()));
  }

  recordVisit(req, status) {
    const { localAddress, remoteAddress } = req.socket;
    if (!localAddress || remoteAddress === localAddress || remoteAddress?.startsWith('127.')) return;
    this.visits.set(localAddress, { status, time: Date.now() });
  }

  async handle(req, res) {
    let url;
    try { url = new URL(req.url || '/', 'http://localhost'); }
    catch { res.writeHead(400); res.end(); return; }
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-moprint': 'receiver',
      });
      res.end(body);
    };

    if (this.access) {
      req.browserId = this.access.read(req);
      if (!this.access.blocked.has(req.browserId)) {
        req.network = await this.access.identify(req.socket.remoteAddress);
        if (res.destroyed) return;
      }
      if (this.access.denied(req)) {
        req.resume();
        return send(404,'Not Found');
      }
      // The desktop connectivity probe has no browser cookie.
      if (!req.browserId && url.pathname !== '/api/status' && url.pathname.startsWith('/api/')) {
        req.resume();
        return send(403,JSON.stringify({ok:false,error:'请允许本站 Cookie 后重新扫码。'}),'application/json');
      }
    }
    if (['GET', 'HEAD'].includes(req.method) && (url.pathname === '/' || url.pathname === '/r' || url.pathname.startsWith('/r/'))) {
      const supplied = url.pathname.startsWith('/r/')
        ? url.pathname.slice(3).replace(/\/$/, '') : (url.searchParams.get('code') || '').trim();
      if (supplied.toLowerCase() !== this.token) {
        if (req.method === 'GET') this.recordVisit(req, supplied ? 'expired' : 'entry');
        const html = fs.readFileSync(path.join(__dirname, 'mobile/connect.html'), 'utf8')
          .replace('<!-- title -->', supplied ? '连接码无效或已过期' : '已连到柜台电脑');
        return send(supplied ? 403 : 200, html, 'text/html; charset=utf-8');
      }
      if (req.method === 'GET') this.recordVisit(req, 'opened');
      if (req.method === 'GET') this.access?.open(req,res);
      let bindings = [];
      try { bindings = this.getBindings() || []; } catch { bindings = []; }
      return send(200, mobilePage(this.token, bindings, publicAreas(this.getAreas), this.getPricing(), this.access?.cookie), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/areas') {
      if (url.searchParams.get('token') !== this.token) return send(403,'连接已失效');
      return send(200,JSON.stringify(publicAreas(this.getAreas)),'application/json; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      if (url.searchParams.get('token') !== this.token) {
        this.recordVisit(req, 'expired');
        return send(403, '连接已失效');
      }
      if (req.browserId) this.access?.touch(req.browserId,req);
      this.recordVisit(req, 'connected');
      return send(200, JSON.stringify({ ok: true, running: true, pricingKey:pricingKey(this.getPricing()), time: Date.now() }), 'application/json; charset=utf-8');
    }
    if (req.method === 'POST' && url.pathname === '/api/upload') {
      if (url.searchParams.get('token') !== this.token) {
        return send(403, JSON.stringify({ ok: false, error: '连接码已失效，请重新扫码。' }), 'application/json; charset=utf-8');
      }
      return this.receive(req, res, send);
    }
    if (['/api/estimate','/api/quote'].includes(url.pathname) && !this.allowQuote()) {
      req.resume();
      return send(403, JSON.stringify({ok:false,error:'商家已关闭自动报价，请刷新页面。'}), 'application/json');
    }
    if (req.method === 'POST' && url.pathname === '/api/estimate') {
      if (url.searchParams.get('token') !== this.token) {
        return send(403, JSON.stringify({ ok: false, error: '连接码已失效，请重新扫码。' }), 'application/json; charset=utf-8');
      }
      return this.estimate(req, res, send);
    }
    if (req.method === 'POST' && url.pathname === '/api/quote') {
      if (url.searchParams.get('token') !== this.token) {
        return send(403, JSON.stringify({ ok: false, error: '连接码已失效，请重新扫码。' }), 'application/json; charset=utf-8');
      }
      const before=pricingKey(this.getPricing());
      req.setEncoding('utf8');
      let body = '';
      req.on('data', (chunk) => { body += chunk.toString('utf8'); if (body.length > 512 * 1024) req.destroy(); });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(body || '{}');
          const result = await this.quoteCart(payload);
          if(!this.allowQuote()||before!==pricingKey(this.getPricing())) return send(403,JSON.stringify({ok:false,error:'价格设置已变化，请刷新'}),'application/json');
          send(200, JSON.stringify({ ok: true, ...result }), 'application/json; charset=utf-8');
        } catch (err) {
          send(400, JSON.stringify({ ok: false, error: err.message || '计算失败' }), 'application/json; charset=utf-8');
        }
      });
      return undefined;
    }
    return send(404, 'Not found');
  }

  // 重试也按当前设置过滤，柜台收到的订单保留完整金额。
  publicReceipt(receipt) {
    const {files,file,order} = JSON.parse(receipt);
    const policy=mobilePricing(this.getPricing());
    if (policy.auto && (!policy.scheme || order?.schemeId===policy.scheme.id)) {
      const {schemeId,...visible}=order||{};
      return JSON.stringify({ok:true,files,file,order:visible,quote:visible});
    }
    return JSON.stringify({ok:true,files,file,order:{no:order.no,note:order.note}});
  }

  async estimate(req, res, send) {
    let dir;
    try {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-quote-'));
      const { fields, files } = await readFiles(req, dir, 1);
      const file = files[0];
      setSpec(file, { ...fields, role: 'print' });
      file.source = 'estimate';
      const result = await this.quote(files, {});
      const pages = Math.max(1, Number(result?.items?.[0]?.pages ?? file.pages) || 1);
      send(200, JSON.stringify({ ok: true, pages, estimated: !!file.estimated }), 'application/json; charset=utf-8');
    } catch (err) {
      send(400, JSON.stringify({ ok: false, error: err.message || '无法读取页数。' }), 'application/json; charset=utf-8');
    } finally {
      if (dir) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* temporary directory */ }
    }
  }

  async receive(req, res, send) {
    const json = 'application/json; charset=utf-8';
    const rawKey = req.headers['x-order-id'];
    const key = (req.browserId || '') + ':' + rawKey;
    const retryable = typeof rawKey === 'string' && /^[a-f0-9]{32}$/.test(rawKey);
    // A lost response can be retried without dispatching a second print order.
    if (retryable && this.receipts.has(key)) {
      req.resume();
      const cached = this.receipts.get(key);
      if (!cached) return send(409, JSON.stringify({ ok: false, error: '订单仍在处理中，请稍后重试。' }), json);
      return send(200, this.publicReceipt(cached), json);
    }
    if (retryable) this.receipts.set(key, null);
    let files = [];
    try {
      const dir = String(this.resolveDir() || '').trim()
        || path.join(require('electron').app.getPath('userData'), 'received', new Date().toISOString().slice(0, 10));
      fs.mkdirSync(dir, { recursive: true });
      const batch = await readFiles(req, dir, MAX_FILES + 1);
      files = batch.files;
      const contact = readOrder(files, batch.fields, this.getBindings(),publicAreas(this.getAreas));
      const order = await this.quote(files, contact);
      const publicFiles = files.map(({ id, name, pages, role }) => ({ id, name, pages, role }));
      // 未公开时不缓存可向手机重放的金额，避免事后重新开启时泄露。
      const cachedOrder=this.allowQuote()?order:{no:order.no,note:order.note};
      const receipt = JSON.stringify({ ok: true, files: publicFiles, file: publicFiles[0], order:cachedOrder });
      if (this.access?.denied(req)) throw Error('Not Found');
      if (req.browserId) contact.browserId = req.browserId;
      await this.onFiles(files, contact, order);
      this.access?.touch(req.browserId,req,order?.no);
      if (retryable) {
        this.receipts.set(key, receipt);
        if (this.receipts.size > 256) {
          for (const [id, value] of this.receipts) {
            if (value) { this.receipts.delete(id); break; }
          }
        }
      }
      send(200, this.publicReceipt(receipt), json);
    } catch (err) {
      if (retryable) this.receipts.delete(key);
      cleanFiles(files);
      if (err.code) console.error('[receive] upload failed', err);
      const error = err.code || err instanceof SyntaxError || err instanceof TypeError ? '订单保存失败，请联系店员后重试。' : err.message;
      send(400, JSON.stringify({ ok: false, error }), json);
    }
  }
}

module.exports = { ReceiveServer, lanAddress, mobilePage };
