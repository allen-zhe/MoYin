import { totalForCount } from './pricing.js';

export function uid(prefix = '') {
  if (globalThis.crypto?.randomUUID) return `${prefix}${crypto.randomUUID()}`;
  return `${prefix}${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function money(value) {
  return `¥${(Number(value) || 0).toFixed(2)}`;
}

export function shortId(id) {
  return String(id || '').replace(/^(?:s|quick)_/, '').slice(0, 8).toUpperCase();
}

// 短号只用于柜台查单。关联流水、撤销及清理文件时始终使用完整 id。
export function orderNumber(stack) {
  return stack.receiveOrder?.no || shortId(stack.id);
}

export function formatDate(ts, withTime = true) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  return withTime ? `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}

export function formatShortDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayStart(offset = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getTime();
}

export function fileExtLabel(file) {
  const ext = String(file.ext || '').toUpperCase();
  if (ext === 'JPEG') return 'JPG';
  return ext || 'FILE';
}

export function filePages(file) {
  return Math.max(1, Number(file.pages) || 1);
}

export function stackPages(stack) {
  return (stack.files || []).reduce((sum, f) => sum + filePages(f), 0);
}

export function stackSize(stack) {
  return (stack.files || []).reduce((sum, f) => sum + (Number(f.size) || 0), 0);
}

export function isPrinted(file) {
  return Number(file.printed) > 0;
}

export function stackPrintState(stack) {
  const files = (stack.files || []).filter((f) => f.role !== 'cover');
  // 自动清理会移除文件，已落账的打印回执仍然有效。
  const recorded = !!stack.printedAt && stack.frozenAmount != null;
  if (!files.length) return recorded ? 'printed' : 'empty';
  const printed = files.filter(isPrinted).length;
  if (printed === 0) return recorded ? 'partial' : 'unprinted';
  if (printed >= files.length) return 'printed';
  return 'partial';
}

export function stackPayState(stack) {
  if (stack.frozenAmount === 0) return 'none';
  if (stack.payment === 'paid' || stack.payment === 'collected') return 'paid';
  if (stack.labelCharged && stack.frozenAmount>0) return 'unpaid';
  if (['empty', 'unprinted'].includes(stackPrintState(stack))) return 'none';
  return 'unpaid';
}

export function sheetsFor(pages, duplex) {
  const n = Math.max(0, Number(pages) || 0);
  return duplex && duplex !== 'simplex' ? Math.ceil(n / 2) : n;
}

export function unitLabel(item) {
  return item?.unit || '面';
}

export function billingCount(pages, item) {
  const n = Math.max(0, Number(pages) || 0);
  // “份”按独立输出任务计一次，调用方再乘份数。同步修改 electron/mobileOrder.js。
  if (unitLabel(item) === '份') return n > 0 ? 1 : 0;
  return unitLabel(item) === '张' ? sheetsFor(n, item?.duplex) : n;
}

export function amountForPages(pages, item) {
  const count = billingCount(pages, item);
  return totalForCount(count, item);
}

export function stackAmount(stack, item) {
  if (typeof stack.frozenAmount === 'number') return stack.frozenAmount;
  if (typeof stack.quoteAmount === 'number') return stack.quoteAmount;
  return amountForPages(stackPages(stack), item);
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function matchesSearch(stack, query) {
  if (!query) return true;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (String(stack.receiveOrder?.no || '').toLowerCase().includes(q)) return true;
  if (String(stack.id || '').toLowerCase().includes(q) || shortId(stack.id).toLowerCase().includes(q) || String(stack.delivery?.phone ?? stack.phone ?? '').includes(q)) return true;
  if (String(stack.title || '').toLowerCase().includes(q)) return true;
  if (String(stack.customer || '').toLowerCase().includes(q)) return true;
  if ([stack.delivery?.address,stack.delivery?.method||(stack.delivery?.address?'配送':'到店自提')].some(v=>String(v||'').toLowerCase().includes(q)))return true;
  return (stack.files || []).some((f) => String(f.name || '').toLowerCase().includes(q));
}

export function statusLabel(value) {
  return {
    unprinted: '未打印',
    printed: '已打印',
    partial: '部分打印',
    unpaid: '待收款',
    paid: '已收款',
    empty: '空堆叠',
  }[value] || '未打印';
}

export function parsePageRange(range, total) {
  if (!range || !String(range).trim()) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set();
  for (const part of String(range).split(/[,，、]/)) {
    const token = part.trim();
    const m = token.match(/^(\d+)\s*[-~]\s*(\d+)$/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const end = Math.min(total, Math.max(a, b));
      for (let i = Math.max(1, Math.min(a, b)); i <= end; i += 1) pages.add(i);
    } else if (/^\d+$/.test(token)) {
      const n = Number(token);
      if (n >= 1 && n <= total) pages.add(n);
    } else if (token) throw new Error('页码格式无效，请使用 1,3-5 这样的格式。');
  }
  return [...pages].sort((a, b) => a - b);
}

export function playTone(kind = 'ok') {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = kind === 'error' ? 220 : 660;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.start(); osc.stop(ctx.currentTime + 0.2);
    setTimeout(() => ctx.close().catch(() => {}), 400);
  } catch { /* ignore */ }
}
