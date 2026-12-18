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
    return { ...s, title, archived: false, updatedAt: time };
  });
}

// 自动整理只续接尚未分配、尚未打印的散客批次，避免把下一位顾客的文件混入旧单。
export function canAppendWatch(s, now) {
  return s.source === 'watch' && !s.archived && !s.printedAt && !s.memberLinked &&
    !s.customerId && (!s.customer || s.customer === '散客') &&
    now - (s.updatedAt || 0) < 10 * 60 * 1000 && !(s.files || []).some((f) => f.printed > 0);
}

// 姓名和会员选择作为下单时的快照。删除常客或同名的手机来单都不应改变历史订单。
export function customerFields(person) {
  return { customer: person?.name || '散客', customerId: person?.id || '', memberLinked: person?.member === true };
}

// 两个窗口都只传单次增删操作，不能用独立窗口启动时的旧名单覆盖主窗口。
export function changeCustomer(state, target, { add, removeId, selection }) {
  let customers = state.customers || [];
  if (add) customers = [add, ...customers];
  if (removeId) customers = customers.filter((c) => c.id !== removeId);
  if (!selection) return { ...state, customers };
  if (target.quick) return { ...state, customers, quick: { ...state.quick, ...selection } };
  const stacks = state.stacks.map((s) => s.id === target.stackId ? { ...s, ...selection } : s);
  return { ...state, customers, stacks };
}

export function clearedQuick(quick) {
  return { ...quick, ...customerFields(null), amount: 0, count: 0, items: [], printedAt: 0 };
}
