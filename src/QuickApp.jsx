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
import { validateItem } from './lib/printerCaps.js';
import { labelDataForStack, labelPageHtml, makeQr } from './lib/label.js';

export function QuickApp() {
  const [customers, setCustomers] = useState([]);
  const [choosing, setChoosing] = useState(false);
  const [accent, setAccent] = useState(null);
  const [data, setData] = useState(null);
  const [items, setItems] = useState([]);
  const [printers, setPrinters] = useState([]);
  const [quick, setQuick] = useState({ customer: '散客', amount: 0, copies: 1, count: 0, items: [] });
  const [printing, setPrinting] = useState(null);
  const [pinned, setPinned] = useState(false);
  const [toasts, setToasts] = useState([]);
  const stateRef = useRef(null);
  const submitting = useRef(false);

  const notify = useCallback((message, type = 'info') => {
    const id = uid('t_');
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3200);
  }, []);

  useEffect(() => {
    const off = window.cloudPrint.onQuickSnapshot(({ quick: snapshot, customers: list, accent: color }) => {
      setAccent(color);
      setQuick((prev) => ({ ...snapshot, copies: prev.copies }));
      setCustomers(list || []);
    });
    (async () => {
      try {
        const boot = await window.cloudPrint.init();
        setData(boot);
        setAccent(activeAccent(boot.state.settings));
        stateRef.current = boot.state;
        setQuick(boot.state.quick || quick);
        setCustomers(boot.state.customers || []);
        window.cloudPrint.notifyQuickReady();
        setPinned(!!boot.state.settings?.quickAlwaysOnTop);
        const scheme = boot.state.schemes.find((s) => s.id === boot.state.activeSchemeId) || boot.state.schemes[0];
        setItems(scheme.items.slice(0, 12));
        setPrinters(withVirtualPrinter(await window.cloudPrint.listPrinters()));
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
    submitting.current = true;
    const copies = Math.max(1, Math.min(99, Math.floor(Number(quick.copies)) || 1));
    const jobId = uid('t_');
    setPrinting({ jobId, percent: 2, stage: 'render', title: '正在准备打印', detail: `${files.length} 个文件 · ${copies} 份` });
    try {
      const batches = shouldMergePrint(files) ? [files] : files.map((f) => [f]);
      const run = await runBatches(batches, (batch) => preparePrint(batch, item, {
        copies, dpi: stateRef.current.settings.pdfDpi || 300,
        onProgress: (p) => setPrinting((prev) => prev?.jobId === jobId ? ({ ...prev, ...p }) : prev),
      }), (prepared, i) => {
        setPrinting({ percent: 82, stage: 'spooling', title: `正在发送 ${i + 1}/${batches.length}` });
        return executePrint({
          ...prepared, item, copies, simulate: stateRef.current.settings.simulatePrint, jobId,
          label: prepared.files.length === 1 ? prepared.files[0].name.replace(/\.[^.]+$/, '') : '',
        });
      });
      if (run.message) notify(run.message, run.error ? 'error' : 'warn');
      if (run.paths.length) notify('已保存检查 PDF ' + run.paths.length + ' 个，未计费', 'success');
      if (!run.sent.length || run.result.virtual) { setPrinting(null); return; }
      const { amount } = printCost(run.pages, item, copies);
      const added = run.sent.map((f) => ({ name: f.name, pages: f.printedPages * copies }));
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
    const item = items[0];
    const stack = {
      id: uid('quick_'), title: '快捷打印', customer: quick.customer,
      files: (quick.items || []).map((x, i) => ({ id: `q_${i}`, name: x.name, pages: x.pages || 1, size: 0 })),
      frozenAmount: quick.amount, payment: 'unpaid', printedAt: Date.now(),
    };
    const settings = stateRef.current.settings;
    const labelData = labelDataForStack(stack, item, settings);
    const qr = await makeQr(labelData, 300);
    const paper = settings.labelPaper === 'auto' ? 'A4' : settings.labelPaper;
    const pageSize = paper === 'custom' ? { width: settings.labelWidth, height: settings.labelHeight } : paper;
    const html = labelPageHtml(labelData, qr, { ...settings, labelPaper: paper }, settings.labelPosition);
    const result = await window.cloudPrint.printHtml({
      html, jobId: uid('t_'), deviceName: settings.labelPrinter || '', color: false, copies: 1,
      item: { paper, duplex: 'simplex' }, pageSize, landscape: settings.labelOrientation === 'landscape',
      simulate: settings.simulatePrint,
    });
    if (result.ok) {
      setQuick(clearedQuick);
      await window.cloudPrint.notifyQuickCleared?.();
      notify('取件标签已打印');
    } else notify(result.error || '标签打印失败', 'error');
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
      {choosing && <CustomerDialog current={quick} customers={customers} onClose={() => setChoosing(false)}
        onChange={(change) => {
          window.cloudPrint.notifyQuickCustomer(change);
          if (change.selection) {
            setQuick((prev) => ({ ...prev, ...change.selection }));
            setChoosing(false);
          }
        }} />}
      {printing ? (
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
