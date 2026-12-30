import { fulfillment,pickup } from '../lib/delivery.js';
import { Layers2, MoreHorizontal, AlertTriangle, CheckCircle2, Clock3, Wallet, UserRound, ChevronDown, Smartphone } from 'lucide-react';
import { FileThumb } from './FileThumb.jsx';
import { outstanding } from '../lib/printRecord.js';
import { formatDate, orderNumber, formatShortDate, money, stackPages, stackPrintState, stackPayState } from '../lib/format.js';

function Collection({ stack, onPaid }) {
  const due = outstanding(stack);
  if (due > 0) return (
    <button className="collect-due" title="确认已收到余款后点击登记" onClick={(e) => {
      // 待收款筛选下收款后下一行会立即上移，避免双击误收下一单。
      if (e.detail < 2) onPaid(stack);
    }}><Wallet size={13} /> 收款 {money(due)}</button>
  );
  if (!Number(stack.frozenAmount)) return <span className="no-charge">未计费</span>;
  return <span className="chip chip-ok"><CheckCircle2 size={12} /> 已收款</span>;
}

export function OrderList({ stacks, onOpen, onContextMenu, onRestore, onLocate, onPaid }) {
  return (
    <div className="archive-list">
      {stacks.map((s) => (
        <article className="archive-row" key={s.id} onContextMenu={(e) => onContextMenu(e, s.id)}>
          <button className="archive-order" onClick={() => onOpen(s.id)} title="查看订单详情">
            <span><i className={s.archived ? 'order-location' : 'order-location current'}>{s.archived ? '已归档' : '工作台'}</i><b>{s.title}</b><small>{orderNumber(s)} · {formatDate(s.createdAt)}</small></span>
            <span title={s.delivery?.address}>{s.customer || '散客'} · {fulfillment(s.delivery)}<small>{s.delivery?.address && s.delivery.address+' · '}{s.files?.[0]?.name || '无留存文件'}</small></span>
          </button>
          <span className="archive-price">{money(s.frozenAmount || 0)}<small>订单总额</small></span>
          <div className="archive-payment"><Collection stack={s} onPaid={onPaid} /></div>
          <button className="archive-restore" onClick={(e) => { if (e.detail < 2) (s.archived ? onRestore : onLocate)(s.id); }}>{s.archived ? '恢复' : '定位'}</button>
          <button className="stack-more" aria-label="更多操作" onClick={(e) => onContextMenu(e, s.id)}><MoreHorizontal size={16} /></button>
        </article>
      ))}
    </div>
  );
}

export function StackCard({ stack, schemes=[], schemeId, schemeDisabled, onScheme, onPhonePrint, active, onDelivery, onCustomer, onPaid, onArchive, item, duplicate, onSelect, onOpen, onContextMenu, onDropFiles }) {
  const printState = stackPrintState(stack);
  const first = stack.files?.[0];
  const pages = stackPages(stack);
  const amount = stack.frozenAmount ?? null;

  return (
    <article
      className={`stack-card ${active ? 'active' : ''} ${printState === 'printed' ? 'is-printed' : ''} ${stack.archived ? 'is-archived' : ''}`}
      tabIndex={0}
      role="button"
      data-stack-id={stack.id}
      draggable={!stack.archived}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-moprint-stack', stack.id);
        e.dataTransfer.setData('text/plain', stack.title || '堆叠');
        e.dataTransfer.effectAllowed = 'copy';
      }}
      aria-label={`${stack.title}，${stack.files?.length || 0} 个文件`}
      onClick={() => onSelect?.(stack.id)}
      onDoubleClick={() => onOpen?.(stack.id)}
      onContextMenu={(e) => { e.preventDefault(); onContextMenu?.(e, stack.id); }}
      onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter') onOpen?.(stack.id); if (e.key === ' ') { e.preventDefault(); onSelect?.(stack.id); } }}
      onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('drop-hover'); }}
      onDragLeave={(e) => e.currentTarget.classList.remove('drop-hover')}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.classList.remove('drop-hover');
        if (e.dataTransfer.files?.length) onDropFiles?.(e.dataTransfer.files, stack.id);
      }}
    >
      <div className="stack-card-head">
        <span className="stack-index">{stack.manual ? <Layers2 size={15} /> : stack.source === 'receive' ? <Smartphone size={15} /> : <Clock3 size={15} />}</span>
        <h3 title={stack.title}>{stack.title || '未命名堆叠'}</h3>

        {schemes.length>0&&!stack.archived&&<label className="stack-rate-row" onDoubleClick={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}><span>价格方案</span><select className="stack-rate-select" aria-label="堆叠价格方案"
          title={schemeDisabled?'已打印或已出订单页，保留原方案':'仅切换本单价格方案'} value={schemeId} disabled={schemeDisabled||schemes.length<2}
          onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}
          onChange={e=>onScheme(e.target.value)}>
          {schemes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select>{stack.browserId&&<small title={"浏览器编号 "+stack.browserId}>终端 · {stack.browserId.slice(-6)}</small>}</label>}
        {printState !== 'empty' && <span className={'print-state ' + printState}>
          {printState === 'printed' ? '已打印' : printState === 'partial' ? '部分打印' : '未打印'}
        </span>}
        <button
          type="button"
          className="stack-more"
          aria-label="更多操作"
          onClick={(e) => { e.stopPropagation(); onContextMenu?.(e, stack.id); }}
        >
          <MoreHorizontal size={17} />
        </button>
      </div>

      <button className={fulfillment(stack.delivery)===pickup?"delivery-chip pickup":"delivery-chip"} disabled={stack.archived} title={stack.delivery?.address||'设置本单取件方式'}
        onDoubleClick={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();onDelivery()}}>
        <b>{fulfillment(stack.delivery)}</b><span>{stack.delivery?.address||(!stack.archived?'切换取件方式':'')}</span>{!stack.archived&&'›'}
      </button>
      <div className="stack-actions" onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        <button className="customer-link" disabled={stack.archived} onClick={onCustomer} title="选择客户"><UserRound size={13} /><span>{stack.customer || '散客'}{stack.memberLinked ? ' · 会员' : ''}</span><ChevronDown size={12} /></button>
        {stack.source==='receive' && !stack.printedAt && <button className="tool-chip" onClick={onPhonePrint}>一键打印</button>}
        {(!!stack.printedAt || !!stack.labelCharged) && <Collection stack={stack} onPaid={onPaid} />}
        <button className="archive-restore" onClick={(e) => { if (e.detail < 2) onArchive(stack.id); }}>{stack.archived ? '恢复' : '归档'}</button>
      </div>

      {stack.files?.length ? (
        <>
          <div className="stack-file-line">
            <span className={`ext-badge ext-${String(first.ext).toLowerCase()}`}>{String(first.ext || 'file').toUpperCase()}</span>
            <span className="stack-file-name" title={first.name}>{first.name}</span>
          </div>
          <div className="stack-preview">
            <FileThumb file={first} width={360} />
            {stack.files.length > 1 ? <span className="more-files">+{stack.files.length - 1}</span> : null}
          </div>
          <div className="stack-card-foot">
            <span className="stack-time">{formatShortDate(stack.updatedAt || stack.createdAt)}</span>
            <span className="stack-count">{stack.files.length} 个 / {pages} 页{amount != null ? ` · ${money(amount)}` : ''}</span>
          </div>
          <div className="stack-badges">
            {stack.receiveOrder?.no && <span className="chip chip-ok">{stack.receiveOrder.no}</span>}
            {stack.receiveOrder?.note && <span className="chip chip-warn" title={stack.receiveOrder.note}>留言</span>}
            {duplicate ? <span className="chip chip-danger"><AlertTriangle size={11} /> {duplicate}</span> : null}
            {stack.archived ? <span className="chip">已归档</span> : null}
          </div>
        </>
      ) : (
        <div className="stack-empty">
          <span className="empty-drop-icon">＋</span>
          <strong>{stack.printedAt ? '已打印 · 文件已移除' : '空堆叠'}</strong>
          <span>{stack.printedAt ? money(amount) : '拖入文件或点击打开'}</span>
        </div>
      )}
    </article>
  );
}

export function StackContextMenu({ x, y, stack, onClose, onAction }) {
  if (!stack) return null;
  const canMarkPaid = stackPayState(stack) === 'unpaid';
  const actions = [
    { id: 'member', label: '选择客户', disabled:!!stack.archived },
    { id: 'orders', label: '查看订单' },
    { id: 'label', label: '预览并打印订单页' },
    { id: 'print', label: '打印所选' },
    canMarkPaid ? { id: 'paid', label: '登记收款 ' + money(outstanding(stack)) } : null,
    { id: 'archive', label: stack.archived ? '恢复堆叠' : '归档堆叠' },
    { id: 'delete', label: '删除', danger: true },
  ].filter(Boolean);
  return (
    <div className="context-menu" style={{ left: x, top: y }} onMouseLeave={onClose}>
      {actions.map((a) => (
        <button
          key={a.id}
          type="button"
          className={a.danger ? 'danger' : ''}
          disabled={!!a.disabled}
          onClick={() => { onAction(a.id, stack); onClose(); }}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
