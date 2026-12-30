import {fileMatchesItem} from './specs.js';

// Scheme copies have different item IDs. Do not silently change paper, color or duplex.
export function stackScheme(state,stack){
  const all=state?.schemes||[];
  return all.find(s=>s.id===stack?.schemeId) ||
    (!stack?.schemeId && stack?.itemId && all.find(s=>s.items.some(i=>i.id===stack.itemId))) ||
    all.find(s=>s.id===state?.activeSchemeId)||all[0];
}
export function schemeLocked(s){
  return !!(s.archived||s.printedAt||s.labelIssued||s.labelCharged||s.frozenAmount>0||
    s.files?.some(f=>f.lastTicket||f.printedAt||f.printed>0));
}
export function repriceStack(stack,source,target,selected){
  if(schemeLocked(stack))throw Error('订单已出单或已打印，保留原计价记录');
  if(!target?.items.length)throw Error('该方案没有打印档位');
  function match(id){
    const old=source.items.find(i=>i.id===id);
    if(!old)throw Error('原档位已移除，请先重新选择档位');
    const candidates=target.items.filter(i=>i.paper===old.paper&&i.color===old.color&&
      (i.duplex||'simplex')===(old.duplex||'simplex'));
    if(candidates.length===1)return candidates[0].id;
    const named=candidates.filter(i=>i.name===old.name);
    if(named.length===1)return named[0].id;
    throw Error('目标方案无法唯一匹配「'+old.name+'」，请检查规格及档位名称');
  }
  const files=stack.files.map(f=>{
    if(f.role==='cover')return f;
    if(f.configId)return {...f,configId:match(f.configId)};
    if(f.requestedPaper&&!target.items.some(i=>fileMatchesItem(f,i)))throw Error('新方案缺少 '+f.name+' 的打印规格');
    return f;
  });
  const old=selected||stack.itemId||source.items[0]?.id;
  const itemId=old&&files.some(f=>f.role!=='cover'&&!f.configId&&!f.requestedPaper)?match(old):
    target.items.find(i=>files.some(f=>fileMatchesItem(f,i)===true))?.id||files.find(f=>f.configId)?.configId||target.items[0].id;
  return {...stack,files,itemId,schemeId:target.id,quoteAmount:null,updatedAt:Date.now()};
}
