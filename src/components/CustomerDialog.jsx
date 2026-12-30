import {useState} from 'react';
import {UserRound,Trash2,Pencil} from 'lucide-react';
import {Button,Modal} from './ui.jsx';
import {uid} from '../lib/format.js';
import {customerFields} from '../lib/workbench.js';
import {orderDraft,clean,keyOf,editAddress,validateAddress,snapshot,forOrder,isPickup} from '../lib/delivery.js';
import {AddressFields,Areas} from './Delivery.jsx';

// 本单只编辑快照。按客户 ID 带入档案，不按姓名自动关联会员。
const numberOf=c=>c?.serial?'C'+String(c.serial).padStart(5,'0'):'';
function OrderInfo({current,customers,areas,onClose,onChange,autoPayment}){
  const [choice,setChoice]=useState('');
  const [query,setQuery]=useState('');
  const [draft,setDraft]=useState(()=>editAddress({...current.delivery,note:current.delivery?.note??current.receiveOrder?.note??''},current.phone));
  const original=customers.find(c=>c.id===current.customerId);
  const person=choice?customers.find(c=>c.id===choice):original;
  const error=isPickup(draft.method)?'':validateAddress(draft);
  const options=customers.filter(c=>c.id===choice||[numberOf(c),c.name,c.delivery?.phone,c.delivery?.address].some(v=>keyOf(v).includes(keyOf(query))));
  function select(id){
    setChoice(id);
    if(!id)return setDraft(editAddress({...current.delivery,note:current.delivery?.note??current.receiveOrder?.note??''},current.phone));
    setDraft(orderDraft(customers.find(c=>c.id===id),current));
  }
  function change(next){
    if(isPickup(draft.method)&&!isPickup(next.method)&&!draft.address&&!draft.area&&!draft.extra&&person?.delivery?.address){
      return setDraft({...person.delivery,method:next.method,phone:next.phone||person.delivery.phone,code:next.code,note:next.note});
    }
    setDraft(next);
  }
  return <Modal open title="本单信息" size="sm" className="customer-dialog" onClose={onClose} closeOnOverlay={false}
    subtitle="选择客户后设置取件方式，保存仅影响当前订单。">
    <div className="customer-picker">
      <input className="control input" placeholder="搜索客户姓名、电话或地址" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className="control" aria-label="本单客户" value={choice} onChange={e=>select(e.target.value)}>
        <option value="">当前 · {current.customer||'散客'}</option>
        <option value=":guest">散客 · 不关联档案</option>
        {options.map(c=><option key={c.id} value={c.id}>{[numberOf(c),c.name,c.member?'会员':'',c.delivery?.phone&&'尾号 '+c.delivery.phone.slice(-4)].filter(Boolean).join(' · ')}</option>)}
      </select>
      {choice&&<p>保存将替换原客户及本单联系信息。{person?.member&&autoPayment?'会员自动收款已开启。':''}</p>}
      <AddressFields value={draft} onChange={change} areas={areas}/>
      {!isPickup(draft.method)&&person?.delivery?.address&&<button className="tool-chip" onClick={()=>setDraft({...person.delivery,method:'配送',note:draft.note,code:draft.code})}>使用客户常用地址</button>}
      {error&&<p className="customer-warning">{error}</p>}
      {current.labelIssued&&<p className="customer-warning">订单页已出纸，修改后请按需补打。</p>}
      <Button variant="primary" disabled={!!error||!!(choice&&choice!==':guest'&&!person)} onClick={()=>onChange({selection:{...(choice?customerFields(person):{}),delivery:forOrder(draft)}})}>保存本单</Button>
    </div>
  </Modal>;
}

export function CustomerDialog(props){
  return props.order?<OrderInfo {...props}/>:<CustomerPicker {...props}/>;
}

function CustomerPicker({current,customers,autoPayment,onChange,onClose,manage,areas=[],onAreas}){
  const [query,setQuery]=useState('');
  const [page,setPage]=useState('list');
  const [person,setPerson]=useState({});
  const [removing,setRemoving]=useState('');
  const [pending,setPending]=useState(null);
  const [draft,setDraft]=useState(()=>editAddress());
  const matches=customers.filter(c=>[numberOf(c),c.name,c.delivery?.phone,c.delivery?.address].some(v=>keyOf(v).includes(keyOf(query))));
  const profile=page==='profile';
  const name=clean(person.name);
  const conflict=customers.some(c=>c.id!==person.id&&keyOf(c.name)===keyOf(name)&&clean(c.delivery?.phone)===clean(draft.phone));
  const error=profile&&(!name||name==='散客')?'请输入客户名称':
    validateAddress(draft);
  function edit(c){
    setPerson(c);setDraft(editAddress(c.delivery));setPage('profile');setRemoving('');
  }
  function selection(c){
    return {...customerFields(c),delivery:{...forOrder(editAddress(c?.delivery)),code:current?.delivery?.code}};
  }
  function choose(c,change={}){
    const action={...change,selection:selection(c)};
    if(current?.delivery?.address || current?.delivery?.note || current?.delivery?.phone || current?.phone){
      setPending(action);
    }else onChange(action);
  }
  function save(select){
    if(error)return;
    if(!profile)return;
    if(conflict&&!window.confirm('已有同名且电话相同或均未填的客户。确认作为不同档案保存？'))return;
    const c={...person,id:person.id||uid('c_'),name,delivery:snapshot(draft)};
    const change={[person.id?'edit':'add']:c};
    if(select)return choose(c,change);
    onChange(change);setPage('list');setQuery('');setPerson({});
  }
  return <Modal open title={manage?'客户与配送':'选择客户'} size="sm"
    className="customer-dialog" onClose={onClose} closeOnOverlay={false}
    subtitle={manage?'客户资料保存在本机，修改档案不改变已有订单。':'当前为 '+(current?.customer||'散客')+' · 切换客户会替换本单联系方式与地址。'}>
    <div className="customer-picker">
      {pending?<><p className="customer-warning">切换为「{pending.selection.customer}」将替换本单电话、地址与配送备注，原订单取件码保留。客户档案不受本单地址变更影响。</p>
        <div className="customer-buttons"><Button onClick={()=>setPending(null)}>取消</Button><Button variant="primary" onClick={()=>onChange(pending)}>确认切换</Button></div></>:<>
      {manage&&onAreas&&<div className="fulfill-modes">
        <button aria-pressed={page!=='areas'} onClick={()=>setPage(person.name!=null?'profile':'list')}>客户档案</button>
        <button aria-pressed={page==='areas'} onClick={()=>setPage('areas')}>小区管理</button>
      </div>}
      {page==='areas'?<Areas areas={areas} onSave={onAreas}/>:page==='list'?<>
        {!manage&&<button className="customer-choice" onClick={()=>choose(null)}><UserRound size={16}/> 散客 <small>无需登记</small></button>}
        <input className="control input" value={query} autoFocus maxLength={80} placeholder="搜索编号、姓名、电话、小区或房号"
          onChange={e=>{setQuery(e.target.value);setRemoving('')}}/>
        <div className="customer-list">
          {matches.map(c=><div key={c.id}>
            <button className="customer-choice" onClick={()=>manage?edit(c):choose(c)}>
              <b>{numberOf(c)} · {c.name}<span>{[c.delivery?.phone,c.delivery?.address].filter(Boolean).join(' · ')}</span></b>
              <small>{c.member?'会员':'常客'}</small>
            </button>
            <button className="customer-delete" title="编辑客户" onClick={()=>edit(c)}><Pencil size={14}/></button>
            <button className="customer-delete" title="从本机名单移除" onClick={()=>{
              if(removing!==c.id)return setRemoving(c.id);
              onChange({removeId:c.id});setRemoving('');
            }}>{removing===c.id?'确认移除':<Trash2 size={14}/>}</button>
          </div>)}
          {!matches.length&&<p>{query?'未找到匹配客户':'添加常客后，可直接带入联系电话和常用地址。'}</p>}
        </div>
        <div className="customer-buttons">
          {!manage&&clean(query)&&<Button variant="ghost" size="sm" onClick={()=>choose({name:clean(query)})}>仅本单使用</Button>}
          <Button variant="primary" size="sm" onClick={()=>edit({name:clean(query).slice(0,40)})}>新增客户</Button>
        </div>
      </>:<>
        {profile&&<>
          <input className="control input" aria-label="客户名称" placeholder="客户姓名或单位" maxLength={40} value={person.name} onChange={e=>setPerson({...person,name:e.target.value})}/>
          <label><input type="checkbox" checked={!!person.member} onChange={e=>setPerson({...person,member:e.target.checked})}/> 门店会员</label>
          <p>默认取件方式 · 自提客户也可预存地址，自提单不会打印住址。</p>
        </>}
        <AddressFields value={draft} onChange={setDraft} areas={areas} profile={profile}/>
        {error&&<p className="customer-warning">{error}</p>}
        <div className="customer-buttons">
          {profile&&<Button variant="ghost" size="sm" onClick={()=>{setPage('list');setPerson({})}}>返回</Button>}
          {profile&&<Button size="sm" disabled={!!error} onClick={()=>save(false)}>保存档案</Button>}
          {!manage&&<Button size="sm" variant="primary" disabled={!!error} onClick={()=>save(true)}>保存并选择</Button>}
        </div>
      </>}
      </>}
      {autoPayment&&<p className="customer-warning">已开启会员自动收款，选中会员后后续打印费会自动记为已收。</p>}
    </div>
  </Modal>;
}
