/**
 * MoPrint ERP adapter.
 *
 * This is a deliberately small, stable interface so an ERP connector can be
 * added without touching the print pipeline. Implement these methods against
 * your own ERP and keep the payload shape below.
 */

export class ErpAdapter {
  constructor(settings = {}) {
    this.endpoint = String(settings.erpEndpoint || '').replace(/\/+$/, '');
    this.token = settings.erpToken || '';
    this.enabled = !!settings.erpEnabled && !!this.endpoint;
    this.timeout = 6000;
  }

  async request(path, body) {
    if (!this.enabled) return { ok: false, skipped: true, reason: 'ERP 未启用' };
    try {
      const res = await window.cloudPrint.erpRequest({
        url: `${this.endpoint}${path}`,
        method: 'POST',
        token: this.token,
        body,
      });
      return res;
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    } finally {
      // timeout is enforced by the main-process bridge
    }
  }

  /**
   * order: {
   *   id, title, customer, pages, amount, payment,
   *   printedAt, files: [{ name, pages, copies }]
   * }
   */
  pushOrder(order) {
    return this.request('/moprint/orders', order);
  }

  /**
   * payment: { id, type: 'payment'|'charge'|'refund', amount, stackId, note, time }
   */
  pushPayment(payment) {
    return this.request('/moprint/payments', payment);
  }

  /**
   * query: { keyword } -> { items: [{ id, name, phone, balance }] }
   */
  fetchCustomer(query) {
    return this.request('/moprint/customers/search', query);
  }

  // 仅供门店主动对接。档案与订单分开，调用方须明确选择是否携带联系方式。
  upsertCustomer(customer,{includeContact=false}={}) {
    if(!customer?.id || !customer.name?.trim())return Promise.resolve({ok:false,error:'缺少本地客户编号或姓名'});
    const data={id:customer.id,name:customer.name.trim(),member:!!customer.member};
    if(includeContact){
      if(!this.enabled)return Promise.resolve({ok:false,skipped:true,reason:'ERP 未启用'});
      if(!this.endpoint.startsWith('https://'))return Promise.resolve({ok:false,error:'客户联系方式同步需要 HTTPS'});
      const {phone,method,area,building,unit,room,extra,address}=customer.delivery||{};
      data.phone=phone||'';
      data.delivery={method,area,building,unit,room,extra,address};
    }
    return this.request('/moprint/customers/upsert',data);
  }

  testConnection() {
    return this.request('/moprint/ping', { at: Date.now() });
  }
}

export function createErpAdapter(settings) {
  return new ErpAdapter(settings);
}
