'use strict';

const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');

function lanInterfaces(interfaces = os.networkInterfaces()) {
  const results = [];
  const seen = new Set();
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const { address, internal, family } of entries || []) {
      if (internal || (family !== 'IPv4' && family !== 4) || !net.isIPv4(address)) continue;
      if (/^(0\.|127\.|169\.254\.|198\.(18|19)\.)/.test(address) || seen.has(address)) continue;
      const wireless = /wi-?fi|wlan|wireless|无线|^wl[a-z0-9]+$/i.test(name);
      const virtual = /vEthernet|VMware|VirtualBox|VPN|Tailscale|ZeroTier|WireGuard|Docker|Loopback|^Meta$|^tun\d*|^utun|^tap|虚拟/i.test(name);
      const privateIP = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
      if (virtual || (!wireless && !privateIP)) continue;
      seen.add(address);
      results.push({ name, address, wireless });
    }
  }
  return results.sort((a, b) => Number(b.wireless) - Number(a.wireless));
}

// 自检带有连接码，只能直连本机网卡。TLS 用域名做 SNI 和证书校验，
// 不能把 host 替换成域名，否则 DNS 指向旧地址时可能把连接码发送给别的机器。
function checkLocal(info) {
  if (!info.running || !info.address || !info.interfaces.some((it) => it.address === info.address)) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const client = info.hostname ? https : http;
    const request = client.get({
      ...(info.hostname ? { servername: info.hostname, headers: { Host: info.hostname + ':' + info.port } } : {}),
      host: info.address, port: info.port, path: '/api/status?token=' + info.token,
      agent: false, timeout: 1800,
    }, (res) => {
      res.resume();
      resolve(res.statusCode === 200 && res.headers['x-moprint'] === 'receiver');
    });
    request.once('timeout', () => request.destroy());
    request.once('error', () => resolve(false));
  });
}

module.exports = { lanInterfaces, checkLocal };
