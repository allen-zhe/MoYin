'use strict';

// 检查 GitHub Releases 上的最新版本。使用 Electron net（跟随系统代理 / 证书），
// 不依赖额外网络库；请求失败时静默返回，不影响启动。
const { net } = require('electron');

const REPO = 'allen-zhe/MoYin';
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;

function parseVersion(value) {
  return String(value || '')
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]
    .split('.')
    .map((n) => Number(n) || 0);
}

function compareVersions(a, b) {  const left = parseVersion(a);
  const right = parseVersion(b);
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const x = left[i] || 0;
    const y = right[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function fetchJson(url, timeoutMs = 9000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    let request;
    try {
      request = net.request({ method: 'GET', url, redirect: 'follow' });
    } catch (err) {
      return done({ ok: false, error: err.message });
    }
    const timer = setTimeout(() => {
      try { request.abort(); } catch { /* ignore */ }
      done({ ok: false, error: 'timeout' });
    }, timeoutMs);
    request.setHeader('User-Agent', 'MoPrint-Updater');
    request.setHeader('Accept', 'application/vnd.github+json');
    request.on('response', (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk.toString('utf8'); });
      response.on('end', () => {
        clearTimeout(timer);
        if (response.statusCode !== 200) {
          done({ ok: false, status: response.statusCode });
          return;
        }
        try {
          const json = JSON.parse(body);
          done({ ok: true, json });
        } catch (err) {
          done({ ok: false, error: 'bad json' });
        }
      });
      response.on('error', (err) => { clearTimeout(timer); done({ ok: false, error: err.message }); });
    });
    request.on('error', (err) => { clearTimeout(timer); done({ ok: false, error: err.message }); });
    request.end();
  });
}

async function checkLatest(currentVersion) {
  const res = await fetchJson(LATEST_URL);
  if (!res.ok) return { ok: false, error: res.error || `HTTP ${res.status || '?'}` };
  const data = res.json || {};
  const latest = String(data.tag_name || '').replace(/^v/i, '') || (data.name || '').replace(/^.*?(\d+\.\d+\.\d+).*$/, '$1');
  if (!latest) return { ok: false, error: '没有版本号' };
  const newer = compareVersions(latest, currentVersion) > 0;
  return {
    ok: true,
    current: currentVersion,
    latest,
    newer,
    name: data.name || `v${latest}`,
    url: data.html_url || `https://github.com/${REPO}/releases/tag/v${latest}`,
    notes: String(data.body || '').slice(0, 4000),
    publishedAt: data.published_at || '',
  };
}

module.exports = { checkLatest, compareVersions };
