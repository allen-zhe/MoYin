import { useFileHashes } from './lib/useFileHashes.js';
import {APP_VERSION} from './lib/constants.js';
import {stackScheme,schemeLocked,repriceStack} from './lib/stackScheme.js';
import { matchesDelivery } from './lib/delivery.js';
import { storePrinters, saveDevices, resolveDevices } from './lib/devices.js';
import { PrinterManager } from './components/PrinterManager.jsx';
import { flushSync } from 'react-dom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SearchX, Layers, ArrowUpFromLine, Archive, ListX, Undo2,
} from 'lucide-react';
import { activeAccent, themeStyle } from './lib/appearance.js';
import { addPhoneOrder } from './lib/receive.js';
import { TitleBar, Header, Toolbar, Sidebar } from './components/Chrome.jsx';
import { availableTitle, restoreOrder, planCloseAll, closeAll, undoCloseAll, freshWorkbenchFiles, sharedFileCount, duplicateIndex, watchTarget, changeCustomer, clearedQuick } from './lib/workbench.js';
import { CustomerDialog } from './components/CustomerDialog.jsx';
import { StackCard, StackContextMenu, OrderList } from './components/StackCard.jsx';
import { QuickPanel } from './components/QuickPanel.jsx';
import { StackDetail } from './components/StackDetail.jsx';
import { PrintSettings } from './components/PrintSettings.jsx';
import { LabelSettings } from './components/LabelSettings.jsx';
import { AppSettings } from './components/AppSettings.jsx';
import { UpdateDialog } from './components/UpdateDialog.jsx';
import { PasswordGate } from './components/PasswordGate.jsx';
import { AmountStats } from './components/AmountStats.jsx';
import { NewStackDialog } from './components/NewStackDialog.jsx';
import { ReceiveDialog } from './components/ReceiveDialog.jsx';
import { PrintQueue } from './components/PrintQueue.jsx';
import { PaymentDialog } from './components/PaymentDialog.jsx';
import { AboutDialog } from './components/AboutDialog.jsx';
import { ImpositionDialog } from './components/ImpositionDialog.jsx';
import { Modal, Button, ToastStack, EmptyState, Spinner, Toggle } from './components/ui.jsx';
import { Logo } from './components/Logo.jsx';
import {
  uid, money, stackPages, stackSize, stackPrintState, stackPayState,
  filePages, parsePageRange, matchesSearch, formatDate, formatBytes, playTone, stackAmount,
} from './lib/format.js';
import { preparePrint, executePrint, sheetsToHtml, shouldMergePrint } from './lib/print.js';
import { fileRevision, getPdfPageCount } from './lib/pdf.js';
import { printCost, runBatches } from './lib/printRun.js';
import { recordLabel, applyPayment, outstanding, recordPrint, recordStackJob } from './lib/printRecord.js';
import { planFiles, rowFor, sheetData, sheetHtml, labelTarget, sheetQuote } from './lib/orderSheet.js';
import { makeQr } from './lib/label.js';
import { createErpAdapter } from './lib/erp.js';
import { ManualTurn, sendManual } from './components/ManualTurn.jsx';
import { manualMode, outputPatch, validateItem, assignPrintersToItems, choosePrinter } from './lib/printerCaps.js';
import { VIRTUAL_PDF_NAME, withVirtualPrinter } from './lib/virtualPrinter.js';
import { GITHUB_ISSUES_URL } from './lib/constants.js';

const RANGE_MS = { '10m': 10 * 60 * 1000, '30m': 30 * 60 * 1000, '1h': 60 * 60 * 1000 };

function dirname(p) {
  return String(p || '').replace(/[\\/][^\\/]+$/, '') || '';
}

export function MainApp() {
  const [state, setState] = useState(null);
  const accent = activeAccent(state?.settings);
  const appearanceStyle = useMemo(() => themeStyle(accent), [accent]);
  const [boot, setBoot] = useState({ loading: true, error: '', version: '0.9.7', simulate: false });
  const [rawPrinters, setPrinters] = useState([]);
  const pendingDeviceSave=useRef(null);
  const listConfig=useMemo(()=>resolveDevices(rawPrinters,state),[rawPrinters,state?.settings.printerList,state?.schemes,state?.settings.labelPrinter]);
  const printers=useMemo(()=>storePrinters(rawPrinters,listConfig),[rawPrinters,listConfig]);
  const initialSetup=useRef(false);
  const printersRef=useRef(printers);
  printersRef.current=printers;
  const [receive, setReceive] = useState({ running: false, url: '', port: 18666, token: '' });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('time');
  const [deliveryFilter,setDeliveryFilter]=useState('');
  const [range, setRange] = useState('all');
  const [scope, setScope] = useState('active');
  const [quickOpen, setQuickOpen] = useState(true);
  const [quickDetached, setQuickDetached] = useState(false);
  const [selectedStackId, setSelectedStackId] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [labelBusy, setLabelBusy] = useState(false);
  const labelLock = useRef(false);
  const [dialog, setDialog] = useState(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [turnPaper,setTurnPaper]=useState(null);
  const [printing, setPrinting] = useState(null);
  const submitting = useRef(false);
  const cleanupJob = useRef(null);
  const [paymentInitial, setPaymentInitial] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [settingsAnchor, setSettingsAnchor] = useState(null);
  const [defaultLocation, setDefaultLocation] = useState('');
  const [customerPrompt, setCustomerPrompt] = useState(null);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [priceUnlocked, setPriceUnlocked] = useState(false);
  const [gate, setGate] = useState(null);
  const pendingActionRef = useRef(null);
  const [imposition, setImposition] = useState(null);

  const stateRef = useRef(null);
  const bootedRef = useRef(false);
  const historyRef = useRef({ undo: [], redo: [] });
  const pendingPages = useRef(new Set());
  const quickAutoHiddenRef = useRef(false);
  const [closedBatch, setClosedBatch] = useState(null);
  useEffect(() => {
    if (!closedBatch) return;
    const timer = setTimeout(() => setClosedBatch(null), 8000);
    return () => clearTimeout(timer);
  }, [closedBatch]);

  const toastTimers = useRef(new Map());

  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(()=>{
    if(customerPrompt?.stackId && !state?.stacks.some(s=>s.id===customerPrompt.stackId&&!s.archived)) setCustomerPrompt(null);
  },[customerPrompt,state?.stacks]);

  function applyCustomerChange(target, change) {
    setState((prev) => prev && changeCustomer(prev, target, change));
  }

  useEffect(() => {
    if (quickDetached && state) window.cloudPrint.syncQuick?.({ quick: state.quick, customers: state.customers, areas:state.settings.deliveryAreas, devices:printers, schemes:state.schemes, activeId:state.activeSchemeId, accent });
  }, [quickDetached, state?.quick, state?.customers, state?.settings.deliveryAreas, printers, state?.schemes,state?.activeSchemeId,accent]);

  const notify = useCallback((message, type = 'info') => {
    const id = uid('toast_');
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    const timer = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      toastTimers.current.delete(id);
    }, type === 'error' ? 12000 : 3200);
    toastTimers.current.set(id, timer);
  }, []);

  useEffect(() => () => {
    for (const t of toastTimers.current.values()) clearTimeout(t);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await window.cloudPrint.init();
        if (!alive) return;
        initialSetup.current=!data.state.settings.security?.onboardingDone && !data.state.settings.printerList;
        data.state.stacks=data.state.stacks.map(s=>s.schemeId?s:{...s,schemeId:stackScheme(data.state,s)?.id});
        setState(data.state);
        setBoot({ loading: false, error: '', version: data.version, simulate: !!data.simulate, paths: data.paths });
        setPrinters(withVirtualPrinter(data.printers || []));
        setReceive(data.receive || { running: false });
        bootedRef.current = true;
        const first = data.state.stacks?.find((s) => !s.archived) || data.state.stacks?.[0];
        if (first) setSelectedStackId(first.id);
        for (const payload of data.pendingReceived || []) {
          ingestExternal(payload.files, 'receive', payload.contact, payload.order);
        }
        loadPrinters();
        if (data.state.settings.updateCheck !== false) {
          setTimeout(async () => {
            try {
              const res = await window.cloudPrint.checkUpdate?.();
              if (!alive || !res?.ok || !res.newer) return;
              if (res.latest === data.state.settings.updateSkipVersion) return;
              setUpdateInfo(res);
            } catch { /* 网络不可用时静默 */ }
          }, 2500);
        }
      } catch (err) {
        if (alive) setBoot((b) => ({ ...b, loading: false, error: err.message || String(err) }));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadPrinters = useCallback(async () => {
    try {
      const list = await window.cloudPrint.listPrinters();
      setPrinters(withVirtualPrinter(Array.isArray(list) ? list : []));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (initialSetup.current || listConfig.inferred || !state || !printers.some((p) => !p.virtual)) return;
    if ((state.settings.printerAssignVersion || 0) >= 1) return;
    setState((prev) => {
      if (!prev || (prev.settings.printerAssignVersion || 0) >= 1) return prev;
      let changed = false;
      const schemes = prev.schemes.map((scheme) => {
        const result = assignPrintersToItems(scheme.items, printers);
        if (result.changed) changed = true;
        return { ...scheme, items: result.items };
      });
      return {
        ...prev,
        schemes,
        settings: { ...prev.settings, printerAssignVersion: 1 },
      };
    });
  }, [state?.settings.printerAssignVersion, printers]);

  // 1.1.3 曾把驱动不回报 DM_COLOR 的黑白打印机误判成彩色并写回打印项，
  // 导致「黑白项目 + 黑白打印机」被校验拦下。这里按打印机真实能力纠正一次。
  useEffect(() => {
    if (!state) return;
    if (initialSetup.current || listConfig.inferred || (state.settings.colorFixVersion || 0) >= 1) return;
    // 等真实打印机能力就绪，避免只看到虚拟打印机就把版本标记掉。
    if (!printers.some((p) => !p.virtual && p.capabilities)) return;

    const fixes = [];
    let unresolved = 0;
    for (const scheme of state.schemes || []) {
      for (const item of scheme.items || []) {
        if (item.color !== 'color') continue;
        const printer = item.printer
          ? printers.find((p) => p.name === item.printer || p.displayName === item.printer)
          : null;
        const caps = printer?.capabilities;
        if (!caps) { unresolved += 1; continue; }
        if (!caps.supportsColor) fixes.push(item.id);
      }
    }
    if (unresolved) return;

    setState((prev) => {
      if (!prev || (prev.settings.colorFixVersion || 0) >= 1) return prev;
      const idSet = new Set(fixes);
      const schemes = prev.schemes.map((scheme) => ({
        ...scheme,
        items: (scheme.items || []).map((item) => (idSet.has(item.id) ? { ...item, color: 'mono' } : item)),
      }));
      return { ...prev, schemes, settings: { ...prev.settings, colorFixVersion: 1 } };
    });
  }, [state, printers]);

  useEffect(() => {
    if (!state) return undefined;
    const id = setInterval(loadPrinters, 45000);
    return () => clearInterval(id);
  }, [!!state, loadPrinters]);

  useEffect(() => {
    if (!state || !bootedRef.current) return undefined;
    // 清理请求只存在内存中，重启或恢复历史记录不会重新执行。提交回执进入
    // 当前快照后立即写入，普通界面修改仍然合并保存。
    // 门店清单必须等主进程写盘确认。跳过两层防抖，避免保存后立即关闭导致配置丢失。
    const saving=pendingDeviceSave.current && pendingDeviceSave.current===state.settings.printerList;
    if(saving){
      pendingDeviceSave.current=null;
      window.cloudPrint.saveState(state,null,true).then(result=>{
        if(!result?.ok)throw new Error(result?.error||'保存失败');
        setDialog(current=>current==='printers'?null:current);
        notify('门店打印机已保存','success');
      }).catch(()=>notify('打印机设置未能写入磁盘，请重新保存','error'));
      if(!cleanupJob.current)return;
    }
    const job = cleanupJob.current;
    if (job && state.tasks.some((task) => task.id === job && task.state === 'done')) {
      cleanupJob.current = null;
      window.cloudPrint.saveState(state, job).then(({ cleanup }) => {
        if (!cleanup) return;
        if (cleanup.removed.length) {
          const ids = new Set(cleanup.removed);
          setState((prev) => prev && ({ ...prev, stacks: prev.stacks.map((s) =>
            s.source === 'receive' ? { ...s, files: s.files.filter((f) => !ids.has(f.id) || f.lastJobId !== job) } : s) }));
          notify('已将 ' + ids.size + ' 个接收件移入回收站');
        }
        if (cleanup.kept) notify('部分接收件仍被其他订单使用、已变更或无法清理，已保留', 'warn');
      }).catch(() => notify('打印记录或清理结果未能保存，请核对订单和原件', 'error'));
      return;
    }
    const timer = setTimeout(() => {
      window.cloudPrint.saveState(state).catch((err) => console.error('[save]', err));
    }, 320);
    return () => clearTimeout(timer);
  }, [state, notify]);

  useEffect(() => {
    if (!state) return;
    const pending = [];
    for (const stack of state.stacks || []) {
      for (const file of stack.files || []) {
        if (String(file.ext).toLowerCase() === 'pdf' && file.pages == null) pending.push(file);
      }
    }
    if (pending.length) hydratePages(pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(() => {
    const offs = [];
    offs.push(window.cloudPrint.onReceiveFiles((payload) => {
      const items = Array.isArray(payload) ? payload : (payload?.files || []);
      ingestExternal(items, 'receive', payload?.contact || null, payload?.order || null);
    }));
    offs.push(window.cloudPrint.onReceiveInfo((info) => setReceive(info || { running: false })));
    offs.push(window.cloudPrint.onWatcherFiles((files) => ingestExternal(files, 'watch')));
    offs.push(window.cloudPrint.onQuickCustomer?.((change) => applyCustomerChange({ quick: true }, change)));
    offs.push(window.cloudPrint.onQuickReady?.(() => {
      const current = stateRef.current;
      if (current) window.cloudPrint.syncQuick?.({ quick: current.quick, customers: current.customers, areas:current.settings.deliveryAreas, devices:printersRef.current,schemes:current.schemes,activeId:current.activeSchemeId, accent: activeAccent(current.settings) });
    }));
    offs.push(window.cloudPrint.onQuickPrinted((payload) => {
      setState((prev) => prev ? ({
        ...prev,
        quick: {
          ...prev.quick,
          amount: Math.round(((prev.quick.amount || 0) + (payload.amount || 0)) * 100) / 100,
          count: (prev.quick.count || 0) + (payload.count || 0),
          printedAt: Date.now(),
          items: [...(prev.quick.items || []), ...(payload.items || [])],
        },
      }) : prev);
      notify('独立窗口已完成快捷打印');
    }));
    offs.push(window.cloudPrint.onPrintProgress((p) => {
      setPrinting((prev) => prev?.jobId === p.jobId && p.stage !== 'done' ? { ...prev, ...p, percent: p.percent ?? prev.percent } : prev);
    }));
    offs.push(window.cloudPrint.onQuickWindow?.((payload) => {
      if (payload?.open) {
        setQuickDetached(true);
        setQuickOpen((prev) => { if (prev) { quickAutoHiddenRef.current = true; return false; } return prev; });
      } else {
        setQuickDetached(false);
        quickAutoHiddenRef.current = false;
        setQuickOpen(true);
      }
    }));
    offs.push(window.cloudPrint.onQuickLabel?.(() => {
      if (stateRef.current?.quick.count) setDialog('quickLabel');
      else notify('当前没有可打印的快捷订单','warn');
    }));
    offs.push(window.cloudPrint.onQuickCleared?.(() => {
      setState((prev) => prev ? ({ ...prev, quick: clearedQuick(prev.quick) }) : prev);
    }));
    offs.push(window.cloudPrint.onOpenReceive?.(() => setDialog('receive')));
    offs.push(window.cloudPrint.onWatchStatus?.(({dir, message}) => {
      setWatchStatus(prev => ({...prev,[dir]:message}));
    }));
    return () => offs.forEach((off) => { try { off(); } catch { /* ignore */ } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notify]);

  useEffect(() => {
    if (!state) return;
    const onKey = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || e.target?.isContentEditable) return;
      if (e.key === 'Escape') {
        if (gate || customerPrompt || confirmState || submitting.current || document.querySelector('.manual-dialog')) return;
        if (ctx) setCtx(null);
        else if (imposition) return;
        else if (detailId) setDetailId(null);
        else if (dialog) {if(dialog==='printers')initialSetup.current=false;setDialog(null)}
        return;
      }
      // 操作浮层时不能让 P 快捷键绕过详情中的勾选、份数和规格复核。
      if (!state.settings.shortcuts || e.repeat || detailId || dialog || ctx || gate || imposition
        || customerPrompt || confirmState || printing || submitting.current) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (closedBatch && !historyRef.current.undo.length) undoBatch();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        redo();
      } else if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        printSelectedStack();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        closeSelected(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        closeSelected(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, detailId, dialog, ctx, selectedStackId, gate, imposition, customerPrompt, confirmState, printing, printers, scope, range, search, filter, deliveryFilter, closedBatch]);

  useEffect(() => {
    const close = () => setCtx(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const activeScheme = useMemo(() => {
    if (!state) return null;
    return state.schemes.find((s) => s.id === state.activeSchemeId) || state.schemes[0];
  }, [state?.schemes, state?.activeSchemeId]);

  const items = useMemo(() => activeScheme?.items || [], [activeScheme]);
  const quickItems = useMemo(() => {
    if (!state) return [];
    const ordered = (state.slots || []).map((id) => items.find((i) => i.id === id)).filter(Boolean);
    const rest = items.filter((i) => !ordered.some((o) => o.id === i.id));
    return [...ordered, ...rest].slice(0, 12);
  }, [state?.slots, items]);

  const highlight = !!state?.settings.duplicateHighlight;
  const hashes = useFileHashes(state?.stacks,highlight);
  const duplicates = useMemo(() => duplicateIndex(highlight ? state.stacks : [],hashes),[highlight,state?.stacks,hashes]);
  const detailDuplicates = useMemo(() => duplicates.details(detailId),[duplicates,detailId]);

  const detailStack = useMemo(() => state?.stacks?.find((s) => s.id === detailId) || null, [state?.stacks, detailId]);
  const defaultPrinter = printers.find((p) => p.isDefault) || (!listConfig ? printers[0] : null);

  const openPrinterPreferences = useCallback(async (name, target = null, schemeId=null) => {
    if (name === VIRTUAL_PDF_NAME) return notify('PDF 检查机是应用内虚拟输出，不需要驱动首选项。', 'info');
    if(name && listConfig&&!printers.some(p=>p.name===name))return notify('此设备未启用或已断开','warn');
    if(!name && listConfig){name=defaultPrinter?.isDefault?defaultPrinter.name:'';if(!name)return notify('门店默认打印机不可用','warn')}
    const context = target ? {
      paper: target.paper,
      duplex: target.duplex,
      color: target.color,
      landscape: target.orientation === 'landscape',
      devmode: target.devmode || '',
    } : {};
    const res = await window.cloudPrint.openPrinterPreferences?.(name || '', context);
    if (res?.canceled) return;
    if (!res?.ok) return notify(res?.error || '无法打开打印机首选项，请确认已安装打印机驱动。', 'error');
    if (target?.id && res.devmode) {
      const check=validateItem({...target,printer:name,paper:res.paper||target.paper,duplex:res.duplex||target.duplex,color:res.color||target.color},printers);
      if(!check.ok)return notify(check.error,'error');
      patchSchemeItem(target.id, {
        devmode: res.devmode,
        ...(res.paper ? { paper: res.paper } : {}),
        ...(res.duplex ? { duplex: res.duplex } : {}),
        ...(res.color ? { color: res.color } : {}),
      },schemeId||stateRef.current.activeSchemeId);
      notify('已记住这台打印机的首选项，打印时会按这里的设置出纸', 'success');
    }
  }, [notify,listConfig,defaultPrinter,printers]);

  const refreshReceive = useCallback(async (port, config = stateRef.current?.settings?.receiveTls) => {
    const info = await window.cloudPrint.startReceive(port || stateRef.current?.settings?.receivePort || 18666, config);
    setReceive(info);
    return info;
  }, []);

  useEffect(() => {
    if (!state?.settings.receiveEnabled) return;
    // 启动由主进程负责。这里只同步状态，迟到的查询不能在用户关闭服务后再次启动它。
    let stale = false;
    window.cloudPrint.receiveInfo().then((info) => {
      if (!stale) setReceive(info || { running: false });
    }).catch(() => { if (!stale) notify('获取手机传输状态失败，请刷新', 'warn'); });
    return () => { stale = true; };
  }, [state?.settings.receiveEnabled, notify]);

  function pushHistory(snapshot = stateRef.current) {
    if (!snapshot) return;
    const snap = {
      stacks: snapshot.stacks,
      payments: snapshot.payments,
      counters: snapshot.counters,
    };
    const list = historyRef.current.undo;
    list.push(JSON.stringify(snap));
    if (list.length > 40) list.shift();
    historyRef.current.redo = [];
  }

  function applyHistory(snapshot) {
    try {
      const data = JSON.parse(snapshot);
      setState((prev) => prev ? ({ ...prev, ...data }) : prev);
    } catch { /* ignore */ }
  }

  function undo() {
    const h = historyRef.current;
    const snap = h.undo.pop();
    if (!snap) return notify('没有可撤销的操作');
    if (stateRef.current) h.redo.push(JSON.stringify({ stacks: stateRef.current.stacks, payments: stateRef.current.payments, counters: stateRef.current.counters }));
    applyHistory(snap);
    notify('已撤销');
  }

  function redo() {
    const h = historyRef.current;
    const snap = h.redo.pop();
    if (!snap) return notify('没有可重做的操作');
    if (stateRef.current) h.undo.push(JSON.stringify({ stacks: stateRef.current.stacks, payments: stateRef.current.payments, counters: stateRef.current.counters }));
    applyHistory(snap);
    notify('已重做');
  }

  // 每条文件记录独立回填，不能按路径改写其他堆叠或旧订单的页数。
  function hydratePages(files) {
    for (const file of files) {
      const revision = fileRevision(file);
      const key = JSON.stringify([file.id, file.path, revision]);
      if (!file.path || pendingPages.current.has(key)) continue;
      pendingPages.current.add(key);
      const finish = (pages, pageError = '') => {
        pendingPages.current.delete(key);
        setState((prev) => {
          if (!prev) return prev;
          let changed = false;
          const stacks = prev.stacks.map((s) => {
            const idx = (s.files || []).findIndex((f) => f.id === file.id && f.path === file.path &&
              fileRevision(f) === revision && f.pages == null);
            if (idx < 0) return s;
            changed = true;
            const next = s.files.slice();
            next[idx] = { ...next[idx], pages, pageError };
            return { ...s, files: next };
          });
          return changed ? { ...prev, stacks } : prev;
        });
      };
      getPdfPageCount(file.path, revision).then((pages) => finish(pages),
        (err) => finish(1, err.message || '页数读取失败'));
    }
  }

  function appendFiles(prev, stackId, infos, watchTime = null) {
    const target = prev.stacks.find((s) => s.id === stackId && !s.archived);
    if (!target) return { next: prev, added: [], skipped: 0 };
    const added = freshWorkbenchFiles(watchTime == null ? [target] : prev.stacks, infos);
    const skipped = infos.length - added.length;
    if (!added.length) return { next: prev, added, skipped };
    const updated = {
      ...target,
      ...(watchTime == null ? {} : { watchAddedAt: watchTime }),
      folder: target.folder || dirname(added[0].path),
      files: [...(target.files || []), ...added],
      updatedAt: Date.now(),
    };
    const stacks = prev.stacks.map((s) => s === target ? updated : s);
    return { next: { ...prev, stacks }, added, skipped };
  }

  async function addPaths(paths, stackId = null, source = 'manual') {
    if (!paths?.length) return;
    const infos = await window.cloudPrint.statFiles(paths);
    if (!infos?.length) {
      notify('没有找到可打印的 PDF、图片或文本文件', 'error');
      return;
    }
    if (!stackId) {
      const fresh = freshWorkbenchFiles([], infos);
      if (!fresh.length) return;
      const shared = sharedFileCount(stateRef.current.stacks, fresh);
      createStackWithFiles(fresh, source);
      if (shared) notify('已添加，其中 ' + shared + ' 个文件也在其他堆叠中', 'warn');
      return;
    }
    // 文件选择器返回时可能已经归档、清空或收到新单。只修改最新状态中的目标堆叠。
    let result, before;
    flushSync(() => setState((prev) => {
      before = prev;
      result = appendFiles(prev, stackId, infos);
      return result.next;
    }));
    if (!result.added.length) {
      return notify(result.skipped ? '这些文件已在当前堆叠中' : '目标堆叠已关闭，请重新选择', 'warn');
    }
    pushHistory(before);
    const shared = sharedFileCount(result.next.stacks, result.added, stackId);
    const summary = ['已添加 ' + result.added.length + ' 个文件'];
    if (shared) summary.push(shared + ' 个也在其他堆叠中');
    if (result.skipped) summary.push('跳过 ' + result.skipped + ' 个重复项');
    notify(summary.join('，'), shared || result.skipped ? 'warn' : 'info');
  }

  function createStackWithFiles(infos, source = 'manual', product=null) {
    const id = uid('s_');
    const now = Date.now();
    pushHistory();
    setState((prev) => {
      if (!prev) return prev;
      const title = product?.title || availableTitle(prev.stacks, source === 'watch' ? '自动整理 1' : '堆叠1');
      const stack = {
        id,
        title,
        customer: '散客',
        folder: dirname(infos[0]?.path),
        files: infos,
        source,
        manual: source === 'manual',
        createdAt: now,
        updatedAt: now,
        archived: false,
        payment: 'none',
        schemeId: product?.schemeId || prev.activeSchemeId,
        itemId: product?.itemId || items[0]?.id || '',
      };
      return {
        ...prev,
        stacks: [stack, ...prev.stacks],
      };
    });
    showActive(id);
    setDetailId(id);
    playTone('ok');
  }

  const [watchStatus, setWatchStatus] = useState({});
  const watchDirs = state?.settings.watchDirs ?? (state?.settings.watchDir ? [state.settings.watchDir] : []);
  const watchConfig = state && JSON.stringify(state.settings.watchPaused ? [] : watchDirs);
  useEffect(() => {
    if (!watchConfig) return;
    setWatchStatus({});
    const dirs = JSON.parse(watchConfig);
    if (!dirs.length) window.cloudPrint.stopWatch?.();
    else window.cloudPrint.startWatch(dirs).catch(err => notify(err.message, 'error'));
  }, [watchConfig, notify]);

  function ingestExternal(files, source, contact = null, order = null) {
    if (!files?.length) return;
    const now = Date.now();
    if (source === 'receive') {
      // 撤销栈保存的是整份堆叠快照。旧快照不包含刚收到的订单，不能覆盖新订单。
      historyRef.current = { undo: [], redo: [] };
      const id = uid('s_');
      setState((prev) => addPhoneOrder(prev, files, contact, order, id));
      setSelectedStackId((prev) => prev || id);
      notify(`收到 ${contact?.name || contact?.nickname || '顾客'} 的订单 ${order?.no || ''} · ${files.length} 个文件`);
      playTone('ok');
      return;
    }
    // 仅真正收进新文件时才清除旧的整单撤销快照。不能在 React 提交前读取更新结果。
    const id = uid('s_');
    let added, targetId, refreshed;
    flushSync(() => setState((prev) => {
      if (!prev) return prev;
      // 同路径覆盖时保留份数和档位，清除旧转换结果。已打印或已归档记录不改。
      if (files.length === 1 && files[0].mtime != null) {
        const incoming = files[0];
        let changed = false;
        const stacks = prev.stacks.map(stack => {
          if (stack.archived || stack.source !== 'watch' || stack.printedAt) return stack;
          const items = stack.files.map(old => {
            if (old.printed || old.path.toLowerCase() !== incoming.path.toLowerCase()
              || (old.mtime === incoming.mtime && old.size === incoming.size)) return old;
            changed = true;
            return {...old, convertedPdf:undefined, convertError:undefined, pageError:undefined, ...incoming};
          });
          return items.some((item,i) => item !== stack.files[i]) ? {...stack, files:items, updatedAt:now} : stack;
        });
        if (changed) {
          refreshed = true;
          added = [];
          return {...prev, stacks};
        }
      }
      const folder = /[\\/]/.test(files[0].path) ? dirname(files[0].path) : '';
      const recent = watchTarget(prev.stacks, prev.payments, now, folder);
      if (recent) {
        const result = appendFiles(prev, recent.id, files, now);
        added = result.added;
        targetId = recent.id;
        return result.next;
      }
      added = freshWorkbenchFiles(prev.stacks, files);
      if (!added.length) return prev;
      targetId = id;
      const stack = {
        id, title: availableTitle(prev.stacks, '自动整理 1'), customer: '散客',
        folder: dirname(added[0].path), files: added, source, manual: false,
        createdAt: now, updatedAt: now, watchAddedAt: now, archived: false, payment: 'none',
        schemeId:prev.activeSchemeId, itemId: prev.schemes.find((s) => s.id === prev.activeSchemeId)?.items?.[0]?.id || '',
      };
      return { ...prev, stacks: [stack, ...prev.stacks] };
    }));
    if (refreshed) {
      historyRef.current = { undo: [], redo: [] };
      notify('监听文件已更新');
    }
    if (added?.length) {
      historyRef.current = { undo: [], redo: [] };
      notify('文件目录新增 ' + added.length + ' 个文件');
      playTone('ok');
      setSelectedStackId((current) => current || targetId);
    }
  }

  async function createFolderStack({ name, location }) {
    const res = await window.cloudPrint.createStackFolder({ parent: location || undefined, name });
    if (!res?.path) throw new Error('创建文件夹失败');
    const id = uid('s_');
    const now = Date.now();
    pushHistory();
    setState((prev) => {
      if (!prev) return prev;
      const stack = {
        id, title: availableTitle(prev.stacks, name), customer: '散客', folder: res.path, files: [],
        source: 'manual', manual: true, createdAt: now, updatedAt: now,
        archived: false, payment: 'none', schemeId:state.activeSchemeId, itemId: items[0]?.id || '',
      };
      return { ...prev, stacks: [stack, ...prev.stacks] };
    });
    showActive(id);
    setDetailId(null);
    setDialog(null);
    notify(res.name && res.name !== name ? '已创建独立文件夹「' + res.name + '」' : '堆叠已创建，可以把文件拖到卡片上');
  }

  const security = state?.settings?.security || {};
  const securityHasPassword = !!(security.enabled && security.credential?.hash);
  const priceLocked = securityHasPassword && !priceUnlocked;
  useEffect(()=>{ if(!['settings','print'].includes(dialog)) setPriceUnlocked(false); },[dialog]);
  const schemeFor = stack=>stackScheme(state,stack);
  const ratesFor = stack=>schemeFor(stack)?.items||[];
  const rateFor = stack=>ratesFor(stack).find(i=>i.id===stack?.itemId)||ratesFor(stack)[0];
  function chooseScheme(stack,id,selected){
    const apply=()=>{
      const live=stateRef.current;
      const current=live.stacks.find(s=>s.id===stack.id);
      if(!current||printing||submitting.current||labelLock.current)return notify('订单忙碌或已移除','warn');
      try{
        const target=live.schemes.find(s=>s.id===id);
        const next=repriceStack(current,stackScheme(live,current),target,selected);
        historyRef.current={undo:[],redo:[]};
        setState(prev=>({...prev,stacks:prev.stacks.map(s=>s===current?next:s)}));
        notify('本单已切换至「'+target.name+'」');
      }catch(e){notify(e.message,'warn')}
    };
    if(!securityHasPassword||security.freeSchemeSwitch===true) return apply();
    pendingActionRef.current=apply;
    setGate({mode:'switch'});
  }
  function schemeProps(stack){
    return {schemes:state.schemes,schemeId:schemeFor(stack)?.id,schemeDisabled:schemeLocked(stack)||!!printing,
      onScheme:(id,selected)=>chooseScheme(stack,id,selected)};
  }

  function requireUnlock(action) {
    if (!priceLocked) { action?.(); return; }
    pendingActionRef.current = action || null;
    setGate({ mode: 'unlock' });
  }

  function saveSecurity(patch) {
    updateSettings({ security: { ...(stateRef.current?.settings?.security || security), ...patch } });
    setPriceUnlocked(false);
  }

  function closeGate() {
    pendingActionRef.current=null;
    if (gate?.mode === 'setup') {
      setState(prev=>({...prev,settings:{...prev.settings,security:{...prev.settings.security,onboardingDone:true}}}));
      if(initialSetup.current)setDialog('printers');
    }
    setGate(null);
  }

  useEffect(() => {
    if (!state) return;
    if (security.onboardingDone) return;
    if (gate) return;
    setGate({ mode: 'setup' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.settings?.security?.onboardingDone]);

  function updateSettings(patch) {
    const prevSettings = stateRef.current?.settings || state.settings;
    const next = { ...prevSettings, ...patch };
    setState(prev => prev ? {...prev,settings:{...prev.settings,...patch}} : prev);
    if (patch.autoStart !== undefined && !!patch.autoStart !== !!prevSettings.autoStart) {
      window.cloudPrint.setAutoStart(!!patch.autoStart);
    }
    if (!!next.receiveEnabled !== !!prevSettings.receiveEnabled || (next.receiveEnabled && next.receiveTls !== prevSettings.receiveTls)) {
      if (next.receiveEnabled) refreshReceive(next.receivePort, next.receiveTls).catch((err) => notify(err.message, 'error'));
      else window.cloudPrint.stopReceive().then(setReceive);
    }
    if (patch.alwaysOnTop !== undefined && !!patch.alwaysOnTop !== !!prevSettings.alwaysOnTop) {
      window.cloudPrint.window.setAlwaysOnTop(!!patch.alwaysOnTop);
    }
  }

  async function pickDirectory() {
    const dirs = await window.cloudPrint.pickFolder({
      multi: true, title: '选择监听目录（可多选，微信请选择 xwechat_files 或账号下的 msg 文件夹中的 file）',
      defaultPath: watchDirs[0] || boot.paths?.documents,
    });
    addWatchDirs(dirs);
  }

  function addWatchDirs(dirs) {
    if (!dirs?.length) return;
    const next = [...watchDirs];
    const key = dir => dir.toLowerCase().replaceAll('\\', '/').replace(/\/?$/, '/');
    for (const dir of dirs) {
      if (!next.some(other => key(dir).startsWith(key(other)) || key(other).startsWith(key(dir)))) next.push(dir);
    }
    if (next.length !== watchDirs.length + dirs.length) notify('已跳过重复或互相包含的目录，请先移除重叠项再更换');
    if (next.length > watchDirs.length)
      updateSettings({watchDirs:next, watchDir:next[0], watchPaused:watchDirs.length ? state.settings.watchPaused : false});
  }

  async function pickReceiveDirectory() {
    const dir = await window.cloudPrint.pickFolder({ defaultPath: state.settings.receiveDir || boot.paths?.downloads });
    if (dir) {
      updateSettings({ receiveDir: dir });
      notify('手机接收目录已更新');
    }
  }

  function patchStack(id, patch) {
    setState((prev) => prev ? ({
      ...prev,
      stacks: prev.stacks.map((s) => s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s),
    }) : prev);
  }

  function patchFile(stackId, fileId, patch) {
    setState((prev) => prev ? ({
      ...prev,
      stacks: prev.stacks.map((s) => s.id === stackId ? ({
        ...s,
        files: (s.files || []).map((f) => f.id === fileId ? { ...f, ...patch } : f),
        updatedAt: Date.now(),
      }) : s),
    }) : prev);
  }

  function removeFile(stackId, fileId) {
    pushHistory();
    setState((prev) => prev ? ({
      ...prev,
      stacks: prev.stacks.map((s) => s.id === stackId ? ({ ...s, files: (s.files || []).filter((f) => f.id !== fileId), updatedAt: Date.now() }) : s),
    }) : prev);
    notify('文件已从堆叠移除（未删除原文件）');
  }

  function patchSchemeItem(itemId, patch, schemeId=stateRef.current.activeSchemeId) {
    const items=stateRef.current.schemes.find(s=>s.id===schemeId)?.items||[];
    const current=items.find(i=>i.id===itemId);
    if(current && !('printer' in patch) && ('paper' in patch || 'duplex' in patch || 'color' in patch)){
      const next={...current,...patch,manualDuplex:false};
      patch={...patch,manualDuplex:outputPatch(next,printers,next.printer).manualDuplex};
    }
    if ('printer' in patch) {
      const check = validateItem({ ...items.find(i => i.id === itemId), ...patch }, printers);
      if (!check.ok) return notify(check.error, 'error');
      if (check.unknown) notify('无法确认设备能力，请核实纸张和颜色', 'warn');
    }
    const clearsDevmode = !patch.devmode && ['paper', 'duplex', 'color', 'printer'].some((k) => k in patch);
    setState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        schemes: prev.schemes.map((s) => s.id === schemeId ? ({
          ...s,
          items: s.items.map((i) => i.id === itemId ? ({ ...i, ...patch, ...(clearsDevmode ? { devmode: '' } : {}) }) : i),
        }) : s),
      };
    });
  }

  function addSchemeItem() {
    setState((prev) => {
      if (!prev) return prev;
      const scheme = prev.schemes.find((s) => s.id === prev.activeSchemeId);
      const last = scheme?.items?.[scheme.items.length - 1];
      const item = {
        id: uid('p_'), name: '新打印项目', price: last?.price || 1, unit: '面',
        color: last?.color || 'mono', paper: last?.paper || 'A4', duplex: 'simplex',
        orientation: 'auto', scale: 'fit', priceMode: 'flat', tiers: [], amountDiscount: { enabled: false, threshold: 50, rate: 0.9 },
        printer: last?.printer || choosePrinter({ color: last?.color || 'mono', paper: last?.paper || 'A4', duplex: 'simplex' }, printers) || '',
      };
      return {
        ...prev,
        schemes: prev.schemes.map((s) => s.id === prev.activeSchemeId ? ({ ...s, items: [...s.items, item] }) : s),
        slots: prev.slots.includes(item.id) ? prev.slots : [...prev.slots, item.id].slice(0, 12),
      };
    });
  }

  function reorderSchemeItems(fromId, toId, schemeId) {
    if (!fromId || !toId || fromId === toId) return;
    setState((prev) => {
      if (!prev) return prev;
      const scheme = prev.schemes.find((x) => x.id === (schemeId||prev.activeSchemeId));
      if (!scheme) return prev;
      const from = scheme.items.findIndex((i) => i.id === fromId);
      const to = scheme.items.findIndex((i) => i.id === toId);
      if (from < 0 || to < 0) return prev;
      const items = scheme.items.slice();
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      return {
        ...prev,
        schemes: prev.schemes.map((x) => x.id === scheme.id ? ({ ...x, items }) : x),
        slots: scheme.id===prev.activeSchemeId?items.slice(0, 12).map((i) => i.id):prev.slots,
      };
    });
  }

  function reorderStackFiles(stackId, fromId, toId) {
    if (!stackId || !fromId || !toId || fromId === toId) return;
    setState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        stacks: prev.stacks.map((st) => {
          if (st.id !== stackId) return st;
          const files = (st.files || []).slice();
          const from = files.findIndex((f) => f.id === fromId);
          const to = files.findIndex((f) => f.id === toId);
          if (from < 0 || to < 0) return st;
          const [moved] = files.splice(from, 1);
          files.splice(to, 0, moved);
          return { ...st, files, updatedAt: Date.now() };
        }),
      };
    });
  }

  function duplicateSchemeItem(itemId) {
    setState((prev) => {
      if (!prev) return prev;
      const scheme = prev.schemes.find((s) => s.id === prev.activeSchemeId);
      const idx = scheme?.items?.findIndex((i) => i.id === itemId) ?? -1;
      if (idx < 0) return prev;
      const item = { ...scheme.items[idx], id: uid('p_'), name: `${scheme.items[idx].name} 副本` };
      const itemsNext = scheme.items.slice();
      itemsNext.splice(idx + 1, 0, item);
      return {
        ...prev,
        schemes: prev.schemes.map((s) => s.id === prev.activeSchemeId ? ({ ...s, items: itemsNext }) : s),
      };
    });
  }

  function deleteSchemeItem(itemId) {
    setState((prev) => {
      if (!prev) return prev;
      const scheme = prev.schemes.find((s) => s.id === prev.activeSchemeId);
      if (!scheme || scheme.items.length <= 1) return prev;
      return {
        ...prev,
        schemes: prev.schemes.map((s) => s.id === prev.activeSchemeId ? ({ ...s, items: s.items.filter((i) => i.id !== itemId) }) : s),
        slots: prev.slots.filter((id) => id !== itemId),
      };
    });
  }

  function renameScheme(name) {
    if (!name) return;
    setState((prev) => prev ? ({ ...prev, schemes: prev.schemes.map((s) => s.id === prev.activeSchemeId ? { ...s, name } : s) }) : prev);
  }

  // 原子更新方案及手机权限，避免新建方案短暂出现在手机端。
  const phoneOff = {mobileSchemeId:'',mobileAutoQuote:false,mobilePriceList:false};
  function warnMobilePrices(onConfirm,action){
    setConfirmState({
      title:'将关闭手机价格表和自动报价',
      message:'门店将有多套价格方案。继续后，无论原来的开关是否开启，手机价格表和自动报价都会关闭。扫码下单、文件上传和柜台计价不受影响。可在「设置 → 手机传输」指定一套公开方案后重新开启。',
      confirmText:'继续'+action+'并关闭报价',onConfirm
    });
  }
  function newScheme() {
    warnMobilePrices(createScheme,'新建');
  }
  function createScheme() {
    setState((prev) => {
      if (!prev) return prev;
      const current = prev.schemes.find((s) => s.id === prev.activeSchemeId);
      const scheme = { id: uid('sc_'), name: `${current?.name || '默认'} ${prev.schemes.length + 1}`, items: (current?.items || []).map((i) => ({ ...i, id: uid('p_') })) };
      return { ...prev, settings:{...prev.settings,...phoneOff}, schemes: [...prev.schemes, scheme], activeSchemeId: scheme.id, slots: scheme.items.slice(0, 12).map((i) => i.id) };
    });
    notify('已新建价格方案');
  }

  function deleteScheme() {
    if(state.stacks.some(s=>!s.archived&&schemeFor(s)?.id===state.activeSchemeId))return notify('工作台仍在使用该方案，请先切换或归档','warn');
    setState((prev) => {
      if (!prev || prev.schemes.length <= 1) return prev;
      const rest = prev.schemes.filter((s) => s.id !== prev.activeSchemeId);
      const reset=prev.settings.mobileSchemeId===prev.activeSchemeId;
      return { ...prev, settings:reset?{...prev.settings,...phoneOff}:prev.settings, schemes: rest, activeSchemeId: rest[0].id, slots: rest[0].items.slice(0, 12).map((i) => i.id) };
    });
  }

  function switchScheme(id) {
    setState((prev) => {
      if (!prev) return prev;
      const scheme = prev.schemes.find((s) => s.id === id);
      if (!scheme) return prev;
      return { ...prev, activeSchemeId: id, slots: scheme.items.slice(0, 12).map((i) => i.id) };
    });
  }

  function importConfig(data) {
    const schemes = Array.isArray(data.schemes) && data.schemes.length ? data.schemes : data.scheme ? [data.scheme] : null;
    if (!schemes) throw new Error('配置中没有价格方案');
    if(state.stacks.some(s=>!s.archived && !schemes.some(x=>x.id===schemeFor(s)?.id)))throw Error('导入会移除工作台在用方案，请先归档相关订单');
    if (new Set(schemes.map(s=>s.id)).size!==schemes.length||schemes.some(s=>!s.id||!s.items?.length))throw Error('方案编号重复或没有可用档位');
    const active = schemes[0];
    const commit=()=>{
    setState((prev) => prev ? ({ ...prev, settings:schemes.length>1||prev.schemes.length>1?{...prev.settings,...phoneOff}:prev.settings, schemes, activeSchemeId: active.id, slots: (data.slots || active.items.slice(0, 12).map((i) => i.id)).slice(0, 12) }) : prev);
    notify('打印配置已导入');
    };
    if(schemes.length>1)return warnMobilePrices(commit,'导入');
    commit();
  }

  // 全部规格通过后才开始出纸。串行提交，某一文件失败后停止，已成功的回执照常保留。
  async function printPlanned(stack, files, fallback, range='') {
    if (submitting.current || printing || labelLock.current) return;
    if (stack.source==='receive' && files.some(f=>f.role!=='cover' && !f.requestedPaper && !f.configId)) {
      setDetailId(stack.id);
      return notify('有文件没有指定规格，请先为它选择打印档位','warn');
    }
    const jobs = planFiles(files, ratesFor(stack), printers, fallback, range);
    if (!jobs.length) return notify('没有可打印的正文','warn');
    const bad = jobs.find(j=>j.error);
    if (bad) return notify(bad.file.name+'：'+bad.error,'error');
    let current = stack;
    for (const [i,j] of jobs.entries()) {
      const next = await printFiles([j.file], j.item, {
        reviewed:true, copies:j.copies, collate:j.collate, pageRange:range,
        skipBlank:!!stack.skipBlank, planned:true, firstJobs:i===0?jobs:null, more:i<jobs.length-1,
      }, current);
      if (!next) {
        if (i) notify('前 '+i+' 个文件已提交，请核对队列后再补打剩余文件','warn');
        return;
      }
      current=next;
    }
  }

  // 先打时使用计划数据。分批补打时仅在选中全部剩余正文的批次出一次订单页。
  async function sendLeadingSheet(stack, jobs, amount) {
    const s=state.settings;
    if (!stack || !s.autoLabel || s.labelOrder==='last' || stack.labelIssued ||
        s.simulatePrint || boot.simulate || !jobs.length || jobs.some(j=>j.item.printer===VIRTUAL_PDF_NAME)) return;
    const selected=new Map(jobs.map(j=>[j.file.id,j]));
    const body=stack.files.filter(f=>f.role!=='cover');
    if (!body.length || body.some(f=>!f.printed && !selected.has(f.id))) return;
    const files=body.map(f=>{
      const j=selected.get(f.id);
      return j?{...f,ticketRow:j.row||rowFor(f,j.item,j.copies,j.pages,j.range)}:f;
    });
    const ok=await printLabel({...stack,files,estimated:true,printedAt:Date.now(),
      printedPrinter:jobs[0].item.printer || defaultPrinter?.name, frozenAmount:(stack.frozenAmount||0)+amount,
      payment:'unpaid'}, {silent:true});
    if (!ok) throw new Error('订单页未能提交，正文已暂停。请检查订单页设置或打印机后重试。');
  }

  async function printFiles(files, item, opts = {}, targetStack = null) {
    if (!files?.length) return notify('请先选择文件', 'warn');
    if (!item) return notify('没有可用的打印配置', 'error');
    if (targetStack && !opts.reviewed && files.some(f=>f.configId || f.localCopies)) return printPlanned(targetStack,files,item);
    if (targetStack?.source === 'receive' && !opts.reviewed) {
      setSelectedStackId(targetStack.id);
      setDetailId(targetStack.id);
      notify('请核对手机订单的规格、份数和装订要求后打印');
      return;
    }
    if(manualMode(item))opts={...opts,manual:item.duplex};
    const check = validateItem(opts.manual?{...item,duplex:'simplex'}:item, printers);
    if (!check.ok) return notify(check.error, 'error');
    if(opts.manual){
      if(check.printer.virtual)return notify('手动双面请选择实体打印机','warn');
      item={...item,printer:check.printer.name,duplex:opts.manual,devmode:'',name:item.name+' · 手动双面'};
    }
    if (!item.printer && listConfig) item={...item,printer:check.printer.name};
    if (check.unknown) notify('未能读取打印机驱动能力，将按当前配置发送；如打印异常请检查驱动。', 'warn');
    if (printing || submitting.current) return notify('已有任务正在提交，请稍后重试', 'warn');
    submitting.current = true;
    const copies = Math.max(1, Math.min(99, Math.floor(Number(opts.copies)) || 1));
    const jobId = uid('t_');
    const task = {
      id: jobId, kind: 'print', stackId: targetStack?.id || '', title: targetStack?.title || '快捷打印',
      customer: targetStack?.customer || state.quick.customer || '散客',
      files: files.map((f) => f.name), state: 'rendering', createdAt: Date.now(),
      pages: files.reduce((s, f) => s + (f.pages || 1), 0), amount: 0, printer: item.printer || defaultPrinter?.displayName || '系统默认',
      itemName: item.name,
    };
    setState((prev) => prev ? ({ ...prev, tasks: [{...task,appVersion:APP_VERSION}, ...prev.tasks].slice(0, 120) }) : prev);
    setPrinting({ stage: 'render', percent: 2, title: '正在准备打印', detail: `${files.length} 个文件 · ${copies} 份`, jobId });
    try {
      const mergePrint = opts.mergePrint === undefined ? shouldMergePrint(files) : !!opts.mergePrint;
      const batches = mergePrint ? [files] : files.map((f) => [f]);
      let checkedSheet=false;
      const run = await runBatches(batches, (batch, bi) => preparePrint(batch, item, {
        copies, pageRange: opts.pageRange || '', skipBlank: !!opts.skipBlank, pdfAsImage: state.settings.pdfAsImage, dpi: state.settings.pdfDpi || 300,
        onProgress: (p) => setPrinting((prev) => prev?.jobId === jobId && prev.stage === 'render' ? ({
          ...prev, ...p, title: batches.length > 1 ? `正在准备打印 ${bi + 1}/${batches.length}` : '正在准备打印',
          detail: p.name ? `${p.name} · ${p.page || 0}/${p.pageTotal || 0} 页` : prev.detail,
        }) : prev),
      }), async (prepared, bi) => {
        // 首个正文任务准备成功再出单，逐文件模式只在第一项传入整单计划。
        if (!checkedSheet && targetStack && (!opts.planned || opts.firstJobs) && state.settings.autoLabel && state.settings.labelOrder!=='last') {
          checkedSheet=true;
          const plan=opts.firstJobs || files.filter(f=>f.role!=='cover').map(file=>({
            file,item,copies,range:opts.pageRange,pages:prepared.files.find(f=>f.id===file.id)?.printedPages ??
              (opts.pageRange?.trim()?parsePageRange(opts.pageRange,filePages(file)).length:filePages(file))
          }));
          const price=opts.firstJobs ? plan.reduce((sum,j)=>sum+j.amount,0) :
            printCost(mergePrint?[prepared.pages]:plan.map(j=>j.pages),item,copies).amount;
          await sendLeadingSheet(targetStack,plan,price);
        }
        setPrinting((prev) => ({ ...prev, stage: 'spooling', percent: 80, title: '正在发送到打印机',
          detail: `${task.printer} · 第 ${bi + 1}/${batches.length} 个任务` }));
        const job={
          ...prepared, item, copies, simulate: state.settings.simulatePrint || boot.simulate, jobId,
          label: prepared.files.length === 1 ? prepared.files[0].name.replace(/\.[^.]+$/, '') : '',
          collate: opts.collate !== false,
        };
        return opts.manual?sendManual(job,setTurnPaper,check.printer.displayName||item.printer,bi+1,batches.length):executePrint(job);
      });
      const { sent, totalPages, coverage, result: lastResult, paths: virtualPaths, remaining, message } = run;
      const stateName = remaining && sent.length ? 'partial' : run.canceled ? 'canceled' : run.error ? 'failed' : 'done';
      const sentPrinter = lastResult?.printer || '';
      const preview = item.printer === VIRTUAL_PDF_NAME;
      const amount = preview ? 0 : printCost(run.pages, item, copies).amount;
      const taskResult = {
        state: stateName, completedAt: Date.now(), amount, pages: totalPages * copies, coverage, error: message,
        printer: sentPrinter || task.printer, simulated: !!lastResult?.simulated, preview,
        submitted: sent.map((f) => f.name), pageRange: opts.pageRange?.trim() || '',
      };
      if (!sent.length || preview) {
        setState((prev) => prev ? ({ ...prev, tasks: prev.tasks.map((t) => t.id === jobId ? { ...t, ...taskResult } : t) }) : prev);
        if (virtualPaths.length) notify('已保存检查 PDF ' + virtualPaths.length + ' 个，未计费', 'success');
        if (message) notify(message, run.error ? 'error' : 'warn');
        setPrinting(null);
        return;
      }
      const ids = new Set(sent.map((f) => f.id));
      const now = Date.now();
      const receipt = {
        id: jobId, time: now, fileIds: ids, item, copies, batchPages: run.pages, amount, coverage,
        printer: sentPrinter, autoPayment: state.settings.autoPayment,
        ticketRows: Object.fromEntries(sent.map(f=>[f.id,{...rowFor(f,item,copies,f.printedPages,opts.pageRange),printer:sentPrinter || item.printer}])),
        archive: !opts.more && !remaining && (state.settings.removeAfterPrint || state.settings.autoArchive),
      };
      const printedStack = targetStack && recordPrint(targetStack, receipt).stack;
      if (targetStack) historyRef.current = { undo: [], redo: [] };
      if (targetStack?.source === 'receive' && state.settings.deleteAfterScan && !remaining
        && !lastResult.simulated && !taskResult.pageRange && sent.some((file) => file.source === 'receive')) {
        cleanupJob.current = jobId;
      }
      setState((prev) => {
        if (!prev) return prev;
        const tasks = prev.tasks.map((t) => t.id === jobId ? { ...t, ...taskResult } : t);
        if (targetStack) return recordStackJob({ ...prev, tasks }, targetStack.id, receipt);
        return { ...prev, tasks, quick: {
          ...prev.quick,
          amount: Math.round(((prev.quick.amount || 0) + amount) * 100) / 100,
          count: (prev.quick.count || 0) + sent.length,
          printedAt: now,
          items: [...(prev.quick.items || []), ...sent.map((f) => ({ name: f.name, pages: f.printedPages * copies, lastTicket:rowFor(f,item,copies,f.printedPages), printer:sentPrinter }))],
        } };
      });
      if (printedStack && !lastResult.simulated) syncErpOrder({
        ...printedStack, files: sent.map((f) => ({ ...f, pages: f.printedPages, printed: copies })),
      }, item, amount);
      if (remaining) {
        notify(message, run.error ? 'error' : 'warn');
        setPrinting(null);
        return;
      }
      if (opts.more) return printedStack;
      playTone('ok');
      notify(`已提交 ${totalPages * copies} 页` + (coverage === null ? ' · PDF 原生打印' : ` · 覆盖率 ${(coverage * 100).toFixed(1)}%`), 'success');
      setPrinting((prev) => prev ? ({ ...prev, stage: 'done', percent: 100, title: '打印任务已提交', detail: lastResult?.simulated ? '模拟打印完成' : '系统打印队列已接收' }) : prev);
      setTimeout(() => setPrinting(p=>p?.jobId===jobId?null:p), 900);
      if (targetStack && state.settings.splitReminder && targetStack.customer && targetStack.customer !== '散客') {
        const hours = Math.max(1, Number(state.settings.splitHours) || 12);
        // 手机姓名可重复，有手机号时必须同时匹配。仅提醒确实打印过的待收订单。
        const similar = state.stacks.filter((st) => st.id !== targetStack.id && st.customer === targetStack.customer
          && (targetStack.customerId || targetStack.delivery?.phone || targetStack.phone)
          && (st.delivery?.phone ?? st.phone ?? '') === (targetStack.delivery?.phone ?? targetStack.phone ?? '') && (st.customerId||'')===(targetStack.customerId||'') && st.printedAt && outstanding(st) > 0
          && now - st.printedAt < hours * 3600 * 1000);
        if (similar.length) notify(`客户「${targetStack.customer}」在 ${hours} 小时内还有 ${similar.length} 个已打印堆叠，可考虑合并收款。`, 'warn');
      }
      if (printedStack && !printedStack.labelIssued && state.settings.autoLabel && state.settings.labelOrder==='last' && !lastResult.simulated && stackPrintState(printedStack) === 'printed') {
        await printLabel(printedStack, { silent: true });
      }
      return printedStack;
    } catch (err) {
      setState((prev) => prev ? ({
        ...prev,
        tasks: prev.tasks.map((t) => t.id === jobId ? { ...t, state: 'failed', error: err.message || String(err), completedAt: Date.now() } : t),
      }) : prev);
      playTone('error');
      notify(err.message || String(err), 'error');
      setPrinting(null);
    } finally {
      submitting.current = false;
    }
  }

  async function printSheets(payload) {
    if (!imposition || !payload?.sheets?.length || printing || submitting.current) return;
    const target = state.stacks.find((s) => s.id === imposition.stackId);
    const items=ratesFor(target);
    const item = items.find((i) => i.id === (target?.itemId || imposition.itemId)) || items[0];
    if (!item) return notify('没有可用的打印配置', 'error');
    const duplex = payload.mode === 'booklet' ? 'longEdge' : 'simplex';
    const printItem = { ...item, manualDuplex:false, paper: payload.paper, duplex, scale: 'fit',
      devmode: item.paper === payload.paper && item.duplex === duplex ? item.devmode : '' };
    const check = validateItem(printItem, printers);
    if (!check.ok) return notify(check.error, 'error');
    submitting.current = true;
    if(!printItem.printer && listConfig)printItem.printer=check.printer.name;
    const jobId = uid('t_');
    const { amount } = printCost([payload.sheets.length], printItem, 1);
    const task = {
      id: jobId, kind: 'impose', stackId: target?.id || '', title: target?.title || '拼版打印',
      customer: target?.customer || '散客', files: payload.usedFiles.map((f) => f.name),
      state: 'rendering', createdAt: Date.now(), pages: payload.sheets.length, amount: 0,
      printer: item.printer || defaultPrinter?.displayName || '系统默认', itemName: item.name,
      coverage: payload.coverage || 0,
    };
    setState((prev) => prev ? ({ ...prev, tasks: [{...task,appVersion:APP_VERSION}, ...prev.tasks].slice(0, 120) }) : prev);
    setPrinting({
      stage: 'render', percent: 60, title: '正在准备拼版打印',
      detail: `${payload.sheets.length} 张成品页 · 覆盖率 ${((payload.coverage || 0) * 100).toFixed(1)}%`,
      jobId,
    });
    try {
      const html = sheetsToHtml(payload.sheets, payload.paper, payload.landscape);
      const imposed=payload.usedFiles.map(file=>({file,item:printItem,row:{...rowFor(file,printItem,1,filePages(file)),layout:'拼版'}}));
      await sendLeadingSheet(target,imposed,amount);
      const result = await executePrint({
        html, images: payload.sheets.map((s) => s.dataUrl), orientations: payload.sheets.map((s) => (s.width || 0) > (s.height || 0)), item: printItem, copies: 1, paper: payload.paper, landscape: payload.landscape,
        simulate: state.settings.simulatePrint || boot.simulate, jobId,
      });
      if (result?.canceled || (result?.ok && result.virtual)) {
        setState((prev) => prev ? ({ ...prev, tasks: prev.tasks.map((t) => t.id === jobId ?
          { ...t, state: result.canceled ? 'canceled' : 'done', preview: true, completedAt: Date.now(), pages: result.pages || 0 } : t) }) : prev);
        if (result.virtual) notify('已保存检查 PDF，未计费', 'success');
        setPrinting(null);
        return;
      }
      if (!result?.ok) throw new Error(result?.error || '打印失败');
      const receipt = {
        id: jobId, time: Date.now(), fileIds: new Set(payload.usedFiles.map((f) => f.id)),
        item: printItem, copies: 1, batchPages: [payload.sheets.length], amount,
        printer: result.printer, coverage: payload.coverage || 0, autoPayment: state.settings.autoPayment,
        ticketRows:Object.fromEntries(imposed.map(j=>[j.file.id,j.row])),
        archive: state.settings.removeAfterPrint || state.settings.autoArchive,
      };
      historyRef.current = { undo: [], redo: [] };
      setState((prev) => {
        if (!prev) return prev;
        const tasks = prev.tasks.map((t) => t.id === jobId ? {
          ...t, state: 'done', completedAt: receipt.time, amount,
          printer: result.printer || t.printer, simulated: !!result.simulated,
        } : t);
        return recordStackJob({ ...prev, tasks }, target?.id, receipt);
      });
      setImposition(null);
      if(target && !target.labelIssued && state.settings.autoLabel && state.settings.labelOrder==='last' && !result.simulated){
        const done=recordPrint(target,receipt).stack;
        if(stackPrintState(done)==='printed') await printLabel(done,{silent:true});
      }
      notify(`拼版打印已发送 ${payload.sheets.length} 页 · 覆盖率 ${((payload.coverage || 0) * 100).toFixed(1)}%`, 'success');
      setPrinting((prev) => prev ? ({ ...prev, stage: 'done', percent: 100, title: '拼版打印已提交' }) : prev);
      setTimeout(() => setPrinting(null), 900);
    } catch (err) {
      setState((prev) => prev ? ({ ...prev, tasks: prev.tasks.map((t) => t.id === jobId ? { ...t, state: 'failed', error: err.message } : t) }) : prev);
      notify(err.message || '拼版打印失败', 'error');
      setPrinting(null);
    } finally { submitting.current = false; }
  }

  function quickTicket(q) {
    return { id:'quick_'+q.printedAt, title:'快捷打印', delivery:q.delivery, customer:q.customer||'散客',
      files:(q.items||[]).map((x,i)=>({...x,id:'q_'+i})), sheetPrinters:q.items?.map(x=>x.printer), printedPrinter:q.items?.at(-1)?.printer,
      frozenAmount:q.amount, printedAt:q.printedAt, payment:'unpaid', quickCount:q.count };
  }

  function showTicket(stack) {
    if (!stack.files?.length) return notify('没有可生成明细的文件','warn');
    const items=ratesFor(stack);
    const fallback=rateFor(stack);
    const jobs=planFiles(stack.files,items,printers,fallback);
    if (!jobs.length || jobs.some(j=>!j.item && !j.file.lastTicket && !j.file.ticketRow))
      return notify('请先在堆叠内选择正文档位','warn');
    const files=jobs.map(({file,item,copies,pages})=>file.ticketRow || file.lastTicket ? file :
      {...file,ticketRow:rowFor(file,item,copies,pages)});
    setTicket({...stack,files,quoteAmount:stack.quoteAmount??jobs.reduce((n,j)=>n+j.amount,0),
      sheetPrinters:jobs.map(({file,item})=>file.ticketRow ? file.ticketRow.printer || defaultPrinter?.name : file.lastTicket?.printer ||
        (file.lastTicket && stack.printedPrinter) || item?.printer || defaultPrinter?.name)});
    setDialog('ticket');
  }

  async function printLabel(stack, { silent=false, test=false }={}) {
    if(labelLock.current)return;
    const settings=state.settings;
    if(test) stack={id:'sample_000022',title:'示例订单',customer:'示例顾客',delivery:{code:'22-1',method:'自取'},
      files:[{name:'课程讲义.pdf',pages:4,requestedCopies:18}],frozenAmount:18,
      printedPrinter:printers.find(p=>p.isDefault&&!p.virtual)?.name || printers.find(p=>!p.virtual)?.name};
    const quick=stack.quickCount != null && !stack.archived;
    const original=stateRef.current.stacks.find(s=>s.id===stack.id);
    const items=ratesFor(original||stack);
    if(!quick&&!test&&!original)return notify('订单已移除','warn');
    if(!stack.files.length)return notify('没有可打印的文件记录','warn');
    const item=test?{paper:'A4',color:'mono',duplex:'longEdge'}:items.find(i=>i.id===stack.itemId)||items[0];
    const route=labelTarget(settings,stack,printers);
    if(route.error)return notify(route.error,'error');
    const quote=test?{fee:0}:sheetQuote(settings,original||stack,items,route);
    if(quote.error)return notify(quote.error,'error');
    const jobId=uid('t_');
    labelLock.current=true;
    setLabelBusy(true);
    try {
      const data=sheetData(stack,item,settings);
      const {fee}=quote;
      data.fee=fee;
      data.amount=Math.round((data.amount+fee)*100)/100;
      data.printerIndex=settings.printerIndexes?.[route.device]||'';
      if(fee)data.paid=false;
      const qr=await makeQr(data,320);
      const paper=route.paper;
      const pageSize=paper==='custom'?{width:settings.labelWidth,height:settings.labelHeight}:paper;
      const task={id:jobId,kind:'label',title:stack.title,customer:stack.customer,files:['订单页'],
        state:'printing',createdAt:Date.now(),pages:0,amount:0,printer:route.device};
      setState(prev=>({...prev,tasks:[{...task,appVersion:APP_VERSION},...prev.tasks].slice(0,120)}));
      const result=await window.cloudPrint.printHtml({
        html:sheetHtml(data,qr,settings),jobId,deviceName:route.device,color:!!settings.labelColor,copies:1,
        item:{paper,duplex:'simplex',printer:route.device},pageSize,landscape:settings.labelOrientation==='landscape',
        simulate:settings.simulatePrint||boot.simulate,
      }).catch(err=>({ok:false,error:err.message}));
      const commit=result.ok&&!test&&!result.simulated&&!settings.simulatePrint&&!boot.simulate;
      if(commit)historyRef.current={undo:[],redo:[]};
      setState(prev=>{
        const tasks=prev.tasks.map(t=>t.id===jobId?{...t,state:result.ok?'done':'failed',amount:commit?fee:0,completedAt:Date.now(),error:result.error}:t);
        if(!commit)return {...prev,tasks};
        if(quick){
          const rest=prev.quick.items.slice(stack.quickCount);
          const quickState=rest.length?{...prev.quick,items:rest,count:rest.length,amount:Math.max(0,Math.round((prev.quick.amount-stack.frozenAmount)*100)/100)}:clearedQuick(prev.quick);
          const order={...stack,archived:true,labelIssued:true,labelCharged:fee>0,createdAt:stack.printedAt,updatedAt:Date.now(),frozenAmount:data.amount};
          return {...prev,tasks,quick:quickState,stacks:[order,...prev.stacks]};
        }
        const stacks=prev.stacks.map(s=>s.id===stack.id?recordLabel(s,fee):s);
        return {...prev,tasks,stacks};
      });
      if(!result.ok)return notify(result.error||'订单页打印失败','error');
      if(!test&&!silent){setDialog(null);setTicket(null)}
      notify(commit?'订单页已提交'+(fee?'，加收 '+money(fee):''):test?'测试页已提交':'模拟打印，不收费','success');
      return commit;
    }catch(err){notify('订单页失败：'+err.message,'error')}
    finally{labelLock.current=false;setLabelBusy(false)}
  }

  function syncErpOrder(stack, item, amount, payment) {
    if (!state.settings.erpEnabled || !state.settings.erpEndpoint) return;
    const erp = createErpAdapter(state.settings);
    erp.pushOrder({
      id: stack.id, title: stack.title, customer: stack.customer || '散客',
      pages: stackPages(stack), amount, payment: payment || stack.payment,
      printedAt: stack.printedAt || Date.now(), item: item?.name || '',
      files: (stack.files || []).map((f) => ({ name: f.name, pages: f.pages || 1, copies: f.printed || 0 })),
    }).then((res) => { if (!res.ok && !res.skipped) notify(`ERP 同步失败：${res.error || res.status || '接口错误'}`, 'warn'); });
  }

  function syncErpPayment(payment) {
    if (!state.settings.erpEnabled || !state.settings.erpEndpoint || !state.settings.erpAutoSync) return;
    createErpAdapter(state.settings).pushPayment(payment).then((res) => { if (!res.ok && !res.skipped) notify(`ERP 流水同步失败：${res.error || res.status || '接口错误'}`, 'warn'); });
  }

  function registerPayment({ type, amount, stackId, note }) {
    const stack = state.stacks.find((s) => s.id === stackId);
    const entry = { id: uid('pay_'), type, amount, stackId, stackTitle: stack?.title || '', note, time: Date.now() };
    pushHistory();
    setState((prev) => prev ? ({
      ...prev, payments: [entry, ...prev.payments],
      stacks: stackId ? prev.stacks.map((s) => s.id === stackId ? applyPayment(s, type, amount, entry.time) : s) : prev.stacks,
    }) : prev);
    syncErpPayment(entry);
  }

  function markPaid(stack) {
    if (!stack) return;
    const current = stateRef.current?.stacks.find((s) => s.id === stack.id);
    if (!current) return;
    const amount = outstanding(current);
    if (!amount) return notify('该订单没有待收金额', 'warn');
    registerPayment({ type: 'payment', amount, stackId: stack.id, note: '订单收款' });
    notify(`已收款 ${money(amount)}`, 'success');
  }

  function savePayment(entry) {
    registerPayment(entry);
    setDialog(null);
    setPaymentInitial(null);
    notify('收款记录已登记', 'success');
  }

  function switchScope(next) {
    setScope(next);
    setSelectedStackId(null);
    setSearch('');
    setDeliveryFilter('');
    setRange('all');
    setFilter('all');
  }

  function requestCloseAll() {
    const plan = planCloseAll(state);
    const total = plan.active.length;
    if (!total || closedBatch || printing || submitting.current) return;
    const drafts = total - plan.archive.size;
    setConfirmState({
      title: '清空工作台上的 ' + total + ' 个堆叠？',
      message: (visibleStacks.length < total ? '包括筛选隐藏的 ' + (total - visibleStacks.length) + ' 个堆叠。' : '') +
        '删除 ' + drafts + ' 个本地草稿，归档 ' + plan.archive.size + ' 个手机来单或已有打印、账款记录的订单。原文件和已有归档不变。可在 8 秒内撤回。',
      danger: true,
      confirmText: '清空工作台',
      onConfirm: () => {
        const current = stateRef.current;
        const unchanged = new Set(current.stacks);
        if (submitting.current || plan.active.some((s) => !unchanged.has(s))) {
          notify('堆叠内容已变化或正在打印，请重新确认', 'warn');
          return;
        }
        const batch = { ...plan, time: Date.now() };
        // 普通撤销会替换整份订单快照，不能跨越批量清空边界。
        historyRef.current = { undo: [], redo: [] };
        setState((prev) => ({ ...prev, stacks: closeAll(prev.stacks, batch) }));
        setClosedBatch(batch);
        switchScope('active');
      },
    });
  }

  function undoBatch() {
    if (!closedBatch || submitting.current) return;
    historyRef.current = { undo: [], redo: [] };
    setState((prev) => ({ ...prev, stacks: undoCloseAll(prev.stacks, closedBatch) }));
    setClosedBatch(null);
    switchScope('active');
    notify('已撤回清空操作');
  }

  useEffect(() => {
    if (scope === 'active' && selectedStackId) {
      document.querySelector('.stack-grid .stack-card.active')?.scrollIntoView({ block: 'nearest' });
    }
  }, [scope, selectedStackId]);

  function showActive(id) {
    switchScope('active');
    setSelectedStackId(id);
  }

  function restoreStack(id) {
    pushHistory();
    const time = Date.now();
    setState((prev) => ({ ...prev, stacks: restoreOrder(prev.stacks, id, time) }));
    setDetailId(null);
    showActive(id);
    notify('已恢复到工作台');
  }

  function archiveStack(id, withLabel = false) {
    const stack = state.stacks.find((s) => s.id === id);
    if (!stack) return;
    pushHistory();
    if (selectedStackId === id) setSelectedStackId(null);
    const cleanup = !!stack.cleanupPrinted;
    const nextFiles = cleanup ? (stack.files || []).filter((f) => !Number(f.printed)) : stack.files;
    setState((prev) => prev ? ({
      ...prev,
      stacks: prev.stacks.map((s) => s.id === id ? ({ ...s, archived: true, files: nextFiles, updatedAt: Date.now() }) : s),
    }) : prev);
    setDetailId(null);
    notify(cleanup ? '堆叠已归档，已清理打印完成的文件记录' : (withLabel ? '堆叠已关闭，正在打印标签…' : '堆叠已归档'));
    if (withLabel && !stack.labelIssued) showTicket(stack);
  }

  function closeSelected(withLabel) {
    if (!selectedStack) return;
    archiveStack(selectedStack.id, withLabel);
  }

  function requestDelete(stack) {
    setConfirmState({
      title: '删除堆叠？',
      message: `将从列表移除「${stack.title}」及其 ${stack.files?.length || 0} 个文件记录。原文件不会被删除，可 Ctrl+Z 撤销。`,
      danger: true,
      confirmText: '删除堆叠',
      onConfirm: () => {
        pushHistory();
        setState((prev) => prev ? ({ ...prev, stacks: prev.stacks.filter((s) => s.id !== stack.id) }) : prev);
        if (selectedStackId === stack.id) setSelectedStackId(null);
        if (detailId === stack.id) setDetailId(null);
        notify('堆叠已删除，原文件仍保留');
      },
    });
  }

  function printSelectedStack() {
    if (!selectedStack) return notify('请先选择一个堆叠', 'warn');
    if (!selectedStack.files?.length) return notify('这个堆叠还没有文件', 'warn');
    const item = rateFor(selectedStack);
    printFiles(selectedStack.files, item, { copies: 1, skipBlank: selectedStack.skipBlank }, selectedStack);
  }

  function onContextMenu(e, id) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedStackId(id);
    const w = 210;
    const h = 292;
    setCtx({ x: Math.min(e.clientX, window.innerWidth - w - 8), y: Math.min(e.clientY, window.innerHeight - h - 8), stackId: id });
  }

  function contextAction(action, stack) {
    if (action === 'member') {
      setCustomerPrompt({ stackId: stack.id });
    } else if (action === 'orders') {
      setDialog('stats');
    } else if (action === 'label') {
      showTicket(stack);
    } else if (action === 'print') {
      const item = rateFor(stack);
      printFiles(stack.files, item, { copies: 1, skipBlank: stack.skipBlank }, stack);
    } else if (action === 'paid') {
      markPaid(stack);
    } else if (action === 'archive') {
      if (stack.archived) restoreStack(stack.id);
      else archiveStack(stack.id, false);
    } else if (action === 'delete') {
      requestDelete(stack);
    }
  }

  async function handleQuickDrop(fileList, item) {
    const paths = Array.from(fileList || []).map((f) => window.cloudPrint.getPathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const infos = await window.cloudPrint.statFiles(paths);
    if (!infos.length) return notify('不支持的文件格式', 'error');
    printFiles(infos, item, { copies: state.quick.copies || 1, skipBlank: false }, null);
  }

  function updateQuick(patch) {
    setState((prev) => prev ? ({ ...prev, quick: { ...prev.quick, ...patch } }) : prev);
  }

  function openRecover() {
    setPaymentInitial({ type: 'charge', amount: '', stackId: '', note: '' });
    setDialog('payment');
  }

  // 数量和列表必须共享同一份范围、时间与关键词筛选结果。
  const scopedStacks = useMemo(() => {
    const now = Date.now();
    return (state?.stacks || []).filter((s) => {
      if (scope === 'active' && s.archived) return false;
      if (scope === 'archived' && !s.archived) return false;
      if (RANGE_MS[range] && now - (s.updatedAt || s.createdAt) > RANGE_MS[range]) return false;
      if (range === 'today') {
        const d = new Date(s.updatedAt || s.createdAt); d.setHours(0, 0, 0, 0);
        if (d.getTime() !== new Date().setHours(0, 0, 0, 0)) return false;
      }
      return matchesDelivery(s.delivery,deliveryFilter) && matchesSearch(s, search);
    });
  }, [state?.stacks, scope, range, search, deliveryFilter]);

  const countByStatus = useMemo(() => {
    const counts = { partial:0, all: scopedStacks.length, unprinted: 0, printed: 0, unpaid: 0, paid: 0 };
    for (const s of scopedStacks) {
      const status = stackPrintState(s);
      if (status !== 'empty') counts[status]++;
      const payment = stackPayState(s);
      if (payment !== 'none') counts[payment]++;
    }
    return counts;
  }, [scopedStacks]);

  const visibleStacks = useMemo(() => {
    const list = scopedStacks.filter((s) => {
      if (['unprinted','partial','printed'].includes(filter) && stackPrintState(s)!==filter) return false;
      if (filter === 'unpaid' && stackPayState(s) !== 'unpaid') return false;
      if (filter === 'paid' && stackPayState(s) !== 'paid') return false;
      return true;
    });
    list.sort((a, b) => {
      if (sort === 'size') return stackSize(b) - stackSize(a);
      return (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt);
    });
    return list;
  }, [scopedStacks, filter, sort]);
  // 过滤或自动归档后，快捷键和空白区拖放不能继续操作隐藏的订单。
  const selectedStack = scope === 'active' && visibleStacks.find((s) => s.id === selectedStackId && !s.archived);

  if (boot.loading) {
    return (
      <div className="app-boot">
        <Logo size={76} />
        <h1>墨印</h1>
        <p>正在准备打印工作台…</p>
        <Spinner size={20} />
      </div>
    );
  }
  if (boot.error || !state) {
    return (
      <div className="app-boot error">
        <h1>启动失败</h1>
        <strong className="error-version">墨印 v{APP_VERSION}</strong>
        <p>{boot.error || '无法读取本机配置'}</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>重试</button>
      </div>
    );
  }

  const archivedPrinted = scope==='active' && filter==='printed' ? state.stacks.filter(s=>s.archived && stackPrintState(s)==='printed').length : 0;
  const hasFilters = !!deliveryFilter || !!search || filter !== 'all' || range !== 'all';
  const activeCount = state.stacks.filter((s) => !s.archived).length;
  const quick = state.quick;
  const itemForCard = (stack) => rateFor(stack);

  return (
    <div className="app-shell" style={appearanceStyle}>
      <TitleBar version={boot.version} alwaysOnTop={state.settings.alwaysOnTop}
        onToggleAlwaysOnTop={(v) => updateSettings({ alwaysOnTop: v })} />
      <Sidebar activeCount={activeCount} scope={scope} setScope={switchScope}
        watchDir={watchDirs.join('\n')} watchActive={!!watchDirs.length && !state.settings.watchPaused}
        watchLabel={watchDirs.length && !state.settings.watchPaused ? (watchDirs.some(d=>watchStatus[d] && watchStatus[d]!=='监听中') ? '监听异常' : watchDirs.every(d=>watchStatus[d]) ? '监听中 · '+watchDirs.length : '监听准备中') : ''}
        onCustomers={()=>setCustomerPrompt({manage:true})} onPickDirectory={()=>{setSettingsAnchor('watch'); setDialog('settings')}} onPrinters={()=>{loadPrinters();setDialog('printers')}} onOpenLabel={() => setDialog('label')}
        onOpenStats={() => setDialog('stats')} onOpenQueue={() => setQueueOpen(true)} onOpenRecover={openRecover}
        onSettings={() => setDialog('settings')} onAbout={() => setDialog('about')}
        onFeedback={() => window.cloudPrint.openExternal(GITHUB_ISSUES_URL)} />

      <main className="main-content">
        <Header listView={!!state.settings.stackListView} onViewChange={(stackListView) => updateSettings({ stackListView })} scope={scope} search={search} setSearch={setSearch}
          onOpenReceive={() => setDialog('receive')} receiveRunning={receive.running}
          onNewStack={() => setDialog('newStack')} quickOpen={quickOpen} quickDetached={quickDetached}
          onToggleQuick={() => {
            if (quickDetached) window.cloudPrint.closeQuickWindow();
            else setQuickOpen((v) => !v);
          }} />
        <div className="workspace">
          <section
            className="stacks-area"
            aria-label="文件堆叠列表"
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
            onDrop={async (e) => {
              e.preventDefault();
              const fileList = e.dataTransfer.files;
              if (!fileList?.length) return;
              const paths = Array.from(fileList).map((f) => window.cloudPrint.getPathForFile(f)).filter(Boolean);
              if (!paths.length) return;
              await addPaths(paths, selectedStack?.id || null);
            }}
          >
            {scope !== 'active' && (
              <div className="record-scope">
                <div role="group" aria-label="订单范围">
                  <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>全部订单</button>
                  <button aria-pressed={scope === 'archived'} onClick={() => setScope('archived')}><Archive size={14} />仅已归档</button>
                </div>
                <span>归档只移出工作台，收款状态不变</span>
              </div>
            )}
            <Toolbar deliveryFilter={deliveryFilter} setDeliveryFilter={setDeliveryFilter}
              areas={[...new Set(state.stacks.filter(s=>scope!=='active'||!s.archived).map(s=>s.delivery?.area).filter(Boolean))]}
              filter={filter} setFilter={setFilter} countByStatus={countByStatus} sort={sort} setSort={setSort}
              range={range} setRange={setRange} />

            {scope !== 'active' && visibleStacks.length ? (
              <OrderList onLocate={showActive} stacks={visibleStacks} onOpen={setDetailId} onRestore={restoreStack}
                onPaid={markPaid} onContextMenu={onContextMenu} />
            ) : visibleStacks.length ? (
              <div className={state.settings.stackListView ? 'stack-grid stack-list' : 'stack-grid'}>
                {visibleStacks.map((stack) => (
                  <StackCard
                    key={stack.id}
                    stack={stack}
                    {...schemeProps(stack)}
                    onPhonePrint={()=>printPlanned(stack,stack.files,itemForCard(stack))}
                    active={stack.id === selectedStackId}
                    item={itemForCard(stack)}
                    onDelivery={()=>setCustomerPrompt({stackId:stack.id,order:true})}
                    onCustomer={() => setCustomerPrompt({ stackId: stack.id })}
                    onPaid={markPaid} onArchive={stack.archived ? restoreStack : archiveStack}
                    onSelect={setSelectedStackId}
                    onOpen={setDetailId}
                    duplicate={state.settings.duplicateHighlight && duplicates.hints.get(stack.id)}
                    onContextMenu={onContextMenu}
                    onDropFiles={(files, id) => {
                      const paths = Array.from(files).map((f) => window.cloudPrint.getPathForFile(f)).filter(Boolean);
                      addPaths(paths, id);
                    }}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={search ? SearchX : Layers}
                title={hasFilters ? '当前条件下没有订单' : scope === 'active' ? '工作台暂无堆叠' : scope === 'archived' ? '还没有归档订单' : '还没有订单'}
                description={hasFilters ? '清空搜索和筛选，查看当前范围的所有订单。' : scope === 'active' ? '新建堆叠，或直接将 PDF、图片拖入工作台。' : '在工作台处理订单，归档后仍可在这里查询。'}
                action={hasFilters
                  ? <Button variant="ghost" onClick={() => { setSearch(''); setDeliveryFilter(''); setRange('all'); setFilter('all'); }}>清除筛选</Button>
                  : scope !== 'active' ? <Button variant="ghost" onClick={() => switchScope('active')}>返回工作台</Button>
                  : <Button variant="primary" size="sm" icon={ArrowUpFromLine} onClick={() => setDialog('newStack')}>新建堆叠</Button>}
              />
            )}

            <div className="workbench-info">
              {archivedPrinted>0 && <button className="tool-chip archived-printed" onClick={()=>{switchScope('archived');setFilter('printed')}}>查看全部已归档打印单（{archivedPrinted}）</button>}
              <span>{visibleStacks.length} 个{scope === 'active' ? '堆叠' : '订单'}</span>
              {scope === 'active' ? (
                <button className="clear-workbench" disabled={!activeCount || !!closedBatch || !!printing} onClick={requestCloseAll}>
                  <ListX size={15} />清空工作台（{activeCount}）
                </button>
              ) : <span>点击查看详情 · 定位或恢复到工作台</span>}
            </div>
          </section>

          {quickOpen && !quickDetached ? (
            <QuickPanel
              slots={state.slots} items={quickItems} activeScheme={activeScheme} quick={quick}
              printers={printers} onDropFiles={handleQuickDrop}
              onDropStack={(stackId, item) => {
                const stack = state.stacks.find((x) => x.id === stackId);
                if (!stack?.files?.length) return notify('这个堆叠还没有文件', 'warn');
                printFiles(stack.files, item, { copies: state.quick.copies || 1, skipBlank: !!stack.skipBlank }, stack);
              }}
              onPrintLabel={() => state.quick.count ? setDialog('quickLabel') : notify('请先完成快捷打印','warn')}
              onOpenWindow={() => { window.cloudPrint.openQuickWindow(); setQuickOpen(false); }}
              onCustomer={() => setCustomerPrompt({ quick: true })}
              onClear={() => updateQuick(clearedQuick(quick))}
              onCopies={(n) => updateQuick({ copies: n })}
              onOpenSettings={() => requireUnlock(()=>setDialog('print'))}
              onReorder={(from, to) => setState((prev) => {
                if (!prev) return prev;
                const slots = (prev.slots || []).slice();
                if (from < 0 || to < 0 || from >= slots.length || to >= slots.length) return prev;
                const [id] = slots.splice(from, 1);
                slots.splice(to, 0, id);
                return { ...prev, slots };
              })}
            />
          ) : null}
        </div>
      </main>


      {detailStack ? (
        <StackDetail
          key={detailStack.id} duplicates={detailDuplicates} hashes={hashes}
          stack={detailStack} {...schemeProps(detailStack)} items={ratesFor(detailStack)} printers={printers} settings={state.settings}
          onClose={() => setDetailId(null)}
          onPrint={(files, item, opts) => printFiles(files, item, { ...opts, reviewed: true }, detailStack)}
          onPrintLabel={showTicket} onFileConfig={patchFile}
          onPlan={(files,item,range)=>printPlanned(detailStack,files,item,range)}
          onUpdateStack={patchStack}
          onUpdateItem={(id,patch)=>patchSchemeItem(id,patch,schemeFor(detailStack).id)}
          onReveal={(p) => p && window.cloudPrint.revealFile(p)}
          onRemoveFile={removeFile}
          onAddFiles={async (id) => {
            const paths = await window.cloudPrint.pickFiles();
            if (paths?.length) addPaths(paths, id);
          }}
          onArchive={detailStack.archived ? restoreStack : archiveStack}
          onDelivery={()=>setCustomerPrompt({stackId:detailStack.id,order:true})}
          onCustomer={() => setCustomerPrompt({ stackId: detailStack.id })}
          onOpenQueue={() => setQueueOpen(true)}
          onOpenPreferences={(name,target)=>openPrinterPreferences(name,target,schemeFor(detailStack).id)}
          onDropPaths={(paths, id) => addPaths(paths, id)}
          onReorderItems={(a,b)=>reorderSchemeItems(a,b,schemeFor(detailStack).id)} onReorderFiles={reorderStackFiles}
          onMarkPaid={markPaid}
          onOpenImposition={(selectedFiles, mode) => setImposition({
            files: (selectedFiles || detailStack.files || []).filter(f=>f.role!=='cover'),
            mode,
            stackId: detailStack.id,
            schemeId:schemeFor(detailStack)?.id, itemId: rateFor(detailStack)?.id,
          })}
          notify={notify}
        />
      ) : null}

      {imposition ? (
        <ImpositionDialog
          open
          files={imposition.files}
          item={rateFor(imposition)}
          dpi={state.settings.pdfDpi || 300}
          initialMode={imposition.mode}
          onClose={() => setImposition(null)}
          onCreate={async (job,paper)=>{
            const file=await window.cloudPrint.createLayout(job);
            const items=ratesFor(imposition);
            const current=items.find(i=>i.id===imposition.itemId);
            const candidates=items.filter(i=>i.paper===paper&&i.duplex==='simplex');
            const compatible=candidates.filter(i=>validateItem(i,printers).ok);
            const preferred=compatible.find(i=>i.color===current?.color)||compatible[0]||candidates[0];
            setImposition(null);
            createStackWithFiles([file],'manual',{title:job.label+' · '+job.pages+'页',schemeId:imposition.schemeId,itemId:preferred?.id});
            notify(compatible.length?'已生成独立 PDF，原文件已保留':'已生成 PDF，请先配置 '+paper+' 单面档位','info');
          }}
          onPrint={printSheets}
          notify={notify}
        />
      ) : null}

      <PrintSettings
        open={dialog === 'print' && !priceLocked} state={state} items={items} printers={printers}
        onClose={() => setDialog(null)}
        priceUnlocked={!priceLocked} onRequireUnlock={requireUnlock}
        onUpdateItem={patchSchemeItem} onAddItem={addSchemeItem} onDeleteItem={deleteSchemeItem}
        onDuplicateItem={duplicateSchemeItem} onRenameScheme={renameScheme}
        onNewScheme={newScheme} onDeleteScheme={deleteScheme} onSwitchScheme={switchScheme}
        onImport={importConfig} onOpenPreferences={openPrinterPreferences} onUpdateSettings={updateSettings} notify={notify}
      />

      <LabelSettings key={dialog==='ticket'?ticket?.id:dialog==='quickLabel'?'quick':'settings'} areas={state.settings.deliveryAreas} items={dialog==='ticket'?ratesFor(ticket):items}
        open={['label','ticket','quickLabel'].includes(dialog)} settings={state.settings} printers={printers}
        target={dialog==='quickLabel'?quickTicket(state.quick):dialog==='ticket'?ticket:null} busy={labelBusy}
        onSubmit={stack=>printLabel(stack)}
        onDelivery={delivery=>{if(dialog==='ticket' && ticket){setTicket({...ticket,delivery});patchStack(ticket.id,{delivery})}else updateQuick({delivery})}}
        onClose={() => {setDialog(null);setTicket(null)}} onChange={updateSettings}
        onPrintTest={() => printLabel(null, { test: true })} onOpenPreferences={openPrinterPreferences}
      />

      {dialog==='printers' && <PrinterManager raw={rawPrinters} config={initialSetup.current?undefined:listConfig} first={initialSetup.current}
        refresh={loadPrinters} onClose={()=>{initialSetup.current=false;setDialog(null)}}
        onSave={(config,match)=>{
          initialSetup.current=false;
          pendingDeviceSave.current=config;
          setState(prev=>saveDevices(prev,rawPrinters,config,match));
        }}/>}
      <AppSettings
        open={dialog === 'settings'} schemes={state.schemes} settings={state.settings} receive={receive}
        initialAnchor={settingsAnchor || 'price'}
        priceUnlocked={priceUnlocked} security={security}
        onOpenSecurity={() => setGate({ mode: 'manage' })}
        onRequireUnlock={requireUnlock}
        onOpenPrintSettings={() => {
          setDialog('print');
        }}
        onClose={() => { setDialog(null); setSettingsAnchor(null); }} onChange={updateSettings}
        onPickDir={pickDirectory} onAddWatchDirs={addWatchDirs} watchDirs={watchDirs} watchStatus={watchStatus}
        onPickReceiveDir={pickReceiveDirectory}
        onOpenReceive={() => setDialog('receive')} onOpenLabel={() => setDialog('label')}
        notify={notify}
      />

      {gate&&<PasswordGate
        open
        mode={gate?.mode || 'unlock'}
        security={security}
        allowSkip={gate?.mode === 'setup'}
        onClose={closeGate}
        onUnlock={() => {
          if(gate.mode!=='switch')setPriceUnlocked(true);
          const action = pendingActionRef.current;
          pendingActionRef.current = null;
          action?.();
        }}
        onSave={saveSecurity}
      />}

      <UpdateDialog
        info={updateInfo}
        onClose={() => setUpdateInfo(null)}
        onSkipVersion={() => { updateSettings({ updateSkipVersion: updateInfo?.latest || '' }); setUpdateInfo(null); }}
        onDisable={() => { updateSettings({ updateCheck: false }); setUpdateInfo(null); }}
        onOpenRelease={() => { if (updateInfo?.url) window.cloudPrint.openExternal(updateInfo.url); setUpdateInfo(null); }}
      />

      <AmountStats
        open={dialog === 'stats'} state={state} items={items}
        onClose={() => setDialog(null)} onMarkPaid={markPaid}
        onAddPayment={() => { setDialog('payment'); setPaymentInitial({ type: 'charge', amount: '', stackId: '', note: '' }); }}
      />

      <NewStackDialog
        open={dialog === 'newStack'} defaultName={availableTitle(state.stacks)}
        defaultLocation={defaultLocation || ''}
        onClose={() => setDialog(null)} onCreate={createFolderStack}
        onPickLocation={async () => {
          const dir = await window.cloudPrint.pickFolder({ defaultPath: boot.paths?.documents });
          if (dir) setDefaultLocation(dir);
          return dir;
        }}
      />

      <ReceiveDialog
        open={dialog === 'receive'} receive={receive} settings={state.settings}
        onClose={() => setDialog(null)} onRefresh={() => refreshReceive(state.settings.receivePort)}
        onToggle={(v) => updateSettings({ receiveEnabled: v })} onOpenSettings={() => { setSettingsAnchor('receive'); setDialog('settings'); }}
        notify={notify}
      />

      <PaymentDialog
        open={dialog === 'payment'} stacks={state.stacks.filter((s) => !s.archived || s.printedAt)}
        initial={paymentInitial || {}} onClose={() => { setDialog(null); setPaymentInitial(null); }}
        onSave={savePayment}
      />

      <AboutDialog open={dialog === 'about'} onClose={() => setDialog(null)} version={boot.version} />

      {customerPrompt && (!customerPrompt.stackId || state.stacks.some(s=>s.id===customerPrompt.stackId && !s.archived)) && (
        <CustomerDialog customers={state.customers || []} manage={customerPrompt.manage} order={customerPrompt.order}
          areas={state.settings.deliveryAreas} onAreas={deliveryAreas=>updateSettings({deliveryAreas})}
          current={customerPrompt.quick ? quick : state.stacks.find((s) => s.id === customerPrompt.stackId)}
          autoPayment={!customerPrompt.manage && !customerPrompt.quick && state.settings.autoPayment}
          onClose={() => setCustomerPrompt(null)}
          onChange={(change) => {
            if (change.selection && !customerPrompt.quick) pushHistory();
            applyCustomerChange(customerPrompt, change);
            if (change.selection) setCustomerPrompt(null);
          }} />
      )}

      {queueOpen ? <div className="queue-backdrop" onClick={() => setQueueOpen(false)} /> : null}
      <PrintQueue open={queueOpen} tasks={state.tasks || []} onClose={() => setQueueOpen(false)} onRefresh={loadPrinters} />

      {ctx ? (
        <StackContextMenu
          x={ctx.x} y={ctx.y} stack={state.stacks.find((s) => s.id === ctx.stackId)}
          onClose={() => setCtx(null)} onAction={contextAction}
        />
      ) : null}

      {confirmState ? (
        <Modal open onClose={() => setConfirmState(null)} title={confirmState.title} size="sm"
          footer={(
            <>
              <Button variant="ghost" onClick={() => setConfirmState(null)}>取消</Button>
              <Button variant={confirmState.danger ? 'danger' : 'primary'} onClick={() => { confirmState.onConfirm?.(); setConfirmState(null); }}>{confirmState.confirmText || '确认'}</Button>
            </>
          )}
        >
          <p className="confirm-message">{confirmState.message}</p>
        </Modal>
      ) : null}

      <ManualTurn turnPaper={turnPaper} setTurnPaper={setTurnPaper}/>
      {printing && !turnPaper ? (
        <div className="print-overlay">
          <div className="print-progress-card">
            <div className="print-progress-head">
              <span className={`print-spinner ${printing.stage === 'done' ? 'done' : ''}`}>{printing.stage === 'done' ? '✓' : <Spinner size={22} />}</span>
              <div>
                <h3>{printing.title || '正在打印'}</h3>
                <p>{printing.detail || printing.name || '请稍候…'}</p>
              </div>
              {printing.stage !== 'done' ? <span className="print-percent">{Math.round(printing.percent || 0)}%</span> : null}
            </div>
            <div className="print-progress-bar"><i style={{ width: `${Math.max(3, printing.percent || 0)}%` }} /></div>
            <div className="print-progress-foot">
              <span>{printing.printer ? `打印机：${printing.printer}` : '正在读取打印机…'}</span>
              <span>{printing.stage === 'render' ? '渲染页面' : printing.stage === 'spooling' ? '提交系统队列' : printing.stage === 'done' ? '完成' : '准备中'}</span>
            </div>
          </div>
        </div>
      ) : null}

      {closedBatch && !gate && (
        <div className="batch-undo" role="status">
          已关闭 {closedBatch.active.length} 个堆叠
          <button onClick={undoBatch} disabled={!!printing}><Undo2 size={14} />撤回</button>
        </div>
      )}
      <ToastStack toasts={toasts} onDismiss={(id) => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        const t = toastTimers.current.get(id);
        if (t) clearTimeout(t);
      }} />
    </div>
  );
}
