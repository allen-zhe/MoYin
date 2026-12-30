import {forOrder} from './delivery.js';
import { uid } from './format.js';

// One multipart submission belongs to one customer, irrespective of upload time.
export function addPhoneOrder(state, files, contact, order, id = uid('s_')) {
  if (!state || !files?.length) return state;
  const known = new Set(state.stacks.flatMap((s) => (s.files || []).map((f) => f.id)));
  const fresh = files.filter((f) => !known.has(f.id));
  if (!fresh.length) return state;
  const now = order?.createdAt || Date.now();
  const date = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  const dateLabel = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  const who = contact?.name || contact?.nickname || '手机传输';
  const scheme = state.schemes.find(s=>s.id===order?.schemeId) || state.schemes.find((s) => s.id === state.activeSchemeId) || state.schemes[0];
  const stack = {
    id, browserId:contact?.browserId, title: who + ' ' + dateLabel, customer: contact?.name || contact?.nickname || '散客', phone: contact?.phone || '',
    // 只在店内保留该单的地址，离线恢复也使用提交时的快照。
    delivery:contact?.delivery?forOrder({...contact.delivery,phone:contact.phone,note:order?.note??contact.note}):undefined,
    folder: String(fresh[0].path || '').replace(/[\\/][^\\/]+$/, ''), files: fresh, source: 'receive',
    manual: false, createdAt: now, updatedAt: now, archived: false, payment: 'none',
    schemeId:scheme?.id, itemId: order?.itemId || scheme?.items?.[0]?.id || '',
    requestedPaper: order?.paper || contact?.paper || '', requestedColor: order?.color || contact?.color || '',
    receiveOrder: order || null, quoteAmount: order?.amount ?? null,
  };
  return {
    ...state, stacks: [stack, ...state.stacks],
  };
}
