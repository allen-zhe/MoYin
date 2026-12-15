import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal, Button, Select } from './ui.jsx';
import { money } from '../lib/format.js';
import { PRICE_MODE_OPTIONS, DISCOUNT_RATE_OPTIONS, normalizeTiers, totalForCount } from '../lib/pricing.js';

export function TierPriceDialog({ open, item, onClose, onSave }) {
  const [mode, setMode] = useState('flat');
  const [tiers, setTiers] = useState([]);
  const [discountOn, setDiscountOn] = useState(false);
  const [threshold, setThreshold] = useState(50);
  const [rate, setRate] = useState(0.9);

  useEffect(() => {
    if (!open || !item) return;
    setMode(item.priceMode || 'flat');
    setTiers(normalizeTiers(item.tiers));
    setDiscountOn(!!item.amountDiscount?.enabled);
    setThreshold(Number(item.amountDiscount?.threshold) || 50);
    setRate(Number(item.amountDiscount?.rate) || 0.9);
  }, [open, item]);

  if (!item) return null;

  const base = Number(item.price) || 0;
  const addTier = () => {
    const nextQty = tiers.length ? Math.max(...tiers.map((t) => t.qty)) + 50 : 50;
    setTiers((prev) => normalizeTiers([...prev, { qty: nextQty, price: Math.max(0, Math.round(base * 0.8 * 100) / 100) }]));
  };

  const updateTier = (index, patch) => {
    setTiers((prev) => {
      const next = prev.slice();
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const save = () => {
    onSave?.(item.id, {
      priceMode: mode,
      tiers: mode === 'flat' ? [] : normalizeTiers(tiers),
      amountDiscount: { enabled: !!discountOn, threshold: Math.max(0, Number(threshold) || 0), rate: Number(rate) || 0.9 },
    });
    onClose?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`阶梯计价 · ${item.name}`}
      subtitle={`基准单价 ${money(base)} 由打印设置里的「单价」决定；下面是数量优惠规则。`}
      size="md"
      footer={(
        <>
          <span className="imposition-foot-note">
            示例：{item.unit === '张' ? '20 张' : '20 面'} → {money(totalForCount(20, { ...item, priceMode: mode, tiers, amountDiscount: { enabled: discountOn, threshold, rate } }))}
          </span>
          <div className="imposition-foot-actions">
            <Button variant="ghost" size="sm" onClick={onClose}>取消</Button>
            <Button variant="primary" size="sm" onClick={save}>保存</Button>
          </div>
        </>
      )}
    >
      <div className="tier-dialog">
        <div className="tier-row-head">计价方式</div>
        <Select value={mode} onChange={(e) => setMode(e.target.value)}>
          {PRICE_MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        <p className="tier-hint">
          满量降价：达到数量后<strong>全部</strong>按低档价；超出部分优惠：只对<strong>超出部分</strong>按低档价，前面的仍按原价。
        </p>

        {mode !== 'flat' ? (
          <>
            <div className="tier-list-head">
              <span>数量达到</span>
              <span>该档单价</span>
              <span />
            </div>
            {tiers.length ? tiers.map((t, i) => (
              <div className="tier-row" key={`${t.qty}-${i}`}>
                <input
                  className="control input"
                  type="number"
                  min="1"
                  step="1"
                  value={t.qty}
                  onChange={(e) => updateTier(i, { qty: Math.max(1, Math.floor(Number(e.target.value) || 0)) })}
                />
                <input
                  className="control input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={t.price}
                  onChange={(e) => updateTier(i, { price: Math.max(0, Number(e.target.value) || 0) })}
                />
                <button type="button" className="row-op danger" aria-label="删除该档" onClick={() => setTiers((prev) => prev.filter((_, idx) => idx !== i))}>
                  <Trash2 size={13} />
                </button>
              </div>
            )) : <p className="tier-empty">还没有档位，点下面按钮添加，例如「≥50 → 0.25」。</p>}
            <Button variant="ghost" size="sm" icon={Plus} onClick={addTier}>添加档位</Button>
          </>
        ) : null}

        <div className="tier-discount">
          <label className="mini-switch-row">
            <span>满额折扣</span>
            <button
              type="button"
              role="switch"
              aria-checked={discountOn}
              className={`toggle ${discountOn ? 'is-on' : ''}`}
              onClick={() => setDiscountOn((v) => !v)}
            >
              <span className="toggle-track"><span className="toggle-label off">关</span><span className="toggle-label on">开</span><span className="toggle-knob" /></span>
            </button>
          </label>
          {discountOn ? (
            <div className="tier-row">
              <label className="tier-inline">满 <input className="control input" type="number" min="0" step="1" value={threshold} onChange={(e) => setThreshold(Math.max(0, Number(e.target.value) || 0))} /> 元</label>
              <Select value={String(rate)} onChange={(e) => setRate(Number(e.target.value))}>
                {DISCOUNT_RATE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
              <span className="tier-inline">按折扣价结算</span>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
