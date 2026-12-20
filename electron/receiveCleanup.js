'use strict';

const fs = require('node:fs');
const path = require('node:path');

// 只允许清理本次完整打印的上传件。手机堆叠里也能拖入本地原件，
// 所以不能仅凭 stack.source 判断，更不能让前端直接传一个待删除路径。
async function cleanupReceived(state, jobId, trashItem) {
  const task = state.tasks.find((t) => t.id === jobId);
  const stack = state.stacks.find((s) => s.id === task?.stackId);
  const result = { removed: [], kept: 0 };
  if (!state.settings.deleteAfterScan || !task || task.kind !== 'print' || task.state !== 'done'
    || task.preview || task.simulated || task.pageRange || stack?.source !== 'receive') return result;

  // 同一个上传件可以同时用于多笔订单。仍被其他堆叠引用时，保留原件供后续打印。
  const key = (p) => path.win32.normalize(p).toLowerCase();
  const shared = new Set();
  for (const other of state.stacks) {
    if (other === stack) continue;
    for (const f of other.files || []) if (f.path) shared.add(key(f.path));
  }
  for (const file of stack.files) {
    if (file.source !== 'receive' || file.lastJobId !== jobId || file.role === 'cover' || !(file.printed > 0)) continue;
    if (!file.path || shared.has(key(file.path))) { result.kept++; continue; }
    try {
      // 同名文件可能已被替换。旧记录没有接收时的修改时间，保守地保留原件。
      const stat = await fs.promises.lstat(file.path);
      if (!stat.isFile() || stat.size !== file.size || stat.mtimeMs !== file.mtime) {
        result.kept++;
        continue;
      }
      await trashItem(file.path);
      result.removed.push(file.id);
    } catch { result.kept++; }
  }
  return result;
}

module.exports = { cleanupReceived };
