const numbered = /^(堆叠|自动整理)\s*([1-9]\d*)$/;

// 序号只用于工作台展示。订单、文件、流水均按原 ID 关联，不能用名称查找或覆盖。
// 在提交状态更新时重新检查占用，避免选目录期间自动整理抢先用了同一个号。
export function availableTitle(stacks, preferred = '堆叠1') {
  const match = numbered.exec(preferred);
  if (!match) return preferred;
  const used = new Set();
  for (const s of stacks) {
    if (s.archived || s.source === 'receive') continue;
    const parts = numbered.exec(s.title);
    if (parts) used.add(Number(parts[2]));
  }
  if (!used.has(Number(match[2]))) return preferred;
  let n = 1;
  while (used.has(n)) n++;
  return (match[1] === '自动整理' ? '自动整理 ' : '堆叠') + n;
}

export function restoreOrder(stacks, id, time) {
  return stacks.map((s) => {
    if (s.id !== id || !s.archived) return s;
    const title = s.source === 'receive' ? s.title : availableTitle(stacks, s.title);
    const { batchArchivedAt, ...rest } = s;
    // 恢复旧批次不等于新文件入单，防止监听器续接到历史顾客。
    return { ...rest, ...(s.source === 'watch' ? { watchClosed: true } : {}), title, archived: false, updatedAt: time };
  });
}

// 自动整理只续接尚未分配、尚未打印的散客批次，避免把下一位顾客的文件混入旧单。
export function canAppendWatch(s, now) {
  return s.source === 'watch' && !s.watchClosed && !s.archived && !s.printedAt && !s.memberLinked &&
    s.frozenAmount == null && !s.settledAmount && (!s.payment || s.payment === 'none') &&
    !s.customerId && !s.delivery && (!s.customer || s.customer === '散客') &&
    now >= (s.watchAddedAt ?? s.updatedAt) && now - (s.watchAddedAt ?? s.updatedAt) < 10 * 60 * 1000 && !(s.files || []).some((f) => f.printed > 0);
}

// 姓名和会员选择作为下单时的快照。删除常客或同名的手机来单都不应改变历史订单。
export function customerFields(person) {
  return { customer: person?.name || '散客', customerId: person?.id || '', memberLinked: person?.member === true };
}

// 两个窗口都只传单次增删操作，不能用独立窗口启动时的旧名单覆盖主窗口。
export function changeCustomer(state, target, { add, edit, removeId, selection }) {
  let customers = state.customers || [];
  if (add) {
    const serial = customers.reduce((n,c)=>Math.max(n,c.serial||0),state.customerSerial||0)+1;
    state = {...state,customerSerial:serial};
    customers = [{...add,serial}, ...customers];
  }
  if (edit) customers = customers.map(c=>c.id===edit.id?{...edit,serial:c.serial}:c);
  if (removeId) customers = customers.filter((c) => c.id !== removeId);
  if (!selection) return { ...state, customers };
  if (target.quick) return (state.quick?.count || state.quick?.amount) ? {...state,customers} : { ...state, customers, quick: { ...state.quick, ...selection } };
  const stacks = state.stacks.map((s) => s.id === target.stackId && !s.archived ? { ...s, ...selection, updatedAt:Date.now() } : s);
  return { ...state, customers, stacks };
}

export function clearedQuick(quick) {
  return { ...quick, delivery:undefined, ...customerFields(null), amount: 0, count: 0, items: [], printedAt: 0 };
}

// 只丢弃本地草稿，保留手机来单、打印回执和关联流水（含退款）。
export function planCloseAll({ stacks, payments = [] }) {
  const linked = new Set(payments.map((p) => p.stackId).filter(Boolean));
  const active = stacks.filter((s) => !s.archived);
  const archive = new Set();
  for (const s of active) {
    if (s.source === 'receive' || s.receiveOrder || s.printedAt || s.frozenAmount != null ||
        s.settledAmount || linked.has(s.id) || (s.payment && s.payment !== 'none') ||
        s.files?.some((f) => f.printed > 0)) archive.add(s.id);
  }
  return { active, archive, order: new Map(stacks.map((s, i) => [s.id, i])) };
}

// 确认期间监听目录可能追加文件。只处理仍与弹窗快照一致的堆叠。
export function closeAll(stacks, batch) {
  const targets = new Set(batch.active);
  return stacks.flatMap((s) => {
    if (!targets.has(s)) return [s];
    return batch.archive.has(s.id) ? [{ ...s, archived: true, batchArchivedAt: batch.time, updatedAt: batch.time }] : [];
  });
}

// 按 ID 合并，避免整份快照覆盖撤回期间的新单、收款和序号占用。
export function undoCloseAll(stacks, batch) {
  const current = new Map(stacks.map((s) => [s.id, s]));
  const result = stacks.slice();
  const restoring = [];
  for (const original of batch.active) {
    const existing = current.get(original.id);
    if (batch.archive.has(original.id)) {
      // 登记收款会修改 updatedAt，按归档批次识别，保留新流水和时间。
      if (!existing?.archived || existing.batchArchivedAt !== batch.time) continue;
      const { batchArchivedAt, ...rest } = existing;
      restoring.push({ ...rest, archived: false,
        updatedAt: existing.updatedAt === batch.time ? original.updatedAt : existing.updatedAt });
    } else if (!existing) restoring.push(original);
  }
  const reserved = result.filter((s) => !s.archived);
  for (const s of restoring) {
    const title = s.source === 'receive' ? s.title : availableTitle(reserved, s.title);
    const next = title === s.title ? s : { ...s, title };
    reserved.push(next);
    if (current.has(s.id)) result[result.indexOf(current.get(s.id))] = next;
    else result.push(next);
  }
  // 新到的订单仍在最前，原有堆叠按清空前的顺序复位，保持自动整理批次顺序。
  return result.sort((a, b) => (batch.order.get(a.id) ?? -1) - (batch.order.get(b.id) ?? -1));
}

// 自动整理只续接最近建立的监听批次，不能跳过已分配的新单去找更早的散客。
export function watchTarget(stacks, payments, now, folder = '') {
  const latest = stacks.find((s) => s.source === 'watch' && (!folder || pathKey({path:s.folder}) === pathKey({path:folder})));
  if (!latest || !canAppendWatch(latest, now) || payments?.some((p) => p.stackId === latest.id)) return null;
  return latest;
}

// Windows 路径大小写和分隔符差异不产生新文件。保留原路径供文件系统使用。
function pathKey(file) {
  return String(file.path || '').replaceAll('\\', '/').toLowerCase();
}

// 监听器可能反复报告同一个文件，需要在整个工作台去重。
// 手动添加仅对目标堆叠去重，其他堆叠的文件可复用，每次由 statFiles 生成独立 ID。
export function freshWorkbenchFiles(stacks, files) {
  const paths = new Set();
  for (const stack of stacks) {
    if (!stack.archived) for (const file of stack.files || []) paths.add(pathKey(file));
  }
  return files.filter((file) => {
    const key = pathKey(file);
    if (!key || paths.has(key)) return false;
    paths.add(key);
    return true;
  });
}

export function sharedFileCount(stacks, files, targetId) {
  const keys = new Set(files.map(pathKey));
  const total = keys.size;
  for (const stack of stacks) {
    if (stack.archived || stack.id === targetId) continue;
    for (const file of stack.files || []) keys.delete(pathKey(file));
    if (!keys.size) break;
  }
  return total - keys.size;
}

// 以堆叠为单位统计，两个不同目录下的同名文件与同一路径分开提示。
export function duplicateHints(stacks) {
  const first = new Map();
  const hints = new Map();
  for (const s of stacks) {
    if (s.archived) continue;
    for (const f of s.files || []) {
      const name = String(f.name || '').toLowerCase();
      for (const [key, label] of [['p:' + pathKey(f), '重复'], ['n:' + name, '同名']]) {
        if (key.length === 2) continue;
        const other = first.get(key);
        if (!other) first.set(key, s.id);
        else if (other !== s.id) {
          for (const id of [other, s.id]) if (label === '重复' || !hints.has(id)) hints.set(id, label);
        }
      }
    }
  }
  return hints;
}
