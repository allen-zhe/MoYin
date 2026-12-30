'use strict';

const {
  app, BrowserWindow, ipcMain, dialog, shell, protocol, net, screen, globalShortcut, Tray, Menu, nativeImage,
} = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { read: readState, save: saveState, flush: flushStore, dataDir } = require('./store');
const { printHtml, printImages, imagesToHtml, listPrinters, listStatus } = require('./printer');
const { ReceiveServer } = require('./receiver');
const { loadTls } = require('./receiveTls');
const { cleanupReceived } = require('./receiveCleanup');
const { quoteCart, createOrder } = require('./mobileOrder');
const { enqueue, pendingOrders } = require('./inbox');
const { exportImagesPdf } = require('./pdfExport');
const { OFFICE_EXT, isOfficePath, convertOffice, prepareOfficeFile } = require('./office');
const { PDFDocument } = require('pdf-lib');
const chokidar = require('chokidar');
const { checkLatest } = require('./update');

const isDev = !!process.env.VITE_DEV_SERVER_URL;
const ROOT = path.join(__dirname, '..');
let mainWindow = null;
let quickWindow = null;
let tray = null;
let watcher = null;
let receiveServer = null;
let mobileAccess;
function getMobileAccess() {
  const { MobileAccess } = require('./mobileAccess');
  return mobileAccess ||= new MobileAccess(path.join(dataDir(),'mobile-access.json'),()=>readState().settings.mobileMacBlock===true);
}
let lastWatcherFiles = [];
let quitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'appfile',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
  },
]);

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.pdf': 'application/pdf', '.svg': 'image/svg+xml',
};

const SUPPORTED_EXT = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.txt', ...OFFICE_EXT]);

function makeId(prefix = '') {
  return `${prefix}${crypto.randomUUID()}`;
}

function iconPath() {
  const png = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(ROOT, 'build', 'icon.png');
  return fs.existsSync(png) ? png : undefined;
}

function prefsHelperPath() {
  const file = app.isPackaged
    ? path.join(process.resourcesPath, 'print-prefs.exe')
    : path.join(ROOT, 'build', 'MoPrint.PrintPrefs.exe');
  return fs.existsSync(file) ? file : null;
}

function launchPath() {
  // Portable builds run from a temporary extraction directory; register the
  // outer portable exe so autostart still works after a reboot.
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (tray) return;
  const icon = iconPath();
  if (!icon) return;
  const image = nativeImage.createFromPath(icon).resize({ width: 20, height: 20 });
  tray = new Tray(image);
  tray.setToolTip('墨印');
  const rebuild = () => {
    const menu = Menu.buildFromTemplate([
      { label: '打开墨印', click: showMainWindow },
      { label: '快捷打印窗口', click: () => createQuickWindow() },
      { type: 'separator' },
      { label: '手机传输二维码', click: () => { showMainWindow(); mainWindow?.webContents.send('open:receive'); } },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
  };
  rebuild();
  tray.on('double-click', showMainWindow);
  tray.on('click', showMainWindow);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 900,
    minWidth: 1120,
    minHeight: 700,
    frame: false,
    show: false,
    backgroundColor: '#f7f3ee',
    title: '墨印',
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      devTools: isDev || process.env.CLOUD_PRINT_DEVTOOLS === '1',
    },
  });

  const url = isDev
    ? `${process.env.VITE_DEV_SERVER_URL}`
    : pathToFileURL(path.join(ROOT, 'dist', 'index.html')).toString();
  mainWindow.loadURL(url);
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    const state = readState();
    if (state.settings.alwaysOnTop) mainWindow.setAlwaysOnTop(true);
    if (state.settings.watchDir) startWatcher(state.settings.watchDir);
    if (state.settings.receiveEnabled) startReceive(state.settings.receivePort).catch((err) => console.error('[receive]', err));
    if (state.settings.autoStart) app.setLoginItemSettings({ openAtLogin: true, path: launchPath() });
    createTray();
  });
  mainWindow.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.on('maximize', () => mainWindow.webContents.send('window:state', { maximized: true }));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:state', { maximized: false }));
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' && (isDev || process.env.CLOUD_PRINT_DEVTOOLS === '1')) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

function createQuickWindow() {
  if (quickWindow && !quickWindow.isDestroyed()) {
    quickWindow.show();
    quickWindow.focus();
    return { created: false };
  }
  quickWindow = new BrowserWindow({
    width: 520,
    height: 860,
    minWidth: 420,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#f7f3ee',
    title: '快捷打印',
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  const base = isDev
    ? process.env.VITE_DEV_SERVER_URL
    : pathToFileURL(path.join(ROOT, 'dist', 'index.html')).toString();
  quickWindow.loadURL(`${base}${base.includes('#') ? '' : '#quick'}`);
  quickWindow.once('ready-to-show', () => {
    try { quickWindow.setAlwaysOnTop(!!readState().settings.quickAlwaysOnTop); } catch { /* ignore */ }
    quickWindow.show();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('quick:window', { open: true });
  });
  quickWindow.on('closed', () => {
    quickWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('quick:window', { open: false });
  });
  return { created: true };
}

async function startReceive(port, tlsConfig = readState().settings.receiveTls) {

  if (!receiveServer) {
    receiveServer = new ReceiveServer({
      access:getMobileAccess(),
      resolveDir: () => {
        try { return readState().settings.receiveDir || ''; } catch { return ''; }
      },
      quote: (files, contact) => quoteReceiveOrder(files, contact),
      getBindings: () => bindingsForMobile(),
      getPricing: readState,
      getAreas: () => readState().settings.deliveryAreas,
      quoteCart: (payload) => quoteCart(readState(), payload),
      onFiles: async (files, contact, order) => {
        const payload = { files, contact, order };
        enqueue(dataDir(), payload);
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (!mainWindow.isVisible()) mainWindow.show();
            mainWindow.webContents.send('receive:files', payload);
          }
        } catch (err) { console.error('[receive] queued for recovery', err); }
      },
      onLog: (msg) => console.log('[receive]', msg),
    });
  }
  try {
    return await receiveServer.start(port || 18666, tlsConfig);
  } finally {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('receive:info', receiveServer.info());
  }
}

async function stopReceive() {
  if (!receiveServer) return { running: false };
  const info = await receiveServer.stop();
  if (mainWindow) mainWindow.webContents.send('receive:info', info);
  return info;
}

function startWatcher(dir) {
  stopWatcher();
  if (!dir) return;
  try {
    watcher = chokidar.watch(dir, {
      ignoreInitial: true,
      depth: 2,
      awaitWriteFinish: { stabilityThreshold: 1200, pollInterval: 250 },
      ignored: (p) => /(^|[\/\\])(\.|~\$|Thumbs\.db)/.test(p),
    });
    const onFile = async (filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      if (!SUPPORTED_EXT.has(ext)) return;
      try {
        const stat = await fs.promises.stat(filePath);
        if (!isNewWatchFile(filePath, stat.mtimeMs)) return;
        const info = await statFile(filePath);
        markWatchFile(filePath, stat.mtimeMs);
        lastWatcherFiles.push(info);
        if (lastWatcherFiles.length > 80) lastWatcherFiles = lastWatcherFiles.slice(-80);
        if (mainWindow) mainWindow.webContents.send('watcher:files', [info]);
      } catch (err) { console.error('[watch]', err); }
    };
    watcher.on('add', onFile);
    watcher.on('error', (err) => console.error('[watch]', err));
    console.log('[watch] watching', dir);
  } catch (err) {
    console.error('[watch] start failed', err);
  }
}

function stopWatcher() {
  if (watcher) {
    watcher.close().catch(() => {});
    watcher = null;
  }
}

function officeEngineSetting() {
  try { return readState().settings.officeEngine || 'auto'; } catch { return 'auto'; }
}

// 目录监听去重：记录已经导入过的文件（路径 + 修改时间），
// 这样删掉堆叠后重启不会把旧文件重新导入，也不会重复转换 Office 文档。
const WATCH_SEEN_MAX = 3000;
let watchSeen = null;
let watchSeenTimer = null;

function watchSeenPath() {
  return path.join(dataDir(), 'watch-seen.json');
}

function loadWatchSeen() {
  if (watchSeen) return watchSeen;
  watchSeen = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(watchSeenPath(), 'utf8'));
    for (const item of raw.entries || []) {
      if (item && item.path && Number.isFinite(item.mtime)) watchSeen.set(String(item.path).toLowerCase(), item.mtime);
    }
  } catch { /* 首次运行没有记录 */ }
  return watchSeen;
}

function saveWatchSeen() {
  if (!watchSeen) return;
  const entries = [];
  for (const [filePath, mtime] of watchSeen) entries.push({ path: filePath, mtime });
  const file = watchSeenPath();
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, entries }), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error('[watch] save seen failed', err.message);
  }
}

function saveWatchSeenSoon() {
  if (watchSeenTimer) return;
  watchSeenTimer = setTimeout(() => {
    watchSeenTimer = null;
    saveWatchSeen();
  }, 1200);
}

function isNewWatchFile(filePath, mtime) {
  const seen = loadWatchSeen();
  const key = String(filePath).toLowerCase();
  const prev = seen.get(key);
  if (prev === undefined) return true;
  // 同名文件被替换（大小/时间变化）时当作新文件
  return Math.abs(Number(prev) - Number(mtime)) > 1500;
}

function markWatchFile(filePath, mtime) {
  const seen = loadWatchSeen();
  const key = String(filePath).toLowerCase();
  seen.delete(key);
  seen.set(key, Number(mtime));
  while (seen.size > WATCH_SEEN_MAX) seen.delete(seen.keys().next().value);
  saveWatchSeenSoon();
}

async function statFile(filePath) {
  const stat = await fs.promises.stat(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const info = {
    id: makeId('f_'),
    name: path.basename(filePath),
    path: filePath,
    ext: ext.replace('.', ''),
    size: stat.size,
    mtime: stat.mtimeMs,
    exists: true,
    pages: ext === '.pdf' ? null : 1,
    addedAt: Date.now(),
  };
  if (isOfficePath(filePath)) {
    try {
      const converted = await prepareOfficeFile(filePath, officeEngineSetting());
      info.convertedPdf = converted.pdfPath;
      info.pages = converted.pages || null;
      info.officeEngine = officeEngineSetting();
    } catch (err) {
      info.convertError = normalizeError(err);
      info.pages = null;
    }
  }
  return info;
}

function normalizeError(err) {
  return err && err.message ? err.message : String(err);
}

// 提交和试算共用同一套价格规则，提交时重新读取实际页数。
async function quoteReceiveOrder(files, contact) {
  for (const file of files) {
    if (file.role === 'cover') continue;
    file.pages = 1;
    try {
      if (file.ext === 'pdf') {
        const doc = await PDFDocument.load(await fs.promises.readFile(file.path), { ignoreEncryption: true, updateMetadata: false });
        file.pages = doc.getPageCount();
      } else if (isOfficePath(file.path)) {
        const converted = await prepareOfficeFile(file.path, officeEngineSetting());
        file.convertedPdf = converted.pdfPath;
        file.pages = converted.pages || 1;
      } else if (file.ext === 'txt') {
        file.estimated = true;
      }
    } catch {
      file.estimated = true;
    }
  }
  return createOrder(readState(), files, contact);
}

function bindingsForMobile() {
  try {
    const state = readState();
    return (state.settings.bindings || []).map((b) => ({
      id: b.id,
      name: b.name,
      price: Number(b.price) || 0,
      randomOption: !!b.randomOption,
      cover: !!b.cover,
      options: (b.options || []).map((o) => ({ id: o.id, name: o.name, price: Number(o.price) || 0 })),
    }));
  } catch { return []; }
}

function registerIpc() {
  ipcMain.handle('app:init', () => {
    const state = readState();
    let pendingReceived = [];
    try { pendingReceived = pendingOrders(dataDir()); }
    catch (err) { console.error('[receive] inbox read failed', err); }
    return {
      state,
      version: app.getVersion(),
      platform: process.platform,
      paths: { userData: app.getPath('userData'), documents: app.getPath('documents'), downloads: app.getPath('downloads') },
      printers: [],
      receive: receiveServer ? receiveServer.info() : { running: false, port: 0, url: '' },
      pendingReceived,
      simulate: process.env.CLOUD_PRINT_SIMULATE === '1',
    };
  });

  ipcMain.handle('state:save', async (_e, state, cleanupJobId, immediate=false) => {
    const saved = saveState(state);
    if(immediate)flushStore({strict:true});
    if (cleanupJobId) {
      // 先落盘再移动原件，写入失败必须中止清理，不能依赖两端的防抖时间差。
      flushStore({ strict: true });
      const cleanup = await cleanupReceived(saved, cleanupJobId, (file) => shell.trashItem(file));
      return { ok: true, updatedAt: saved.updatedAt, cleanup };
    }
    return { ok: true, updatedAt: saved.updatedAt };
  });

  // 成品由主进程分配独立路径，不接收渲染进程提供的写入路径。
  ipcMain.handle('pdf:layout',async (_e,job)=>{
    const label=String(job.label||'拼版').replace(/[^A-Za-z0-9一-龥]/g,'').slice(0,32)||'拼版';
    const filename=label+'-'+Date.now()+'-'+require('crypto').randomBytes(3).toString('hex')+'.pdf';
    const destination=path.join(dataDir('拼版成品'),filename);
    if(job.bytes){
      const bytes=Buffer.from(job.bytes);
      if(bytes.toString('ascii',0,5)!=='%PDF-')throw new Error('无效的 PDF 成品');
      await fs.promises.writeFile(destination,bytes,{flag:'wx'});
    }else await exportImagesPdf(job,destination);
    return {...await statFile(destination),pages:job.pages};
  });

  ipcMain.handle('pdf:export', async (_e, job) => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const label = job?.label ? String(job.label).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) : '';
    const name = label ? `${label}-检查-${stamp}.pdf` : `墨印-检查-${stamp}.pdf`;
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '保存检查 PDF',
      defaultPath: path.join(app.getPath('downloads'), name),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      return await exportImagesPdf(job, result.filePath);
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('printers:list', () => listStatus(mainWindow));

  ipcMain.handle('printer:preferences', async (_e, printerName, context = {}) => {
    try {
      const printers = await listPrinters(mainWindow);
      const target = printerName
        ? printers.find((p) => p.name === printerName || p.displayName === printerName)
        : printers.find((p) => p.isDefault) || printers[0];
      if (!target) return { ok: false, error: '没有找到可用的打印机。' };
      const helper = prefsHelperPath();
      if (!helper) {
        const child = spawn('rundll32.exe', ['printui.dll,PrintUIEntry', '/e', '/n', target.name], {
          detached: true, stdio: 'ignore', windowsHide: false,
        });
        child.unref();
        return { ok: true, printer: target.name };
      }

      const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'moprint-prefs-'));
      try {
        const outFile = path.join(dir, 'out.bin');
        let inFile = '';
        if (context?.devmode) {
          inFile = path.join(dir, 'in.bin');
          fs.writeFileSync(inFile, Buffer.from(String(context.devmode), 'base64'));
        }
        const args = [
          target.name,
          outFile,
          context.paper || 'A4',
          context.duplex || 'simplex',
          context.color || 'color',
          context.landscape ? 'landscape' : 'portrait',
        ];
        if (inFile) args.push(inFile);

        const run = await new Promise((resolve) => {
          execFile(helper, args, { windowsHide: false, timeout: 600000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
            resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
          });
        });

        const line = run.stdout.trim().split(/\r?\n/).filter(Boolean).pop() || '';
        if (line) {
          try {
            const parsed = JSON.parse(line);
            return { ...parsed, printer: target.name };
          } catch { /* fall through */ }
        }
        if (run.err) return { ok: false, error: (run.stderr || run.err.message || '无法打开打印机首选项').trim() };
        return { ok: true, printer: target.name };
      } finally {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('dialog:folder', async (_e, opts = {}) => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: opts.title || '选择文件夹',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: opts.defaultPath || undefined,
    });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('dialog:files', async (_e, opts = {}) => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: opts.title || '选择要打印的文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '可打印文件', extensions: ['pdf', 'doc', 'docx', 'rtf', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'txt'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    return r.canceled ? [] : r.filePaths;
  });

  ipcMain.handle('files:stat', async (_e, paths) => {
    const out = [];
    for (const p of Array.isArray(paths) ? paths : []) {
      try {
        const stat = await fs.promises.stat(p);
        if (stat.isDirectory()) {
          const entries = await fs.promises.readdir(p, { withFileTypes: true });
          for (const ent of entries) {
            if (!ent.isFile()) continue;
            const ext = path.extname(ent.name).toLowerCase();
            if (!SUPPORTED_EXT.has(ext)) continue;
            out.push(await statFile(path.join(p, ent.name)));
            if (out.length >= 300) break;
          }
        } else if (stat.isFile()) {
          const ext = path.extname(p).toLowerCase();
          if (SUPPORTED_EXT.has(ext)) out.push(await statFile(p));
        }
      } catch (err) {
        console.error('[files:stat]', p, err.message);
      }
    }
    return out;
  });

  ipcMain.handle('files:read', async (_e, filePath) => {
    try {
      const data = await fs.promises.readFile(filePath);
      return { ok: true, data, size: data.length };
    } catch (err) {
      return { ok: false, error: normalizeError(err) };
    }
  });

  ipcMain.handle('files:exists', async (_e, filePath) => {
    try { return (await fs.promises.stat(filePath)).isFile(); } catch { return false; }
  });

  ipcMain.handle('office:check', () => require('./office').checkOffice());
  ipcMain.handle('office:convert', async (_e, filePath) => {
    try {
      const pdfPath = await convertOffice(filePath, officeEngineSetting());
      const stat = await fs.promises.stat(pdfPath);
      return { ok: true, pdfPath, size: stat.size, mtime: stat.mtimeMs };
    } catch (err) {
      return { ok: false, error: normalizeError(err) };
    }
  });

  ipcMain.handle('files:create-stack-folder', async (_e, { parent, name }) => {
    const base = parent || path.join(app.getPath('documents'), '墨印堆叠');
    return require('./stackFolder').createStackFolder(base, name);
  });

  ipcMain.handle('files:reveal', async (_e, p) => {
    if (!p) return false;
    shell.showItemInFolder(p);
    return true;
  });

  ipcMain.handle('files:open', async (_e, p) => {
    if (!p) return false;
    const err = await shell.openPath(p);
    return !err;
  });

  ipcMain.handle('erp:request', async (_e, payload = {}) => {
    try {
      const target = String(payload.url || '');
      if (!/^https?:\/\//i.test(target)) return { ok: false, error: 'ERP 接口地址必须是 http(s)。' };
      const res = await net.fetch(target, {
        method: payload.method || 'POST',
        headers: {
          'content-type': 'application/json',
          ...(payload.token ? { authorization: `Bearer ${payload.token}` } : {}),
        },
        body: payload.body === undefined ? undefined : JSON.stringify(payload.body),
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('shell:open-external', async (_e, url) => {
    if (!/^https?:\/\//i.test(String(url))) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('print:html', async (e, job) => {
    const result = await printHtml(job, {
      window: mainWindow,
      onProgress: (p) => {
        if (!e.sender.isDestroyed()) e.sender.send('print:progress', { jobId: job.jobId, ...p });
      },
    });
    return result;
  });

  ipcMain.handle('print:images', async (e, job) => {
    const context = {
      window: mainWindow,
      onProgress: (p) => { if (!e.sender.isDestroyed()) e.sender.send('print:progress', { jobId: job.jobId, ...p }); },
    };
    const result = await printImages(job, context);
    if (job.manualSide && result.fallback) return {ok:false,error:'手动双面无法使用备用打印组件'};
    if (result.fallback) {
      return printHtml({ ...job, html: imagesToHtml(job), pageSize: job.pageSize || 'A4' }, context);
    }
    return result;
  });

  ipcMain.handle('receive:access', (_e,id,block) => getMobileAccess().view(id,block));
  ipcMain.handle('receive:info', () => (receiveServer ? receiveServer.info() : { running: false, port: 0, url: '' }));
  ipcMain.handle('receive:diagnose', (_e, address) => receiveServer
    ? receiveServer.diagnose(address)
    : { running: false, url: '', interfaces: [] });
  ipcMain.handle('receive:pickPem', async (_e, kind) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: kind === 'key' ? '选择未加口令的 PEM 私钥' : '选择完整证书链',
      properties: ['openFile'], filters: [
        { name: 'PEM', extensions: kind === 'key' ? ['pem', 'key'] : ['pem', 'crt', 'cer'] },
      ],
    });
    return result.filePaths[0] || '';
  });
  ipcMain.handle('receive:validateTls', (_e, config) => {
    try { return { expires: loadTls(config)?.expires }; }
    catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('receive:start', async (_e, port, config) => startReceive(port, config));
  ipcMain.handle('receive:stop', () => stopReceive());

  ipcMain.handle('watch:start', (_e, dir) => { startWatcher(dir); return { ok: true, dir }; });
  ipcMain.handle('watch:stop', () => { stopWatcher(); return { ok: true }; });
  ipcMain.handle('watch:scan', async () => {
    const state = readState();
    if (!state.settings.watchDir) return [];
    try {
      const entries = await fs.promises.readdir(state.settings.watchDir, { withFileTypes: true });
      const out = [];
      for (const ent of entries) {
        if (!ent.isFile() || ent.name.startsWith('.')) continue;
        const ext = path.extname(ent.name).toLowerCase();
        if (!SUPPORTED_EXT.has(ext)) continue;
        const filePath = path.join(state.settings.watchDir, ent.name);
        let stat;
        try { stat = await fs.promises.stat(filePath); } catch { continue; }
        if (!isNewWatchFile(filePath, stat.mtimeMs)) continue;
        const info = await statFile(filePath);
        markWatchFile(filePath, stat.mtimeMs);
        out.push(info);
        if (out.length >= 200) break;
      }
      return out;
    } catch (err) { return []; }
  });

  // 主窗口是客户和累计金额的唯一持久化来源。独立窗口初始化时主动请求最新快照，
  // 避免读到防抖保存前的旧顾客或旧金额。
  ipcMain.on('quick:label', (event) => {
    if (event.sender !== quickWindow?.webContents) return;
    showMainWindow();
    mainWindow?.webContents.send('quick:label');
  });
  ipcMain.on('quick:sync', (event, snapshot) => {
    if (event.sender === mainWindow?.webContents && quickWindow && !quickWindow.isDestroyed()) {
      quickWindow.webContents.send('quick:snapshot', snapshot);
    }
  });
  for (const channel of ['quick:ready', 'quick:customer']) {
    ipcMain.on(channel, (event, change) => {
      if (event.sender === quickWindow?.webContents && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, change);
      }
    });
  }
  ipcMain.handle('quick:open', () => createQuickWindow());

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:hide', () => mainWindow?.hide());
  ipcMain.handle('window:set-always-on-top', (_e, value) => {
    mainWindow?.setAlwaysOnTop(!!value);
    return !!value;
  });
  ipcMain.handle('window:is-maximized', () => !!mainWindow?.isMaximized());
  ipcMain.handle('quick:window-close', () => quickWindow?.close());
  ipcMain.handle('quick:window-minimize', () => quickWindow?.minimize());
  ipcMain.handle('quick:set-always-on-top', (_e, value) => {
    const pinned = !!value;
    try { if (quickWindow && !quickWindow.isDestroyed()) quickWindow.setAlwaysOnTop(pinned); } catch { /* ignore */ }
    try {
      const st = readState();
      saveState({ ...st, settings: { ...st.settings, quickAlwaysOnTop: pinned } });
    } catch { /* ignore */ }
    return { ok: true, value: pinned };
  });

  ipcMain.handle('app:set-auto-start', (_e, enabled) => {
    app.setLoginItemSettings({ openAtLogin: !!enabled, path: launchPath() });
    return !!enabled;
  });

  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('update:check', async () => {
    try {
      return await checkLatest(app.getVersion());
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });
  ipcMain.handle('app:notify-quick', (_e, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('quick:printed', payload);
  });
  ipcMain.handle('app:notify-quick-cleared', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('quick:cleared');
  });
}

app.whenReady().then(async () => {
  protocol.handle('appfile', async (request) => {
    try {
      const u = new URL(request.url);
      let p = decodeURIComponent(u.pathname);
      if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
      const stat = await fs.promises.stat(p);
      if (!stat.isFile()) return new Response('Not found', { status: 404 });
      const data = await fs.promises.readFile(p);
      const ext = path.extname(p).toLowerCase();
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'content-type': MIME[ext] || 'application/octet-stream',
          'content-length': String(data.length),
          'cache-control': 'no-cache',
          'access-control-allow-origin': '*',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  registerIpc();
  createWindow();

  try {
    globalShortcut.register('CommandOrControl+Q', () => showMainWindow());
  } catch { /* ignore */ }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showMainWindow();
  });
});

app.on('window-all-closed', () => {
  stopWatcher();
  if (receiveServer) receiveServer.stop().catch(() => {});
  if (process.platform !== 'darwin' && quitting) app.quit();
});

app.on('before-quit', () => {
  quitting = true;
  flushStore();
  stopWatcher();
  if (watchSeenTimer) { clearTimeout(watchSeenTimer); watchSeenTimer = null; }
  saveWatchSeen();
  if (receiveServer) receiveServer.stop().catch(() => {});
  globalShortcut.unregisterAll();
});

app.on('will-quit', () => globalShortcut.unregisterAll());

process.on('uncaughtException', (err) => console.error('[main] uncaught', err));
process.on('unhandledRejection', (err) => console.error('[main] rejection', err));
