const fs = require('fs');
const path = require('path');
const chokidar = require('chokidar');

function ignored(file, stat, extensions) {
  const parts = file.toLowerCase().split(/[\\/]/);
  const name = parts.at(-1);
  if (name.startsWith('.') || name.startsWith('~$') || stat?.isSymbolicLink()) return true;
  // 微信新账号和月份都要能被发现，但不遍历聊天数据库、头像和媒体缓存。
  const i = parts.lastIndexOf('xwechat_files');
  if (i >= 0 && (parts[i+1] === 'all_users' ||
      (parts[i+2] && parts[i+2] !== 'msg') ||
      (parts[i+3] && parts[i+3] !== 'file'))) return true;
  return stat?.isFile() && !extensions.has(path.extname(name));
}

function watchFolders(dirs, { extensions, checkpoints, seen, prepare, deliver, status, save, delay = 1200 }) {
  const roots = new Map();
  const queue = new Map();
  let busy = false, closed = false;
  // 多目录共用一条转换队列，避免批量复制同时启动大量 Office 进程。
  async function drain() {
    if (busy || closed) return;
    busy = true;
    try {
      while (!closed && queue.size) {
        const [file, task] = queue.entries().next().value;
        const { root, stat } = task;
        try {
          const current = await fs.promises.stat(file);
          if (current.size !== stat.size || current.mtimeMs !== stat.mtimeMs) {
            schedule(root, file, current);
            continue;
          }
          if (!current.isFile() || !current.size || seen(file, current)) continue;
          const info = await prepare(file);
          if (closed || queue.get(file) !== task || root.timers.has(file)) continue;
          const after = await fs.promises.stat(file);
          if (after.size !== current.size || after.mtimeMs !== current.mtimeMs) {
            schedule(root, file, after);
            continue;
          }
          if (!closed) deliver(file, current, info);
        } catch (err) {
          if (!closed && err.code !== 'ENOENT') root.error(err);
        } finally {
          if (queue.get(file) === task) queue.delete(file);
        }
      }
    } finally { busy = false; }
  }
  function schedule(root, file, stat) {
    if (closed || !stat || ignored(file, stat, extensions)) return;
    clearTimeout(root.timers.get(file));
    root.timers.set(file, setTimeout(() => {
      root.timers.delete(file);
      queue.set(file, { root, stat });
      drain();
    }, delay));
  }
  for (const dir of dirs) {
    if (typeof dir !== 'string' || !path.isAbsolute(dir)) continue;
    const key = path.resolve(dir).toLowerCase();
    if (roots.has(key)) continue;
    const since = checkpoints.get(key) ?? Date.now();
    const root = { timers: new Map(), error(err) {
      root.failed = true;
      if (!closed) status(dir, err.code === 'ENOENT' ? '找不到目录' : '监听异常 · ' + (err.code || '请检查权限'));
    }};
    roots.set(key, root);
    checkpoints.set(key, since);
    save();
    fs.promises.stat(dir).then(stat => {
      if (closed) return;
      if (!stat.isDirectory() || ignored(dir, stat, extensions)) return root.error({code:'请选择有效的文件目录'});
      const watcher = root.watcher = chokidar.watch(dir, {
        disableGlobbing: true, followSymlinks: false, alwaysStat: true,
        ignored: (file, stats) => ignored(file, stats, extensions),
      });
      // 首次选择只建立基线。重启时补收上次退出后的文件，包括保留旧修改日期的复制件。
      watcher.on('add', (file, st) => {
        if (st && (root.ready || Math.max(st.birthtimeMs, st.mtimeMs) >= since)) schedule(root, file, st);
      }).on('change', (file, st) => schedule(root, file, st))
        .on('error', root.error).on('ready', () => {
          root.ready = true;
          if (!closed && !root.failed) status(dir, '监听中');
        });
    }).catch(root.error);
  }
  return { close() {
    closed = true;
    for (const [key, root] of roots) {
      // 初始化中或有未完成任务时保留旧水位，下一次重扫由已收记录去重。
      if (root.ready && !root.failed && !root.timers.size && !queue.size)
        checkpoints.set(key, Math.max(checkpoints.get(key), Date.now() - 2000));
      for (const timer of root.timers.values()) clearTimeout(timer);
      root.watcher?.close().catch(() => {});
    }
    save();
  }};
}
module.exports = { watchFolders };
