'use strict';

/**
 * Build the exact physical page order for one print job.
 * Page indexes refer to the rendered images; -1 is a blank page used to keep
 * each collated copy starting on a fresh sheet when duplex is enabled.
 */
function buildPrintOrder(pageCount, copies, collate, duplex) {
  const pages = Math.max(0, Math.floor(Number(pageCount) || 0));
  const count = Math.max(1, Math.min(99, Math.floor(Number(copies) || 1)));
  if (!pages) return [];
  const collateOn = collate !== false;
  const duplexOn = typeof duplex === 'string' && duplex !== '' && duplex !== 'simplex';
  const order = [];
  if (collateOn) {
    for (let copy = 0; copy < count; copy += 1) {
      for (let page = 0; page < pages; page += 1) order.push(page);
      if (duplexOn && pages % 2 === 1 && copy < count - 1) order.push(-1);
    }
  } else if (duplexOn) {
    // Copies of one physical sheet must keep its front and back together.
    for (let front = 0; front < pages; front += 2) {
      for (let copy = 0; copy < count; copy += 1) {
        order.push(front);
        if (front + 1 < pages) order.push(front + 1);
        else if (copy < count - 1) order.push(-1);
      }
    }
  } else {
    for (let page = 0; page < pages; page += 1) {
      for (let copy = 0; copy < count; copy += 1) order.push(page);
    }
  }
  return order;
}

/** Expand per-source-page orientations so every printed/blank page has one. */
function buildOrientationOrder(order, orientations, fallbackLandscape = false) {
  const list = Array.isArray(orientations) ? orientations : [];
  let previous = !!fallbackLandscape;
  return (order || []).map((page) => {
    if (page >= 0 && list.length) {
      previous = !!list[Math.min(page, list.length - 1)];
    }
    return previous;
  });
}

// 先按双面规则配成纸张，再拆为两个单面任务。奇数页末张也需要空背，避免下一份错位。
function manualOrder(pages,copies,collate,side){
  if(!['front','back','reverse'].includes(side))throw new Error('无效的手动双面请求');
  const paired=buildPrintOrder(pages,copies,collate,'longEdge');
  if(paired.length%2)paired.push(-1);
  const order=paired.filter((_,i)=>i%2===(side==='front'?0:1));
  return side==='reverse'?order.reverse():order;
}

module.exports = { manualOrder, buildPrintOrder, buildOrientationOrder };
