import { filePages, sheetsFor } from './format.js';

// 冻结总额、实收和本次增量分开保存。按分运算，避免多次加印后出现一分钱的尾差。
const cents = (n) => Math.max(0, Math.round((Number(n) || 0) * 100));

function settledCents(stack) {
  if (stack.settledAmount != null) return cents(stack.settledAmount);
  // 老订单只有收款状态。首次加印时按原冻结金额迁移，不能再次收取已付部分。
  return ['paid', 'collected'].includes(stack.payment) ? cents(stack.frozenAmount) : 0;
}

export function outstanding(stack) {
  return Math.max(0, cents(stack.frozenAmount) - settledCents(stack)) / 100;
}

// 只限制已关联打印单的正文费用。独立流水和补收（装订等）没有对应的冻结金额。
export function paymentLimit(stack, type) {
  if (!stack || type === 'charge') return null;
  return type === 'refund' ? settledCents(stack) / 100 : outstanding(stack);
}

export function applyPayment(stack, type, amount, time) {
  // 补收可用于装订等额外项目，单独进流水，不冲抵正文打印费。
  if (type === 'charge') return stack;
  const balance = Math.max(0, settledCents(stack) + (type === 'refund' ? -1 : 1) * cents(amount));
  const paid = balance >= cents(stack.frozenAmount) && (balance > 0 || type !== 'refund');
  return { ...stack, settledAmount: balance / 100, payment: paid ? 'paid' : 'unpaid',
    paidAt: paid ? time : 0, updatedAt: time };
}

// 文件列表可以被清理，队列也只保留最近 120 条。统计以堆叠上的回执为准。
// 老版本没有保留页码范围和双面边界，只能估算面数，不能反推张数。
export function printTotals(stack) {
  if (stack.output) return stack.output;
  const pages = (stack.files || []).reduce((sum, f) =>
    sum + (f.printed > 0 ? filePages(f) * f.printed : 0), 0);
  return { pages, sheets: 0, estimated: !!(pages || stack.printedAt) };
}

/**
 * 普通打印和拼版共用同一套入账规则。仅传入已经提交成功的批次，
 * batchPages 是每个独立任务单份的正文面数，不含为了双面换纸补的空白背面。
 * 此函数也用于生成标签快照，必须保持纯函数，不能在这里发 IPC 或生成随机 ID。
 */
export function recordPrint(stack, receipt) {
  const { id, fileIds, item, copies, batchPages, amount, time, printer, coverage, autoPayment, archive } = receipt;
  const prior = printTotals(stack);
  const output = {
    pages: prior.pages + batchPages.reduce((sum, n) => sum + n * copies, 0),
    sheets: prior.sheets + batchPages.reduce((sum, n) => sum + sheetsFor(n, item.duplex) * copies, 0),
    estimated: prior.estimated,
  };
  const files = stack.files.map((file) => fileIds.has(file.id) ? {
    ...file, printed: (Number(file.printed) || 0) + copies, lastItemId: item.id, lastItemName: item.name,
    lastPrintedAt: time, lastJobId: id, lastTicket: receipt.ticketRows?.[file.id] || file.lastTicket,
  } : file);
  const next = {
    ...stack, files, output, coverage, itemId: item.id, printedAt: time, updatedAt: time,
    printedPrinter: printer || item.printer || '',
    archived: stack.archived || (archive && files.every((f) => f.role === 'cover' || f.printed > 0)),
    frozenAmount: (cents(stack.frozenAmount) + cents(amount)) / 100,
    settledAmount: settledCents(stack) / 100,
  };
  // 手机昵称和散客姓名都不能证明已手工关联会员。自动收款仅覆盖本次费用。
  const collect = autoPayment && stack.memberLinked === true && amount > 0;
  const payment = collect ? { id: 'pay_' + id, type: 'payment', amount, time,
    stackId: stack.id, stackTitle: stack.title, note: '会员自动收款' } : null;
  return { stack: applyPayment(next, 'payment', collect ? amount : 0, time), payment };
}

export function recordStackJob(state, stackId, receipt) {
  const target = state.stacks.find((s) => s.id === stackId);
  if (!target) return state;
  const { stack, payment } = recordPrint(target, receipt);
  return {
    ...state, stacks: state.stacks.map((s) => s === target ? stack : s),
    payments: payment ? [payment, ...state.payments] : state.payments,
  };
}

// 成功提交后才记一次费用。保留原来已收的金额，不能把订单页也自动视作已付。
export function recordLabel(stack, fee) {
  const marked = {...stack,labelIssued:true};
  if (!(fee>0) || stack.labelCharged) return marked;
  return {...marked,labelCharged:true,labelFee:fee,frozenAmount:(cents(stack.frozenAmount)+cents(fee))/100,
    settledAmount:settledCents(stack)/100,payment:'unpaid'};
}
