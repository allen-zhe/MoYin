import assert from 'node:assert/strict';
import os from 'node:os';
import http from 'node:http';
import { lanInterfaces, checkLocal } from '../electron/receiveNetwork.js';
import { ReceiveServer } from '../electron/receiver.js';

const v4 = (address) => [{ address, family: 'IPv4', internal: false }];
const adapters = {
  'vEthernet (Default Switch)': v4('192.168.1.1'),
  Meta: v4('198.18.0.1'),
  Ethernet: v4('192.168.1.100'),
  WLAN: v4('10.252.243.118'),
  other: v4('169.254.2.8'),
  loopback: v4('127.0.0.1'),
};
assert.deepEqual(lanInterfaces(adapters).map((n) => n.name), ['WLAN', 'Ethernet']);
const server = new ReceiveServer();
const occupied = http.createServer();
const original = os.networkInterfaces;
try {
  await new Promise((resolve) => occupied.listen(0, '0.0.0.0', resolve));
  const requested = occupied.address().port;
  const [a, b] = await Promise.all([server.start(requested), server.start(requested)]);
  assert.equal(a.url, b.url);
  assert.equal(a.token, b.token);
  assert.notEqual(a.port, requested);
  const local = 'http://127.0.0.1:' + a.port;
  const result = await server.diagnose();
  if (result.url) {
    assert.equal(result.localOK, true);
    assert.equal(result.lastVisit, null, 'Self-test does not count as a phone');
    assert.equal((await fetch(result.url)).status, 200);
    console.log('Current interface passed local HTTP verification.');
  }
  const connect = await fetch(local + '/');
  assert.equal(connect.status, 200);
  assert.ok(!(await connect.text()).includes(a.token));
  const manual = await fetch(local + '/r?code=' + a.token.toUpperCase());
  assert.ok((await manual.text()).includes('打印设置'));
  assert.equal((await fetch(local + '/r/' + a.token, { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(local + '/api/status?token=wrong')).status, 403);
  assert.equal(await checkLocal({ ...a, address: 'not-an-interface' }), false);

  os.networkInterfaces = () => adapters;
  const wifi = server.info();
  assert.equal(wifi.url, 'http://10.252.243.118:' + a.port + '/r/' + a.token);
  assert.equal(server.info('192.168.1.100').address, '192.168.1.100');
  assert.equal(server.info('not-an-interface').url, wifi.url);
  os.networkInterfaces = () => ({ WLAN: v4('172.20.10.4') });
  const switched = await server.start(requested);
  assert.equal(switched.url, 'http://172.20.10.4:' + a.port + '/r/' + a.token);
  assert.equal(server.info('192.168.1.100').url, switched.url);
  os.networkInterfaces = () => ({ Meta: v4('198.18.0.1') });
  assert.equal(server.info().url, '');
  os.networkInterfaces = original;

  await server.stop();
  const restarted = await server.start(0);
  assert.notEqual(restarted.token, a.token);
  const old = await fetch('http://127.0.0.1:' + restarted.port + '/r/' + a.token);
  assert.equal(old.status, 403);
  const page = await old.text();
  assert.ok(page.includes('连接码无效或已过期'));
  assert.ok(!page.includes(restarted.token));
  console.log('Hotspot, QR refresh, port fallback, concurrent start, manual connection and expired code passed.');
} finally {
  os.networkInterfaces = original;
  await server.stop();
  occupied.close();
}
