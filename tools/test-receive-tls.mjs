import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import dns from 'node:dns';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ReceiveServer } from '../electron/receiver.js';
import { checkLocal } from '../electron/receiveNetwork.js';
import { checkDns, loadTls } from '../electron/receiveTls.js';

const hostname = 'print.example.test';
if (!process.argv[2]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moprint-tls-'));
  try {
    const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=' + hostname,
      '-addext', 'subjectAltName=DNS:' + hostname, '-keyout', 'key.pem', '-out', 'cert.pem');
    openssl('genrsa', '-out', 'other.pem', '2048');
    // Trust this temporary certificate in the test process only.
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), dir], {
      stdio: 'inherit', env: { ...process.env, NODE_EXTRA_CA_CERTS: path.join(dir, 'cert.pem') },
    });
  } finally { fs.rmSync(dir, { force: true, recursive: true }); }
} else {
  const dir = process.argv[2];
  const config = { enabled: true, hostname, certPath: path.join(dir, 'cert.pem'), keyPath: path.join(dir, 'key.pem') };
  const before = dns.promises.lookup;
  let saved;
  const server = new ReceiveServer({ resolveDir: () => dir, onFiles: (files) => { saved = files; } });
  try {
    assert.throws(() => loadTls({ ...config, hostname: 'https://bad.test' }), /完整域名/);
    assert.throws(() => loadTls({ ...config, hostname: 'bad.test' }), /覆盖/);
    assert.throws(() => loadTls({ ...config, keyPath: path.join(dir, 'other.pem') }), /不匹配/);
    const plain = await server.start(0);
    const info = await server.start(plain.port, config);
    assert.notEqual(info.token, plain.token);
    assert.equal((await server.start(info.port, config)).token, info.token);
    assert.ok(!JSON.stringify(info).includes('PRIVATE KEY'));
    const address = '127.0.0.1';
    const local = { ...info, address, interfaces: [{ address }] };
    assert.equal(await checkLocal(local), true);
    assert.equal(await checkLocal({ ...local, hostname: 'bad.test' }), false);
    dns.promises.lookup = async () => [{ address: info.address || address }];
    assert.equal(await checkDns(hostname, info.address || address), '');
    if (info.address) {
      assert.equal(info.url, 'https://' + hostname + ':' + info.port + '/r/' + info.token);
      assert.ok((await server.diagnose()).localOK);
      // 诊断期间切换热点时，域名和连接码不变，旧 IP 的自检结果仍然要丢弃。
      const original = os.networkInterfaces;
      try {
        const pending = server.diagnose();
        os.networkInterfaces = () => ({ WLAN: [{ address: '192.168.249.171', family: 'IPv4', internal: false }] });
        const switched = await pending;
        assert.equal(switched.url, info.url);
        assert.equal(switched.localOK, undefined);
      } finally { os.networkInterfaces = original; }
    }
    dns.promises.lookup = async () => [{ address: '198.18.0.2' }];
    assert.match(await checkDns(hostname, address), /198\.18/);
    dns.promises.lookup = before;
    await assert.rejects(fetch('http://127.0.0.1:' + info.port + '/'));
    function request(route, body, headers) {
      return new Promise((resolve, reject) => {
        const req = https.request({ host: address, servername: hostname, port: info.port, path: route,
          method: body ? 'POST' : 'GET', headers, agent: false }, (res) => {
          let text = '';
          res.on('data', (chunk) => { text += chunk; });
          res.on('end', () => resolve({ status: res.statusCode, text }));
        });
        req.on('error', reject);
        req.end(body);
      });
    }
    assert.equal((await request('/r/' + plain.token)).status, 403);
    assert.equal((await request('/r/' + info.token)).status, 200);
    const form = new FormData();
    form.set('nickname', 'TLS');
    form.set('phone', '13800000000');
    form.set('file', new Blob(['encrypted test']), 'test.txt');
    const data = new Response(form);
    const result = await request('/api/upload?token=' + info.token, Buffer.from(await data.arrayBuffer()),
      { 'content-type': data.headers.get('content-type') });
    assert.equal(result.status, 200, result.text);
    assert.equal(fs.readFileSync(saved[0].path, 'utf8'), 'encrypted test');
    await assert.rejects(server.start(info.port, { ...config, keyPath: '' }), /私钥/);
    assert.equal(server.info().running, false);
    assert.equal(server.info().url, '');
    console.log('TLS validation, DNS, rotation, HTTPS order, HTTP rejection and startup failure passed.');
  } finally {
    dns.promises.lookup = before;
    await server.stop();
  }
}
