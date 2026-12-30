'use strict';

const crypto = require('crypto');

// 与渲染进程 src/lib/pricing.js 保持一致的计价逻辑（主进程用于手机报价）
function calcItemAmount(count, item) {
  const n = Math.max(0, Number(count) || 0);
  const base = Math.max(0, Number(item?.price) || 0);
  const mode = item?.priceMode === 'volume' || item?.priceMode === 'progressive' ? item.priceMode : 'flat';
  const tiers = (Array.isArray(item?.tiers) ? item.tiers : [])
    .map((t) => ({ qty: Math.max(0, Math.floor(Number(t?.qty) || 0)), price: Math.max(0, Number(t?.price) || 0) }))
    .filter((t) => t.qty > 0)
    .sort((a, b) => a.qty - b.qty)
    .filter((t, i, list) => !i || t.qty !== list[i - 1].qty);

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

// 手机只认商家指定的公开方案。未公开时仍用柜台方案计算内部订单。
function mobilePricing(state) {
  const {schemes=[],settings={}}=state;
  const chosen=schemes.length>1 ? schemes.find(s=>s.id && s.id===settings.mobileSchemeId) : schemes[0];
  const allowed=schemes.length<=1 || !!chosen;
  return {scheme:chosen, list:allowed && settings.mobilePriceList!==false,
    auto:allowed && settings.mobileAutoQuote!==false};
}

// 单一文件报价：页数 + 规格 → 金额（含阶梯价与满额折扣）
function quoteOneFile(state, pages, spec) {
  const scheme = mobilePricing(state).scheme || (state.schemes || []).find((s) => s.id === state.activeSchemeId) || (state.schemes || [])[0];
  const item = schemeItemFor(scheme?.items, spec.paper, spec.color, spec.duplex);
  const unit = item?.unit || '面';
  // 手机逐文件报价，每个非空文件是一份，份数由 quoteCart 统一乘入。
  const sides = spec.duplex && spec.duplex !== 'simplex' ? 2 : 1;
  const count = unit === '份' ? 1 : unit === '张' ? Math.ceil(pages / sides) : pages;
  return { item, unit, count, amount: calcItemAmount(count, item) };
}

// 手机端「查看价格」：按每个文件的规格 + 装订，统一算总额
function quoteCart(state, payload) {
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
    const priced = quoteOneFile(state, pages, spec);
    const baseAmount = Math.round(priced.amount * 100) / 100;
    return {
      pages, ...spec, copies, collate, baseAmount, itemId: priced.item?.id || '', estimated: !!it.estimated,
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
    if (!b) throw new Error('装订方式已更新，请刷新后重新选择。');
    const opt = (b.options || []).find((o) => o.id === wanted.optionId);
    if ((wanted.random && !b.randomOption) || (!wanted.random && b.options?.length && !opt)) {
      throw new Error('装订选项已更新，请重新选择。');
    }
    const extra = Number(opt?.price) || 0;
    const basePrice = Math.round(((Number(b.price) || 0) + extra) * 100) / 100;
    const bindingCopies = items.length ? Math.max(...items.map((item) => item.copies)) : 1;
    bindingInfo = {
      id: b.id, name: b.name, optionName: opt?.name || (wanted.random ? '随机颜色' : ''),
      basePrice, copies: bindingCopies, price: Math.round(basePrice * bindingCopies * 100) / 100,
    };
  }
  const total = Math.round((printAmount + (bindingInfo?.price || 0)) * 100) / 100;
  return { items, estimated: items.some((it) => it.estimated), pages: totalPages, printedPages, printAmount: Math.round(printAmount * 100) / 100, binding: bindingInfo, total };
}

function createOrder(state, files, contact) {
  const printable = files.filter((f) => f.role !== 'cover');
  const cart = quoteCart(state, {
    binding: contact.binding,
    items: printable.map((file) => ({
      pages: file.pages, estimated: file.estimated,
      paper: file.requestedPaper, color: file.requestedColor, duplex: file.requestedDuplex,
      copies: file.requestedCopies, collate: file.requestedCollate,
    })),
  });
  cart.items.forEach((item, index) => {
    const file = printable[index];
    file.pricedAmount = item.amount;
    item.fileId = file.id;
    item.name = file.name;
  });
  return {
    schemeId:mobilePricing(state).scheme?.id||state.activeSchemeId,
    ...cart, no: 'M' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    amount: cart.total, note: contact.note || '', createdAt: Date.now(),
    copies: contact.copies, collate: contact.collate, itemId: cart.items[0]?.itemId || '',
    paper: contact.paper, color: contact.color, duplex: contact.duplex,
  };
}

module.exports = { mobilePricing, quoteCart, createOrder };
