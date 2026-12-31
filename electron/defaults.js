'use strict';

const DEFAULT_SCHEME_ITEMS = [
  { id: 'p01', name: 'A4黑白单面', price: 1, unit: '面', color: 'mono', paper: 'A4', duplex: 'simplex', orientation: 'auto', scale: 'fit', printer: '', priceMode: 'flat', tiers: [], amountDiscount: { enabled: false, threshold: 50, rate: 0.9 } },
  { id: 'p02', name: 'A4彩色单面', price: 2, unit: '面', color: 'color', paper: 'A4', duplex: 'simplex', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p03', name: 'A4黑白双面短翻', price: 2, unit: '面', color: 'mono', paper: 'A4', duplex: 'shortEdge', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p04', name: 'A4黑白双面长翻', price: 2, unit: '面', color: 'mono', paper: 'A4', duplex: 'longEdge', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p05', name: 'A4彩色双面短翻', price: 4, unit: '面', color: 'color', paper: 'A4', duplex: 'shortEdge', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p06', name: 'A4彩色双面长翻', price: 4, unit: '面', color: 'color', paper: 'A4', duplex: 'longEdge', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p07', name: 'A3黑白单面', price: 2, unit: '面', color: 'mono', paper: 'A3', duplex: 'simplex', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p08', name: 'A3彩色单面', price: 4, unit: '面', color: 'color', paper: 'A3', duplex: 'simplex', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p09', name: 'A3黑白双面短翻', price: 4, unit: '面', color: 'mono', paper: 'A3', duplex: 'shortEdge', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p10', name: 'A3黑白双面长翻', price: 4, unit: '面', color: 'mono', paper: 'A3', duplex: 'longEdge', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p11', name: 'A3彩色双面短翻', price: 8, unit: '面', color: 'color', paper: 'A3', duplex: 'shortEdge', orientation: 'auto', scale: 'fit', printer: '' },
  { id: 'p12', name: 'A3彩色双面长翻', price: 8, unit: '面', color: 'color', paper: 'A3', duplex: 'longEdge', orientation: 'auto', scale: 'fit', printer: '' },
];

function createDefaultState() {
  return {
    version: 2,
    settings: {
      autoArchive: false,
      deliveryAreas: [],
      autoLabel: false,
      labelOrder: 'first',
      autoPayment: false,
      removeAfterPrint: false,
      deleteAfterScan: false,
      splitReminder: true,
      splitHours: 12,
      duplicateHighlight: true,
      shortcuts: true,
      autoStart: false,
      watchDir: '',
      watchPaused: false,
      colorFixVersion: 0,
      receiveDir: '',
      officeEngine: 'auto',
      erpEnabled: false,
      erpEndpoint: '',
      erpToken: '',
      erpAutoSync: false,
      printerIndexes: {},
      printColumnWidths: null,
      pdfAsImage: false,
      pdfDpi: 300,
      printerAssignVersion: 0,
      printTableWidth: 1860,
      receiveEnabled: true,
      receivePort: 18666,
      mobileAccessNotice: false,
      mobileMacBlock: false,
      mobileSchemeId: '',
      mobilePriceList: true,
      mobileAutoQuote: true,
      receiveTls: { enabled: false, hostname: '', certPath: '', keyPath: '' },
      alwaysOnTop: false,
      quickAlwaysOnTop: false,
      updateCheck: true,
      updateSkipVersion: '',
      simulatePrint: false,
      labelPrinter: '',
      labelPaper: 'A4',
      labelOrientation: 'portrait',
      labelWidth: 210,
      labelHeight: 297,
      labelScale: 1,
      labelPosition: 'center',
      labelShopName: '墨印',
      labelFooter: '扫码查看订单 · 凭单取件',
      security: { enabled: false, credential: null, questions: [], onboardingDone: false },
      bindings: [
        { id: 'none', name: '不装订', price: 0, options: [] },
        { id: 'staple', name: '订书机', price: 1, options: [] },
        { id: 'clip', name: '回形针', price: 0.5, options: [] },
        {
          id: 'glue_leather', name: '皮纹纸胶装', price: 8, randomOption: true, cover: true,
          options: [{ id: 'lc-black', name: '黑色皮纹', price: 0 }, { id: 'lc-blue', name: '深蓝皮纹', price: 0 }, { id: 'lc-brown', name: '棕色皮纹', price: 0 }],
        },
        {
          id: 'glue_coated', name: '铜版纸胶装', price: 10, randomOption: false, cover: true,
          options: [{ id: 'none', name: '不覆膜', price: 0 }, { id: 'gloss', name: '覆光膜', price: 2 }, { id: 'matte', name: '覆亚光膜', price: 2 }],
        },
      ],
    },
    schemes: [
      {
        id: 'default',
        name: '默认打印价格',
        items: DEFAULT_SCHEME_ITEMS.map((item) => ({ ...item })),
      },
    ],
    activeSchemeId: 'default',
    slots: DEFAULT_SCHEME_ITEMS.map((item) => item.id),
    stacks: [],
    payments: [],
    tasks: [],
    customers: [],
    counters: { serial: 1, totalRevenue: 0 },
    quick: {
      customer: '散客',
      amount: 0,
      copies: 1,
      count: 0,
      printedAt: 0,
    },
    recentStackIds: [],
    selectedStackId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function normalizeState(input) {
  const base = createDefaultState();
  if (!input || typeof input !== 'object') return base;
  const state = {
    ...base,
    ...input,
    settings: { ...base.settings, ...(input.settings || {}) },
    counters: { ...base.counters, ...(input.counters || {}) },
    quick: { ...base.quick, ...(input.quick || {}) },
  };
  state.schemes = Array.isArray(input.schemes) && input.schemes.length ? input.schemes : base.schemes;
  // 升级旧多价表、删除公开方案时不自行改用另一套价格。
  const settings = state.settings;
  settings.watchDirs = Array.isArray(settings.watchDirs)
    ? settings.watchDirs.filter(dir => typeof dir === 'string' && dir)
    : settings.watchDir ? [settings.watchDir] : [];
  if (state.schemes.length>1 && !state.schemes.some(s=>s.id && s.id===state.settings.mobileSchemeId)) {
    Object.assign(state.settings,{mobileSchemeId:'',mobilePriceList:false,mobileAutoQuote:false});
  }
  if(state.schemes.length===1) state.settings.mobileSchemeId='';
  state.customers = Array.isArray(input.customers) ? input.customers.filter((c) => c?.id && typeof c.name === 'string') : [];
  // 保留已分配号码，旧档案从最早建立的开始补号。删除档案不回收号码。
  const seen = new Set();
  let serial = Number.isSafeInteger(state.customerSerial) ? Math.max(0,state.customerSerial) : 0;
  for (const c of state.customers) if(Number.isSafeInteger(c.serial)) serial=Math.max(serial,c.serial);
  state.customers = state.customers.slice().reverse().map(c=>{
    const n = Number.isSafeInteger(c.serial) && c.serial>0 && !seen.has(c.serial) ? c.serial : ++serial;
    seen.add(n);
    return {...c,serial:n};
  }).reverse();
  state.customerSerial = serial;
  const areas=state.settings.deliveryAreas;
  state.settings.deliveryAreas=Array.isArray(areas)?areas.filter(a=>typeof a?.name==='string'&&Array.isArray(a.buildings))
    .map(a=>({name:a.name,buildings:a.buildings.filter(b=>typeof b==='string'),
      buildingLabel:a.buildingLabel||'楼栋',unitLabel:a.unitLabel||'单元',
      unitMode:['none','list'].includes(a.unitMode)?a.unitMode:'free',
      units:Array.isArray(a.units)?a.units.filter(u=>typeof u==='string'):[]})):[];
  state.stacks = Array.isArray(input.stacks) ? input.stacks : [];
  state.payments = Array.isArray(input.payments) ? input.payments : [];
  state.tasks = Array.isArray(input.tasks) ? input.tasks.slice(0, 120) : [];
  state.slots = Array.isArray(input.slots) && input.slots.length === 12 ? input.slots : base.slots;
  state.recentStackIds = Array.isArray(input.recentStackIds) ? input.recentStackIds.slice(0, 12) : [];
  return state;
}

module.exports = { createDefaultState, normalizeState, DEFAULT_SCHEME_ITEMS };
