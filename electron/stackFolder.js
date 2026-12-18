const fs = require('fs/promises');
const path = require('path');

async function createStackFolder(base, name) {
  const safe = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/, '');
  if (!safe) throw new Error('请填写有效的堆叠名称');
  await fs.mkdir(base, { recursive: true });
  // 编号可回收，磁盘文件夹不可复用。让 mkdir 原子地判重，避免并发创建时共用目录。
  for (let n = 1; ; n++) {
    const leaf = n === 1 ? safe : safe + ' (' + n + ')';
    const target = path.join(base, leaf);
    try {
      await fs.mkdir(target);
      return { path: target, name: leaf };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

module.exports = { createStackFolder };
