// 计价模型：统一单价 / 满量降价 / 超出部分优惠 + 满额折扣
// mode:
//   flat        统一单价
//   volume      达到数量后，全部按该档价格
//   progressive 达到数量后，超出部分按该档价格
// tiers: [{ qty, price }] 按 qty 升序
// amountDiscount: { enabled, threshold, rate }  rate 0.9 = 九折

export const PRICE_MODE_OPTIONS = [
  { value: 'flat', label: '统一单价' },
  { value: 'volume', label: '满量降价（全部按低档价）' },
  { value: 'progressive', label: '超出部分优惠（分段计价）' },
];

export const DISCOUNT_RATE_OPTIONS = [
  { value: 0.95, label: '95 折' },
  { value: 0.9, label: '9 折' },
  { value: 0.85, label: '85 折' },
  { value: 0.8, label: '8 折' },
  { value: 0.75, label: '75 折' },
  { value: 0.7, label: '7 折' },
];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function normalizeTiers(tiers) {
  const list = (Array.isArray(tiers) ? tiers : [])
    .map((t) => ({ qty: Math.max(0, Math.floor(Number(t?.qty) || 0)), price: Math.max(0, Number(t?.price) || 0) }))
    .filter((t) => t.qty > 0)
    .sort((a, b) => a.qty - b.qty);
  const seen = new Set();
  return list.filter((t) => {
    if (seen.has(t.qty)) return false;
    seen.add(t.qty);
    return true;
  });
}

export function priceModeOf(item) {
  const mode = item?.priceMode;
  return mode === 'volume' || mode === 'progressive' ? mode : 'flat';
}

// 计算某个“计价数量”（张/面/份）对应的金额（未四舍五入到分之前的原值）
export function amountForCount(count, item) {
  const n = Math.max(0, Number(count) || 0);
  const base = Math.max(0, Number(item?.price) || 0);
  const mode = priceModeOf(item);
  const tiers = normalizeTiers(item?.tiers);

  let amount = n * base;
  if (tiers.length && mode === 'volume') {
    let unit = base;
    for (const t of tiers) {
      if (n >= t.qty) unit = t.price;
    }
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
    if (rate > 0 && rate <= 1 && amount >= threshold && amount > 0) {
      amount *= rate;
    }
  }
  return amount;
}

export function totalForCount(count, item) {
  return round2(amountForCount(count, item));
}

// 展示用：说明当前生效的档位
export function tierSummary(item) {
  const mode = priceModeOf(item);
  const tiers = normalizeTiers(item?.tiers);
  const parts = [];
  if (mode !== 'flat' && tiers.length) {
    for (const t of tiers) parts.push(`≥${t.qty} ${t.price}`);
  }
  const d = item?.amountDiscount;
  if (d?.enabled && Number(d.rate) > 0) parts.push(`满 ${d.threshold} 元 ${(Number(d.rate) * 10).toFixed(1).replace('.0', '')} 折`);
  return parts.join(' · ');
}
