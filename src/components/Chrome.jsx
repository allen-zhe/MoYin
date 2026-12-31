import { APP_VERSION } from '../lib/constants.js';
import {
  MapPin, Users, Minus, Square, Copy, X, Search, Printer, Tags, Pin, Smartphone, Plus, Settings2,
  Clock3, ArrowUpDown, PanelRightClose, PanelRightOpen, FolderOpen, ChevronDown, Check,
  LayoutGrid, List, Files, ChartNoAxesCombined, Wallet, Info, MessageSquare,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Logo } from './Logo.jsx';

export function TitleBar({ version, alwaysOnTop, onToggleAlwaysOnTop }) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    window.cloudPrint.window.isMaximized?.().then(setMaximized);
    return window.cloudPrint.onWindowState((s) => setMaximized(!!s.maximized));
  }, []);

  return (
    <div className="titlebar" onDoubleClick={() => window.cloudPrint.window.maximize()}>
      <div className="titlebar-brand">
        <Logo size={27} />
        <span>墨印</span>
        <span className="titlebar-ver">V{version || APP_VERSION}</span>
      </div>
      <div className="titlebar-actions" onDoubleClick={(e) => e.stopPropagation()}>
        <button type="button" title="窗口置顶" aria-label="窗口置顶" aria-pressed={!!alwaysOnTop}
          className={alwaysOnTop ? 'pin-btn on' : 'pin-btn'} onClick={() => onToggleAlwaysOnTop(!alwaysOnTop)}><Pin size={15} /></button>
        <button type="button" aria-label="最小化" title="最小化" onClick={() => window.cloudPrint.window.minimize()}>
          <Minus size={15} strokeWidth={1.7} />
        </button>
        <button type="button" aria-label="最大化或还原" title="最大化或还原" onClick={() => window.cloudPrint.window.maximize()}>
          {maximized ? <Copy size={13} strokeWidth={1.7} /> : <Square size={13} strokeWidth={1.7} />}
        </button>
        <button type="button" className="close" aria-label="关闭窗口" title="关闭窗口" onClick={() => window.cloudPrint.window.close()}>
          <X size={16} strokeWidth={1.7} />
        </button>
      </div>
    </div>
  );
}

const SCOPES = [
  { value: 'active', label: '工作台', icon: LayoutGrid },
  { value: 'all', label: '订单记录', icon: Files },
];

export function Sidebar({ activeCount, scope, setScope, onOpenStats, onOpenRecover, onOpenQueue, onOpenLabel, onPrinters, onCustomers,
  watchActive, watchLabel, watchDir, onPickDirectory, onSettings, onAbout, onFeedback }) {
  return (
    <nav className="sidebar" aria-label="主导航">
      <div className="nav-label">订单</div>
      <div className="scope-tabs" aria-label="订单范围">
        {SCOPES.map(({ value, label, icon: Icon }) => (
          <button key={value} aria-pressed={(scope === 'archived' ? 'all' : scope) === value} className={(scope === 'archived' ? 'all' : scope) === value ? 'active' : ''}
            onClick={() => setScope(value)}><Icon />{label}{value === 'active' && <span className="nav-total">{activeCount}</span>}</button>
        ))}
      </div>
      <div className="nav-label">门店工具</div>
      <button className="soft-btn" onClick={onCustomers}><span className="nav-symbol green"><Users /></span>客户与配送</button>
      <button className="soft-btn" onClick={onPrinters}><span className="nav-symbol green"><Settings2 /></span>打印机管理</button>
      <button className="soft-btn" onClick={onOpenQueue}><span className="nav-symbol indigo"><Printer /></span>打印队列</button>
      <button className="soft-btn" onClick={onOpenLabel} title="设置纸质取件凭条的打印机、纸张和位置"><span className="nav-symbol orange"><Tags /></span>订单页与标签</button>
      <button className="soft-btn" onClick={onOpenRecover} title="手工登记收款、补收或退款"><span className="nav-symbol green"><Wallet /></span>收款与退款</button>
      <button className="soft-btn" onClick={onOpenStats}><span className="nav-symbol violet"><ChartNoAxesCombined /></span>金额统计</button>
      <div className="nav-spacer" />
      <button onClick={onPickDirectory} title={watchDir || '选择自动监听新文件的文件夹'}>
        <span className="nav-symbol sky"><FolderOpen /></span>{watchActive ? watchLabel : watchDir ? '监听已暂停' : '监听文件夹'}
        {watchActive && <i className="status-dot on" />}
      </button>
      <button onClick={onSettings}><span className="nav-symbol slate"><Settings2 /></span>设置</button>
      <div className="nav-links">
        <button onClick={onAbout}><Info />关于</button>
        <button onClick={onFeedback}><MessageSquare />反馈</button>
      </div>
    </nav>
  );
}

export function Header({ listView, onViewChange, scope, search, setSearch, onOpenReceive, receiveRunning, onNewStack,
  quickOpen, quickDetached, onToggleQuick }) {
  const toggleLabel = quickDetached ? '收回快捷打印' : quickOpen ? '隐藏快捷打印' : '显示快捷打印';
  return (
    <header className="main-header">
      <h1>{scope === 'active' ? '工作台' : '订单记录'}</h1>
      {scope === 'active' && <div className="view-switch" role="group" aria-label="堆叠显示方式">
        <button title="卡片视图" aria-label="卡片视图" aria-pressed={!listView} onClick={() => onViewChange(false)}><LayoutGrid size={16} /></button>
        <button title="列表视图" aria-label="列表视图" aria-pressed={listView} onClick={() => onViewChange(true)}><List size={18} /></button>
      </div>}
      <div className="header-search">
        <Search size={17} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索客户、地址、订单或文件" aria-label="搜索" />
        {search && <button className="search-clear" aria-label="清空搜索" onClick={() => setSearch('')}><X size={13} /></button>}
      </div>
      <button className="soft-btn" onClick={onOpenReceive} title="手机局域网传文件">
        <Smartphone size={17} />手机传输<i className={receiveRunning ? 'status-dot on' : 'status-dot'} />
      </button>
      <button className="new-stack-btn" onClick={onNewStack}><Plus size={18} />新建堆叠</button>
      <button className="soft-btn quick-toggle" aria-label={toggleLabel} title={toggleLabel} onClick={onToggleQuick}
        aria-pressed={quickOpen || quickDetached}>
        {quickOpen || quickDetached ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
      </button>
    </header>
  );
}

export function PillSelect({ value, onChange, options, label, className = '', icon: Icon }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const items = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const current = items.find((o) => o.value === value) || items[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={`pill-select ${open ? 'open' : ''} ${className}`}>
      <button
        type="button"
        className="pill-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={[label, current?.label].filter(Boolean).join(' ')}
        title={current?.label || label}
      >
        {Icon ? <Icon size={16} strokeWidth={1.8} /> : null}
        <span className="pill-value">{current?.label ?? ''}</span>
        <ChevronDown size={14} className="pill-arrow" strokeWidth={2} />
      </button>
      {open ? (
        <ul className="pill-menu" role="listbox" aria-label={label || '选择'}>
          {items.map((o) => (
            <li key={o.value}>
              <button
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={o.value === value ? 'active' : ''}
                onClick={() => { onChange?.(o.value); setOpen(false); }}
              >
                <span>{o.label}</span>
                {o.value === value ? <Check size={14} strokeWidth={2.4} /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const STATUS_TABS = [
  { value: 'all', label: '全部' },
  { value: 'unprinted', label: '未打印' },
  { value: 'printed', label: '已打印' },
  { value: 'partial', label: '部分打印' },
  { value: 'unpaid', label: '待收款' },
  { value: 'paid', label: '已收款' },
];

export function Toolbar({ deliveryFilter,setDeliveryFilter,areas,filter, setFilter, countByStatus, sort, setSort, range, setRange }) {
  return (
    <div className="toolbar">
      <div className="status-tabs" role="group" aria-label="打印和收款状态">
        {STATUS_TABS.filter(t=>t.value!=='partial'||countByStatus.partial||filter==='partial').map(({ value, label }) => (
          <button key={value} aria-pressed={filter === value} className={filter === value ? 'active' : ''}
            onClick={() => setFilter(value)}>{label}<em>{countByStatus[value]}</em></button>
        ))}
      </div>
      <div className="toolbar-right">
        <PillSelect label="取件方式" icon={MapPin} className="delivery-filter" value={deliveryFilter} onChange={setDeliveryFilter}
          options={[{value:'',label:'全部取件'},{value:'pickup',label:'到店自提'},{value:'ship',label:'配送'},
            ...[...new Set([...areas,...(deliveryFilter.startsWith('area:')?[deliveryFilter.slice(5)]:[])])].map(a=>({value:'area:'+a,label:a}))]}/>
        <PillSelect label="时间范围" value={range} onChange={setRange} icon={Clock3}
          options={[
            { value: 'all', label: '全部时间' }, { value: 'today', label: '今天' },
            { value: '1h', label: '近 1 小时' }, { value: '30m', label: '近 30 分钟' }, { value: '10m', label: '近 10 分钟' },
          ]} />
        <PillSelect label="排序方式" className="sort-select" value={sort} onChange={setSort} icon={ArrowUpDown}
          options={[{ value: 'time', label: '按时间' }, { value: 'size', label: '按大小' }]} />
      </div>
    </div>
  );
}
