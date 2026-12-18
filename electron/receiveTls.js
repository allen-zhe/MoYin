'use strict';

const fs = require('node:fs');
const net = require('node:net');
const tls = require('node:tls');
const crypto = require('node:crypto');
const dns = require('node:dns');

function readPem(file, label) {
  if (typeof file !== 'string' || !file || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(file))) {
    throw new Error('请选择本机的' + label + '文件。');
  }
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error();
    return fs.readFileSync(file);
  } catch {
    throw new Error('无法读取' + label + '，请重新选择 PEM 文件。');
  }
}

// Keep PEM bytes in the main process. Only metadata goes into receiver.info().
function loadTls(config) {
  if (!config?.enabled) return null;
  const hostname = String(config.hostname || '').trim().toLowerCase();
  if (hostname.length > 253 || !hostname.includes('.') || net.isIP(hostname)
    || !/[a-z]/.test(hostname.split('.').at(-1))
    || hostname.split('.').some((part) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) {
    throw new Error('请输入完整域名，不含协议、端口和路径。');
  }
  const cert = readPem(config.certPath, '证书链');
  const key = readPem(config.keyPath, '私钥');
  let leaf;
  try { leaf = new crypto.X509Certificate(cert); }
  catch { throw new Error('无法识别证书，请选择包含站点证书和中间证书的 PEM 文件。'); }
  const expires = Date.parse(leaf.validTo);
  if (Date.now() < Date.parse(leaf.validFrom) || Date.now() >= expires) {
    throw new Error('证书已过期或尚未生效，请检查证书和电脑时间。');
  }
  if (!leaf.checkHost(hostname, { subject: 'never', partialWildcards: false })) {
    throw new Error('证书未覆盖该域名，请检查域名和证书。');
  }
  const options = { cert, key, minVersion: 'TLSv1.2' };
  try { tls.createSecureContext(options); }
  catch { throw new Error('证书与私钥不匹配或格式错误，请使用未加口令的 PEM 私钥。'); }
  return {
    options, hostname, expires,
    id: hostname + ':' + crypto.createHash('sha256').update(cert).digest('hex'),
  };
}

// A diagnostic only. Never send a connection code to an address returned by DNS.
async function checkDns(hostname, address) {
  let timer;
  try {
    const entries = await Promise.race([
      dns.promises.lookup(hostname, { all: true }),
      new Promise((_, reject) => { timer = setTimeout(reject, 2500); }),
    ]);
    if (entries.length && entries.every((entry) => entry.address === address)) return '';
    return '请检查 DNS 或代理。域名应只解析到所选网卡 ' + address + '，当前解析为 ' +
      entries.slice(0, 2).map((entry) => entry.address).join('、') + '。';
  } catch {
    return '域名解析失败，请检查网络和 DNS 记录，目标地址为 ' + address + '。';
  } finally { clearTimeout(timer); }
}

module.exports = { loadTls, checkDns };
