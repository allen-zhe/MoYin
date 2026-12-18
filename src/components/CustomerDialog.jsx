import { useState } from 'react';
import { UserRound, Trash2 } from 'lucide-react';
import { Button, Modal } from './ui.jsx';
import { uid } from '../lib/format.js';
import { customerFields } from '../lib/workbench.js';

export function CustomerDialog({ current, customers, autoPayment, onChange, onClose }) {
  const [query, setQuery] = useState('');
  const [member, setMember] = useState(false);
  const [removing, setRemoving] = useState('');
  const name = query.trim();
  const matches = customers.filter((c) => c.name.toLowerCase().includes(name.toLowerCase()));
  const canSave = name && name !== '散客' && !matches.some((c) => c.name.toLowerCase() === name.toLowerCase());
  const select = (person) => onChange({ selection: customerFields(person) });
  const save = () => {
    if (!canSave) return;
    const person = { id: uid('c_'), name, member };
    onChange({ add: person, selection: customerFields(person) });
  };
  return (
    <Modal open title="选择客户" size="sm" className="customer-dialog" onClose={onClose}
      subtitle={'当前为 ' + (current?.customer || '散客') + ' · 名单保存在本机，移除后保留历史订单。'}>
      <div className="customer-picker">
        <button className="customer-choice" onClick={() => select(null)}><UserRound size={16} /> 散客 <small>无需登记</small></button>
        <input className="control input" value={query} autoFocus maxLength={40} placeholder="搜索常客，或输入新客户名称"
          onChange={(e) => { setQuery(e.target.value); setRemoving(''); setMember(false); }} />
        <div className="customer-list">
          {matches.map((c) => (
            <div key={c.id}>
              <button className="customer-choice" onClick={() => select(c)}>
                <b>{c.name}</b><small>{c.member ? '会员' : '常客'}</small>
              </button>
              <button className="customer-delete" title="从本机名单移除" onClick={() => {
                if (removing !== c.id) return setRemoving(c.id);
                onChange({ removeId: c.id });
                setRemoving('');
              }}>{removing === c.id ? '确认移除' : <Trash2 size={14} />}</button>
            </div>
          ))}
          {!matches.length && !name && <p>输入姓名或单位名称，保存后下次可直接选择。</p>}
        </div>
        {canSave && <>
          <label><input type="checkbox" checked={member} onChange={(e) => setMember(e.target.checked)} /> 保存为门店会员</label>
          <div className="customer-buttons">
            <Button variant="ghost" size="sm" onClick={() => select({ name })}>仅本单使用</Button>
            <Button variant="primary" size="sm" onClick={save}>保存为{member ? '会员' : '常客'}并选择</Button>
          </div>
        </>}
        {autoPayment && <p className="customer-warning">已开启会员自动收款。选中会员后，后续堆叠打印费会自动记为已收，请核实线下收款。</p>}
      </div>
    </Modal>
  );
}
