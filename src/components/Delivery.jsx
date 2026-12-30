import {useState} from 'react';
import {Button} from './ui.jsx';
import {addNames,clean,keyOf,isPickup,pickup,shipping,addressOf,rangeNames,unitMode} from '../lib/delivery.js';

export function AddressFields({value:d,onChange,areas=[],profile=false}){
  const patch=change=>onChange({...d,...change});
  const area=areas.find(a=>a.name===d.area);
  const buildings=area?.buildings||[];
  const mode=unitMode(area);
  const label=area?.unitLabel||'单元';
  const field=(key,label,hint,limit=40)=><label>{label}<input aria-label={label} value={d[key]||''} placeholder={hint}
    maxLength={limit} onChange={e=>patch({[key]:e.target.value})}/></label>;
  return <div className="address-fields">
    <div className="fulfill-modes" role="group" aria-label="取件方式">
      {[pickup,shipping].map(m=><button type="button" key={m} aria-pressed={m===d.method}
        onClick={()=>patch({method:m})}>{m}</button>)}
    </div>
    {d.method!==shipping&&!isPickup(d.method)&&<small>原取件方式 · {d.method}</small>}
    {(profile||!isPickup(d.method))&&field('phone','联系电话','选填',32)}
    {(profile||!isPickup(d.method))&&<>
      <label>小区<select aria-label="小区" value={d.area||''} onChange={e=>patch({area:e.target.value,building:'',unit:'',room:'',extra:''})}>
        <option value="">其他地址 · 手动填写</option>
        {d.area&&!areas.some(a=>a.name===d.area)&&<option value={d.area}>{d.area}（原地址）</option>}
        {areas.map(a=><option key={a.name}>{a.name}</option>)}
      </select></label>
      {d.area&&<>
        <label>{area?.buildingLabel||'楼栋'}<select aria-label={area?.buildingLabel||'楼栋'} value={d.building||''} onChange={e=>patch({building:e.target.value,unit:'',room:'',extra:''})}>
          <option value="">选择{area?.buildingLabel||'楼栋'}</option>
          {d.building&&!buildings.includes(d.building)&&<option value={d.building}>{d.building}（原地址）</option>}
          {buildings.map(b=><option key={b}>{b}</option>)}
        </select></label>
        {mode==='list'?<label>{label}<select aria-label={label} value={d.unit||''} onChange={e=>patch({unit:e.target.value,room:''})}>
          <option value="">不选（可选）</option>
          {d.unit&&!area.units?.includes(d.unit)&&<option value={d.unit}>{d.unit}（原地址）</option>}
          {area.units?.map(u=><option key={u}>{u}</option>)}
        </select></label>:mode==='free'?field('unit',label,'选填',20):d.unit&&
          <button type="button" className="tool-chip" onClick={()=>patch({unit:''})}>原地址 · {d.unit} ×</button>}
        {field('room','房号','如 0802',24)}
      </>}
      {field('extra',d.area?'地址补充':'详细地址',d.area?'如 北门门卫处':'填写完整地址',120)}
      {d.area&&<small>{addressOf(d)}</small>}
      {!areas.length&&<small>可在「客户与配送 → 小区管理」批量添加楼栋。</small>}
    </>}
    {!profile&&(!isPickup(d.method)||d.note)&&field('note','订单备注','如 到达后电话联系',120)}
  </div>;
}

function NumberList({title,items,initial,onSave,onSuffix}){
  const [from,start]=useState('1'),[to,end]=useState('10');
  const [suffix,setSuffix]=useState(initial),[text,setText]=useState('');
  const [pending,setPending]=useState('');
  const range=rangeNames(from,to,suffix);
  const generated=addNames(items,range.join('、'));
  const manual=addNames(items,text);
  const count=generated.length-items.length;
  return <section className="number-list">
    <strong>{title} · {items.length} 个</strong>
    <div className="number-range">
      <input aria-label={title+'起始编号'} inputMode="numeric" value={from} maxLength={5} onChange={e=>start(e.target.value.trim())}/>
      至
      <input aria-label={title+'结束编号'} inputMode="numeric" value={to} maxLength={5} onChange={e=>end(e.target.value.trim())}/>
      <select aria-label={title+'编号单位'} value={['栋','幢','座','号楼','单元','区','号',''].includes(suffix)?suffix:'custom'} onChange={e=>{const v=e.target.value==='custom'?'楼':e.target.value;setSuffix(v);if(v&&e.target.value!=='custom')onSuffix?.(v)}}>
        {['栋','幢','座','号楼','单元','区','号',''].map(s=><option key={s} value={s}>{s||'纯数字'}</option>)}
        <option value="custom">自定义</option>
      </select>
    </div>
    <label>编号后缀<input className="control input" maxLength={10} placeholder="可留空" value={suffix} onChange={e=>setSuffix(e.target.value.replace(/[,，、;；]/g,''))}/></label>
    <div><small>{range.length?range[0]+' 至 '+range.at(-1)+' · 新增 '+count+' 个':'请输入递增整数，每次最多 500 个'}</small>
      <Button size="sm" disabled={!count} onClick={()=>{onSave(generated);setPending('')}}>批量添加</Button></div>
    <div><input className="control input manual-names" placeholder="手动添加，多个用顿号隔开" maxLength={1200} value={text} onChange={e=>setText(e.target.value)}/>
      <Button size="sm" disabled={manual.length===items.length} onClick={()=>{onSave(manual);setText('');setPending('')}}>添加{title}</Button></div>
    <div className="area-chips">{items.map(b=><button className="tool-chip" key={b} onClick={()=>{
      if(pending!==b)return setPending(b);
      onSave(items.filter(item=>item!==b));setPending('');
    }}>{pending===b?'确认移除 '+b:b+' ×'}</button>)}</div>
  </section>;
}

export function Areas({areas,onSave}){
  const [selected,setSelected]=useState(areas[0]?.name||'');
  const [name,setName]=useState('');
  const [confirm,setConfirm]=useState(false);
  const active=areas.find(a=>a.name===selected);
  const duplicate=!!clean(name)&&areas.some(a=>keyOf(a.name)===keyOf(name));
  function update(patch){
    onSave(areas.map(a=>a===active?{...a,...patch}:a));setConfirm(false);
  }
  function remove(){
    if(!confirm)return setConfirm(true);
    const next=areas.filter(a=>a!==active);
    onSave(next);setSelected(next[0]?.name||'');setConfirm(false);
  }
  const defaults=active?.buildingLabel||'楼栋';
  return <div className="area-manager">
    <div><input className="control input" placeholder="新增小区名称" maxLength={48} value={name} onChange={e=>setName(e.target.value)}/>
      <Button size="sm" disabled={!clean(name)||duplicate} onClick={()=>{
        onSave([...areas,{name:clean(name),buildings:[],unitMode:'none',units:[]}]);
        setSelected(clean(name));setName('');setConfirm(false);
      }}>添加小区</Button></div>
    {duplicate&&<small>小区已存在</small>}
    {active&&<>
      <div><select className="control" aria-label="管理小区" value={selected} onChange={e=>{setSelected(e.target.value);setConfirm(false)}}>
        {areas.map(a=><option key={a.name} value={a.name}>{a.name} · {a.buildings.length} 个</option>)}
      </select><button className="customer-delete" onClick={remove}>{confirm?'确认移除整个小区':'移除小区'}</button></div>
      <label>第一级名称<input className="control input" placeholder="楼栋、单元、楼座…" maxLength={10} value={active.buildingLabel??'楼栋'} onChange={e=>update({buildingLabel:e.target.value})}/></label>
      <NumberList key={'first:'+selected} title={defaults} initial={defaults==='楼栋'?'栋':defaults} items={active.buildings} onSuffix={v=>{
        if(['楼栋','单元','楼座','区','号','号楼'].includes(defaults))update({buildingLabel:({栋:'楼栋',幢:'楼栋',座:'楼座'})[v]||v});
      }} onSave={buildings=>update({buildings})}/>
      <label>第二级地址<select aria-label="第二级地址" className="control" value={unitMode(active)} onChange={e=>update({unitMode:e.target.value})}>
        <option value="none">不使用</option><option value="free">选填 · 手动输入</option><option value="list">选填 · 从列表选择</option>
      </select></label>
      {unitMode(active)!=='none'&&<label>第二级名称<input className="control input" placeholder="单元、门、梯…" maxLength={10} value={active.unitLabel??'单元'} onChange={e=>update({unitLabel:e.target.value})}/></label>}
      {unitMode(active)==='list'&&<NumberList key={'second:'+selected} title={active.unitLabel||'单元'} initial={active.unitLabel||'单元'} items={active.units||[]} onSave={units=>update({units})}/>}
    </>}
    <p>名录即时保存。调整层级不改写已存档案和订单，已有编号自动跳过。</p>
  </div>;
}
