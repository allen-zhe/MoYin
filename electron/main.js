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
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.tif', '.tiff']);

function isImageFileExt(ext) {
  const value = String(ext || '').toLowerCase();
  return IMAGE_EXT.has(value) || IMAGE_EXT.has(`.${value}`);
}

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

async function startReceive(port) {
  if (receiveServer && receiveServer.info().running) {
    const current = receiveServer.info();
    if (!port || Number(port) === current.port) return current;
    await receiveServer.stop();
  }
  if (!receiveServer) {
    receiveServer = new ReceiveServer({
      resolveDir: () => {
        try { return readState().settings.receiveDir || ''; } catch { return ''; }
      },
      quote: (files, contact) => quoteReceiveOrder(files, contact),
      getBindings: () => bindingsForMobile(),
      quoteCart: (payload) => quoteCart(payload),
      onFiles: async (files, contact, order) => {
        const payload = { files, contact, order };
        try {
          const pendingPath = path.join(dataDir(), 'received-files.json');
          fs.writeFileSync(pendingPath, JSON.stringify(payload, null, 2), 'utf8');
        } catch (err) { console.error('[receive] pending write', err); }
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (!mainWindow.isVisible()) mainWindow.show();
          mainWindow.webContents.send('receive:files', payload);
        }
      },
      onLog: (msg) => console.log('[receive]', msg),
    });
  }
  const info = await receiveServer.start(port || 18666);
  if (mainWindow) mainWindow.webContents.send('receive:info', info);
  return info;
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
      info.officeEngine = 'auto';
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

// 与渲染进程 src/lib/pricing.js 保持一致的计价逻辑（主进程用于手机报价）
function calcItemAmount(count, item) {
  const n = Math.max(0, Number(count) || 0);
  const base = Math.max(0, Number(item?.price) || 0);
  const mode = item?.priceMode === 'volume' || item?.priceMode === 'progressive' ? item.priceMode : 'flat';
  const tiers = (Array.isArray(item?.tiers) ? item.tiers : [])
    .map((t) => ({ qty: Math.max(0, Math.floor(Number(t?.qty) || 0)), price: Math.max(0, Number(t?.price) || 0) }))
    .filter((t) => t.qty > 0)
    .sort((a, b) => a.qty - b.qty);

  let amount = n * base;
  if (tiers.length && mode === 'volume') {
    let unit = base;
    for (const t of tiers) if (n >= t.qty) unit = t.price;
    amount = n * unit;
  } else if (tiers.length && mode === 'progressive') {
    let prev = 0;
    let unit = base;
    amount = 0;
    for (const t of tiers) {
      if (n <= prev) break;
      const upto = Math.min(n, t.qty);
      amount += (upto - prev) * unit;
      prev = upto;
      unit = t.price;
    }
    if (n > prev) amount += (n - prev) * unit;
  }

  const discount = item?.amountDiscount;
  if (discount?.enabled) {
    const threshold = Math.max(0, Number(discount.threshold) || 0);
    const rate = Number(discount.rate);
    if (rate > 0 && rate <= 1 && amount >= threshold && amount > 0) amount *= rate;
  }
  return Math.round(amount * 100) / 100;
}

// 按「纸张 + 颜色 + 双面」找到价格方案里的项目（找不到时逐级放宽）
function schemeItemFor(list, paper, color, duplex) {
  const items = list || [];
  return items.find((i) => i.paper === paper && i.color === color && (i.duplex || 'simplex') === (duplex || 'simplex'))
    || items.find((i) => i.paper === paper && i.color === color)
    || items.find((i) => i.paper === paper && (i.duplex || 'simplex') === (duplex || 'simplex'))
    || items.find((i) => i.paper === paper)
    || items[0];
}

// 单一文件报价：页数 + 规格 → 金额（含阶梯价与满额折扣）
function quoteOneFile(pages, spec) {
  const state = readState();
  const scheme = (state.schemes || []).find((s) => s.id === state.activeSchemeId) || (state.schemes || [])[0];
  const item = schemeItemFor(scheme?.items, spec.paper, spec.color, spec.duplex);
  const unit = item?.unit || '面';
  const count = unit === '张' ? Math.ceil(Math.max(0, pages) / (spec.duplex && spec.duplex !== 'simplex' ? 2 : 1)) : Math.max(0, pages);
  return { item, unit, count, amount: calcItemAmount(count, item) };
}

// 手机端上传单个文件后的报价（规格来自该文件自己的选择）
async function quoteReceiveOrder(files, contact) {
  const items = [];
  let pages = 0;
  let printedPages = 0;
  let amount = 0;
  for (const file of files) {
    let filePages = 1;
    if (file.ext === 'pdf') {
      try {
        const doc = await PDFDocument.load(await fs.promises.readFile(file.path), { ignoreEncryption: true, updateMetadata: false });
        filePages = doc.getPageCount();
      } catch { filePages = 1; }
    } else if (isOfficePath(file.path)) {
      try {
        const converted = await prepareOfficeFile(file.path, officeEngineSetting());
        file.convertedPdf = converted.pdfPath;
        filePages = converted.pages || 1;
      } catch { filePages = 1; }
    }
    file.pages = filePages;
    if (file.role === 'cover') continue;
    const duplex = isImageFileExt(file.ext) ? 'simplex' : (file.requestedDuplex || contact.duplex || 'longEdge');
    const copies = Math.max(1, Math.min(99, Math.floor(Number(file.requestedCopies ?? contact.copies)) || 1));
    const collate = copies < 2 ? true : (file.requestedCollate ?? contact.collate) !== false;
    const spec = {
      paper: file.requestedPaper || contact.paper || 'A4',
      color: file.requestedColor || contact.color || 'mono',
      duplex,
    };
    const priced = quoteOneFile(filePages, spec);
    const baseAmount = Math.round(priced.amount * 100) / 100;
    const lineAmount = Math.round(baseAmount * copies * 100) / 100;
    file.pricedAmount = lineAmount;
    file.requestedCopies = copies;
    file.requestedCollate = collate;
    pages += filePages;
    printedPages += filePages * copies;
    amount += lineAmount;
    items.push({
      fileId: file.id, name: file.name, pages: filePages, paper: spec.paper, color: spec.color, duplex: spec.duplex,
      copies, collate, baseAmount, amount: lineAmount,
      itemId: priced.item?.id || '', itemName: priced.item?.name || '', unit: priced.unit, billable: priced.count,
    });
  }
  const orderItemId = items.find((item) => item.itemId)?.itemId || '';
  return {
    no: `M${Date.now().toString(36).toUpperCase().slice(-6)}`,
    pages,
    printedPages,
    amount: Math.round(amount * 100) / 100,
    items,
    copies: items.length && items.every((item) => item.copies === items[0].copies) ? items[0].copies : null,
    collate: items.length && items.every((item) => item.collate === items[0].collate) ? items[0].collate : null,
    itemId: orderItemId,
    paper: contact.paper,
    color: contact.color,
    duplex: contact.duplex,
    createdAt: Date.now(),
  };
}

// 手机端「查看价格」：按每个文件的规格 + 装订，统一算总额
function quoteCart(payload) {
  const state = readState();
  const bindings = state.settings.bindings || [];
  const items = (payload?.items || []).map((it) => {
    const spec = {
      paper: ['A4', 'A3'].includes(it.paper) ? it.paper : 'A4',
      color: it.color === 'color' ? 'color' : 'mono',
      duplex: it.image ? 'simplex' : (['simplex', 'longEdge', 'shortEdge'].includes(it.duplex) ? it.duplex : 'longEdge'),
    };
    const pages = Math.max(1, Math.floor(Number(it.pages) || 1));
    const copies = Math.max(1, Math.min(99, Math.floor(Number(it.copies)) || 1));
    const collate = copies < 2 ? true : it.collate !== false;
    const priced = quoteOneFile(pages, spec);
    const baseAmount = Math.round(priced.amount * 100) / 100;
    return {
      pages, ...spec, copies, collate, baseAmount,
      amount: Math.round(baseAmount * copies * 100) / 100,
      itemName: priced.item?.name || '', billable: priced.count, unit: priced.unit,
    };
  });
  const totalPages = items.reduce((s, it) => s + it.pages, 0);
  const printedPages = items.reduce((s, it) => s + it.pages * it.copies, 0);
  const printAmount = items.reduce((s, it) => s + it.amount, 0);

  let bindingInfo = null;
  const wanted = payload?.binding;
  if (wanted && wanted.id && wanted.id !== 'none') {
    const b = bindings.find((x) => x.id === wanted.id);
    if (b) {
      const opt = (b.options || []).find((o) => o.id === wanted.optionId);
      const extra = Number(opt?.price) || 0;
      const basePrice = Math.round(((Number(b.price) || 0) + extra) * 100) / 100;
      const bindingCopies = items.length ? Math.max(...items.map((item) => item.copies)) : 1;
      bindingInfo = {
        id: b.id, name: b.name, optionName: opt?.name || (wanted.random ? '随机颜色' : ''),
        basePrice, copies: bindingCopies, price: Math.round(basePrice * bindingCopies * 100) / 100,
      };
    }
  }
  const total = Math.round((printAmount + (bindingInfo?.price || 0)) * 100) / 100;
  return { items, pages: totalPages, printedPages, printAmount: Math.round(printAmount * 100) / 100, binding: bindingInfo, total };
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
    try {
      const p = path.join(dataDir(), 'received-files.json');
      if (fs.existsSync(p)) {
        pendingReceived = JSON.parse(fs.readFileSync(p, 'utf8'));
        fs.unlinkSync(p);
      }
    } catch { /* ignore */ }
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

  ipcMain.handle('state:save', (_e, state) => {
    const saved = saveState(state);
    return { ok: true, updatedAt: saved.updatedAt };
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

  ipcMain.handle('office:convert', async (_e, filePath) => {
    try {
      const pdfPath = await convertOffice(filePath, officeEngineSetting());
      return { ok: true, pdfPath };
    } catch (err) {
      return { ok: false, error: normalizeError(err) };
    }
  });

  ipcMain.handle('files:create-stack-folder', async (_e, { parent, name }) => {
    const safe = String(name || '堆叠').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || '堆叠';
    const base = parent || path.join(app.getPath('documents'), '墨印堆叠');
    const target = path.join(base, safe);
    await fs.promises.mkdir(target, { recursive: true });
    return { path: target, name: safe };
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

  ipcMain.handle('files:trash', async (_e, p) => {
    try {
      await shell.trashItem(p);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: normalizeError(err) };
    }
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
    if (result.fallback) {
      return printHtml({ ...job, html: imagesToHtml(job), pageSize: job.pageSize || 'A4' }, context);
    }
    return result;
  });

  ipcMain.handle('receive:info', () => (receiveServer ? receiveServer.info() : { running: false, port: 0, url: '' }));
  ipcMain.handle('receive:start', async (_e, port) => startReceive(port));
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
