import { storePrinters, resolveDevices } from './lib/devices.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, X, Printer, Smartphone, Pin } from 'lucide-react';
import { activeAccent, themeStyle } from './lib/appearance.js';
import { CustomerDialog } from './components/CustomerDialog.jsx';
import { clearedQuick } from './lib/workbench.js';
import { QuickPanel } from './components/QuickPanel.jsx';
import { Logo } from './components/Logo.jsx';
import { ToastStack, Spinner } from './components/ui.jsx';
import { preparePrint, executePrint, shouldMergePrint } from './lib/print.js';
import { money, uid } from './lib/format.js';
import { printCost, runBatches } from './lib/printRun.js';
import { withVirtualPrinter } from './lib/virtualPrinter.js';
import { ManualTurn, sendManual } from './components/ManualTurn.jsx';
import { manualMode, validateItem } from './lib/printerCaps.js';
import { rowFor } from './lib/orderSheet.js';

export function QuickApp() {
  const [areas,setAreas]=useState([]);
  const [customers, setCustomers] = useState([]);
  const [choosing, setChoosing] = useState(false);
  const [accent, setAccent] = useState(null);
  const [data, setData] = useState(null);
  const [items, setItems] = useState([]);
  const [printers, setPrinters] = useState([]);
  const [quick, setQuick] = useState({ customer: '散客', amount: 0, copies: 1, count: 0, items: [] });
  const [turnPaper,setTurnPaper]=useState(null);
  const [printing, setPrinting] = useState(null);
  const [pinned, setPinned] = useState(false);
  const [toasts, setToasts] = useState([]);
  const stateRef = useRef(null);
  const submitting = useRef(false);

  const notify = useCallback((message, type = 'info') => {
    const id = uid('t_');
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), type==='error'?12000:3200);
  }, []);

  useEffect(() => {
    const off = window.cloudPrint.onQuickSnapshot(({ quick: snapshot, customers: list, areas:districts, accent: color,devices,schemes,activeId }) => {
      if(devices)setPrinters(devices);
      const scheme=schemes?.find(s=>s.id===activeId);
      if(scheme)setItems(prev=>{
        // 刷新设备信息时保留独立窗口内已经拖动的顺序。
        const next=scheme.items.slice(0,12);
        const ordered=prev.map(i=>next.find(n=>n.id===i.id)).filter(Boolean);
        return [...ordered,...next.filter(n=>!ordered.includes(n))];
      });
      setAccent(color);
      setQuick((prev) => ({ ...snapshot, copies: prev.copies }));
      setCustomers(list || []);setAreas(districts||[]);
    });
    (async () => {
      try {
        const boot = await window.cloudPrint.init();
        setData(boot);
        setAccent(activeAccent(boot.state.settings));
        stateRef.current = boot.state;
        setQuick(boot.state.quick || quick);
        setCustomers(boot.state.customers || []);setAreas(boot.state.settings.deliveryAreas||[]);
        setPinned(!!boot.state.settings?.quickAlwaysOnTop);
        const scheme = boot.state.schemes.find((s) => s.id === boot.state.activeSchemeId) || boot.state.schemes[0];
        setItems(scheme.items.slice(0, 12));
        const raw=withVirtualPrinter(await window.cloudPrint.listPrinters());
        setPrinters(storePrinters(raw,resolveDevices(raw,boot.state)));
        window.cloudPrint.notifyQuickReady();
      } catch (err) {
        notify(err.message || '启动失败', 'error');
      }
    })();
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function drop(files, item) {
    const paths = Array.from(files || []).map((f) => window.cloudPrint.getPathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const infos = await window.cloudPrint.statFiles(paths);
    if (!infos.length) return notify('不支持的文件格式', 'error');
    await print(infos, item);
  }

  async function print(files, item) {
    if (printing || submitting.current) return notify('已有任务正在提交，请稍后重试', 'warn');
    const check = validateItem(item, printers);
    if (!check.ok) return notify(check.error, 'error');
    if(!item.printer&&check.printer.managed)item={...item,printer:check.printer.name};
    submitting.current = true;
    const copies = Math.max(1, Math.min(99, Math.floor(Number(quick.copies)) || 1));
    const jobId = uid('t_');
    setPrinting({ jobId, percent: 2, stage: 'render', title: '正在准备打印', detail: `${files.length} 个文件 · ${copies} 份` });
    try {
      const batches = shouldMergePrint(files) ? [files] : files.map((f) => [f]);
      const run = await runBatches(batches, (batch) => preparePrint(batch, item, {
        copies, pdfAsImage: stateRef.current.settings.pdfAsImage, dpi: stateRef.current.settings.pdfDpi || 300,
        onProgress: (p) => setPrinting((prev) => prev?.jobId === jobId ? ({ ...prev, ...p }) : prev),
      }), (prepared, i) => {
        setPrinting({ percent: 82, stage: 'spooling', title: `正在发送 ${i + 1}/${batches.length}` });
        const job={
          ...prepared, item, copies, simulate: stateRef.current.settings.simulatePrint, jobId,
          label: prepared.files.length === 1 ? prepared.files[0].name.replace(/\.[^.]+$/, '') : '',
        };
        return manualMode(item)?sendManual(job,setTurnPaper,check.printer.displayName||item.printer,i+1,batches.length):executePrint(job);
      });
      if (run.message) notify(run.message, run.error ? 'error' : 'warn');
      if (run.paths.length) notify('已保存检查 PDF ' + run.paths.length + ' 个，未计费', 'success');
      if (!run.sent.length || run.result.virtual) { setPrinting(null); return; }
      const { amount } = printCost(run.pages, item, copies);
      const added = run.sent.map((f) => ({ name:f.name,pages:f.printedPages * copies,lastTicket:rowFor(f,item,copies,f.printedPages),printer:run.result.printer }));
      setQuick((prev) => ({
        ...prev, amount: Math.round((prev.amount + amount) * 100) / 100,
        count: prev.count + added.length, items: [...(prev.items || []), ...added],
      }));
      await window.cloudPrint.notifyQuickPrinted({ amount, count: added.length, items: added });
      if (run.remaining) { setPrinting(null); return; }
      notify(`已提交 ${run.totalPages * copies} 页 · ${money(amount)}`, 'success');
      setPrinting({ percent: 100, stage: 'done', title: '打印任务已提交', detail: '可在主窗口继续收款或打印标签' });
      setTimeout(() => setPrinting(null), 900);
    } catch (err) {
      notify(err.message || '打印失败', 'error');
      setPrinting(null);
    } finally { submitting.current = false; }
  }

  async function printLabel() {
    if (!quick.amount && !quick.count) return notify('当前没有可打印的快捷订单', 'warn');
    window.cloudPrint.requestQuickLabel();
  }

  if (!data) {
    return <div className="app-boot"><Logo size={64} /><h1>快捷打印</h1><Spinner /></div>;
  }

  return (
    <div className="quick-window" style={themeStyle(accent)}>
      <div className="titlebar quick-titlebar" onDoubleClick={() => {}}>
        <div className="titlebar-brand"><Logo size={18} /><span>快捷打印</span><span className="titlebar-ver">独立窗口</span></div>
        <div className="titlebar-actions">
          <button
            type="button"
            className={`pin-btn ${pinned ? 'on' : ''}`}
            aria-pressed={pinned}
            aria-label="窗口置顶"
            title={pinned ? '取消置顶' : '窗口置顶'}
            onClick={async () => {
              const next = !pinned;
              setPinned(next);
              await window.cloudPrint.setQuickAlwaysOnTop?.(next);
            }}
          >
            <Pin size={14} />
          </button>
          <button type="button" aria-label="最小化" onClick={() => window.cloudPrint.minimizeQuickWindow()}><Minus size={15} /></button>
          <button type="button" className="close" aria-label="关闭" onClick={() => window.cloudPrint.closeQuickWindow()}><X size={16} /></button>
        </div>
      </div>
      <div className="quick-window-head">
        <div><h2>快捷打印</h2><p>拖入文件到档位，立即按配置打印</p></div>
        <div className="quick-window-status"><Smartphone size={14} /> 与主窗口同步累计金额</div>
      </div>
      <QuickPanel
        slots={items.map((i) => i.id)} items={items} compact quick={quick} printers={printers}
        onDropFiles={drop}
        onPrintLabel={printLabel}
        onOpenWindow={() => {}}
        onCustomer={() => setChoosing(true)}
        onClear={() => { setQuick(clearedQuick); window.cloudPrint.notifyQuickCleared(); }}
        onCopies={(n) => setQuick((prev) => ({ ...prev, copies: n }))}
        onOpenSettings={() => notify('请在主窗口修改打印配置', 'info')}
        onReorder={(from, to) => setItems((prev) => {
          if (from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
          const next = prev.slice();
          const [moved] = next.splice(from, 1);
          next.splice(to, 0, moved);
          return next;
        })}
      />
      {choosing && <CustomerDialog areas={areas} current={quick} customers={customers} onClose={() => setChoosing(false)}
        onChange={(change) => {
          window.cloudPrint.notifyQuickCustomer(change);
          if (change.selection) {
            setQuick((prev) => ({ ...prev, ...change.selection }));
            setChoosing(false);
          }
        }} />}
      <ManualTurn turnPaper={turnPaper} setTurnPaper={setTurnPaper}/>
      {printing && !turnPaper ? (
        <div className="print-overlay">
          <div className="print-progress-card">
            <div className="print-progress-head">
              <span className={`print-spinner ${printing.stage === 'done' ? 'done' : ''}`}>{printing.stage === 'done' ? '✓' : <Spinner size={22} />}</span>
              <div><h3>{printing.title}</h3><p>{printing.detail || '请稍候…'}</p></div>
              <span className="print-percent">{Math.round(printing.percent || 0)}%</span>
            </div>
            <div className="print-progress-bar"><i style={{ width: `${Math.max(3, printing.percent || 0)}%` }} /></div>
          </div>
        </div>
      ) : null}
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  );
}
