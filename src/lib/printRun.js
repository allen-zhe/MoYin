import { billingCount } from './format.js';
import { totalForCount } from './pricing.js';

// 独立任务不能共用一张纸的正反面。先逐任务算张数，再合计套用阶梯价，最后乘份数。
export function printCost(batchPages, item, copies) {
  const count = batchPages.reduce((sum, pages) => sum + billingCount(pages, item), 0);
  return { count, amount: Math.round(totalForCount(count, item) * copies * 100) / 100 };
}

/**
 * prepare 可以提前渲染，submit 必须按文件顺序串行执行。
 * sent 只收录队列确认过的文件，跳空白和页码筛选可能使其少于输入。
 * 失败或取消也要返回前面已经提交的回执，调用方据此计费并提示补打。
 */
export async function runBatches(batches, prepare, submit) {
  const sent = [];
  const pages = [];
  const paths = [];
  let result;
  let coverageSum = 0;
  let coverageKnown = true;
  let error = '';
  let canceled = false;
  // 提前准备下一批。当前批取消后可能无人 await 下一批，先挂错误处理。
  // 返回原 Promise，正常进入下一轮时仍能捕获并报告渲染失败。
  const start = (index) => {
    const pending = Promise.resolve().then(() => prepare(batches[index], index));
    pending.catch(() => {});
    return pending;
  };
  let pending = start(0);
  for (let i = 0; i < batches.length; i++) {
    try {
      const prepared = await pending;
      pending = i + 1 < batches.length ? start(i + 1) : null;
      if (!prepared.pages) continue;
      const response = await submit(prepared, i);
      if (response?.canceled) { canceled = true; break; }
      if (!response?.ok) throw new Error(response?.error || '打印失败');
      result = response;
      if (result.virtual && result.pdfPath) paths.push(result.pdfPath);
      sent.push(...prepared.files);
      pages.push(prepared.pages);
      if (prepared.coverage === null) coverageKnown = false;
      coverageSum += (prepared.coverage || 0) * prepared.pages;
    } catch (err) {
      error = batches[i].map((f) => f.name).join('、') + ' 提交失败，' + (err.message || String(err));
      break;
    }
  }
  const totalPages = pages.reduce((sum, n) => sum + n, 0);
  if (!totalPages && !error && !canceled) error = '没有可打印的页面，请检查页码范围和跳过空白页设置。';
  const remaining = batches.flat().length - sent.length;
  const message = [error || (canceled ? '已取消' : ''), remaining && sent.length
    ? '已提交 ' + sent.length + ' 个文件，另有 ' + remaining + ' 个未提交。请核对记录后再补打。' : ''].filter(Boolean).join(' ');
  return { sent, pages, totalPages, coverage: !coverageKnown ? null : totalPages ? coverageSum / totalPages : 0,
    paths, result, canceled, error, message, remaining };
}
