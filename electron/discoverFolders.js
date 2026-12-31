'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

// 只检查约定的目录层级。不读取客户端配置、消息库或任何接收文件。
async function directories(parent, accepts) {
  try {
    const entries = await fs.readdir(parent, { withFileTypes: true });
    return entries.filter(e => e.isDirectory() && !e.isSymbolicLink() && accepts(e.name))
      .map(e => path.join(parent, e.name));
  } catch { return []; }
}

async function directory(dir) {
  try { return (await fs.lstat(dir)).isDirectory(); }
  catch { return false; }
}

// 一次只核对一个固定后缀，避免进入媒体缓存和符号链接。
async function candidate(result, label, parent, ...segments) {
  let dir = parent;
  for (const segment of segments) {
    dir = path.join(dir, segment);
    if (!await directory(dir)) return;
  }
  result.set(dir.toLowerCase(), { label, dir });
}

async function discoverFolders(bases) {
  const found = new Map();
  const roots = new Map();
  for (const base of bases) {
    if (!base || !path.isAbsolute(base)) continue;
    if (path.basename(base) === 'nt_data') {
      if (await directory(base)) {
        for (const account of await directories(base, n => /^\d+$/.test(n))) {
          await candidate(found, 'QQ · NT', account, 'File');
        }
      }
      continue;
    }
    for (const name of ['xwechat_files','WeChat Files','Tencent Files','TencentFiles']) {
      const root = path.join(base, name);
      roots.set(root.toLowerCase(), root);
    }
  }
  await Promise.all([...roots.values()].map(async root => {
    if (!await directory(root)) return;
    const name = path.basename(root);
    const qq = name.startsWith('Tencent');
    const accounts = await directories(root, n => qq ? /^\d+$/.test(n) : !n.startsWith('.') && !/^(all[ _]?users|applet|backup|temp)$/i.test(n));
    for (const account of accounts) {
      if (qq) {
        await candidate(found, 'QQ · FileRecv', account, 'FileRecv');
        for (const nt of await directories(account, n => /^nt_qq(?:_[\w-]+)?$/i.test(n))) {
          await candidate(found, 'QQ · NT', nt, 'nt_data', 'File');
        }
      } else if (name === 'xwechat_files') {
        await candidate(found, '微信 · 4.x', account, 'msg', 'file');
      } else {
        await candidate(found, '微信 · 旧版', account, 'FileStorage', 'File');
      }
    }
  }));
  return [...found.values()].sort((a,b) => a.dir.localeCompare(b.dir));
}

function commonBases(documents, home, appData) {
  const bases = [path.join(appData, 'Tencent', 'QQ', 'nt_qq', 'nt_data')];
  // 仅检查常见位置。自定义盘符或目录由用户手动添加。
  for (const base of [documents, home, 'C:\\', 'D:\\', 'E:\\', 'F:\\']) {
    bases.push(base, path.join(base, 'Tencent'), path.join(base, 'QQ'));
  }
  return bases;
}

module.exports = { commonBases, discoverFolders };
