// 地址以文字快照保存在档案和订单中，维护小区名录不会改写既有地址。
export const pickup='到店自提';
export const shipping='配送';
export const isPickup=method=>!method || ['自取','自提',pickup].includes(method);
export const clean=value=>String(value??'').trim();
export const keyOf=value=>clean(value).normalize('NFKC').toLowerCase();
export const addressOf=d=>[d.area,d.building,d.unit,d.room,d.extra].map(clean).filter(Boolean).join(' ');
export function validateAddress(d){
  if(d.area && (!d.building || !clean(d.room)))return '请选择楼栋并填写房号';
  if(!isPickup(d.method) && !addressOf(d))return '配送需要填写小区地址或详细地址';
  return '';
}
export function editAddress(d={},phone=''){
  return {...d,phone:d.phone??phone,method:!d.method&&d.address?shipping:isPickup(d.method)?pickup:d.method,
    extra:d.extra??(d.area?'':d.address||'')};
}
export function snapshot(d){
  const info={...d,phone:clean(d.phone),room:clean(d.room),unit:clean(d.unit),extra:clean(d.extra)};
  return {...info,address:addressOf(info)};
}
export function forOrder(d){
  // 自提单不得将常用住址带到纸面或搜索结果。
  if(isPickup(d.method))return {method:pickup,phone:clean(d.phone),code:d.code,note:d.note};
  return snapshot(d);
}
export function addNames(existing,input){
  const names=new Map(existing.map(x=>[keyOf(x),x]));
  for(const text of input.split(/[,，、;；\n]+/)){
    const name=clean(text);
    if(name&&!names.has(keyOf(name)))names.set(keyOf(name),name);
  }
  return [...names.values()];
}

export function fulfillment(d){
  if(!d?.method && d?.address)return shipping;
  return isPickup(d?.method)?pickup:d.method;
}
export function matchesDelivery(d,filter){
  if(!filter)return true;
  const collect=fulfillment(d)===pickup;
  if(filter==='pickup')return collect;
  return !collect && (filter==='ship'||filter==='area:'+d?.area);
}

// 编号按用户输入的起始宽度保留前导零，限制单次生成量避免误输入卡住窗口。
export function rangeNames(from,to,suffix){
  if(!/^\d{1,5}$/.test(from)||!/^\d{1,5}$/.test(to)||+to<+from||+to-+from>=500)return [];
  const width=from.startsWith('0')?from.length:1;
  return Array.from({length:+to-+from+1},(_,i)=>String(+from+i).padStart(width,'0')+clean(suffix));
}
export function unitMode(area){
  return area?.unitMode||'free';
}
export function orderDraft(person,current){
  const info=editAddress(person?.delivery);
  return {...info,code:current?.delivery?.code,note:''};
}
