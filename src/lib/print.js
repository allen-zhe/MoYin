import { preparePdfPages, fileRevision, renderPdfPages, renderImagePage, isPdf, isImage, isOffice, toLocalUrl } from './pdf.js';
import { filePages, parsePageRange } from './format.js';
import { VIRTUAL_PDF_NAME } from './virtualPrinter.js';

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const PAPER_MM = {
  A4: { w: 210, h: 297 },
  A3: { w: 297, h: 420 },
  B5: { w: 182, h: 257 },
  A5: { w: 148, h: 210 },
  Letter: { w: 215.9, h: 279.4 },
  '5寸': { w: 89, h: 127 },
  '6寸': { w: 102, h: 152 },
  '7寸': { w: 127, h: 178 },
  '8寸': { w: 152, h: 203 },
};

export function paperSize(item, landscape) {
  const paper = PAPER_MM[item?.paper] || PAPER_MM.A4;
  return landscape ? { w: paper.h, h: paper.w } : { ...paper };
}

// Default merge policy: images may be merged into one job (same paper size,
// no document boundaries), but any PDF/text file must be sent as its own job
// so an odd-page PDF and an even-page PDF never get concatenated.
export function shouldMergePrint(files) {
  const list = files || [];
  return list.length > 0 && list.every((f) => isImage(f));
}

async function renderTextPages(file, item, dpi = 300) {
  const res = await window.cloudPrint.readFile(file.path);
  if (!res?.ok) throw new Error('文本读取失败');
  const text = new TextDecoder('utf-8').decode(res.data);
  const factor = Math.max(1, Number(dpi) / 150);
  const width = Math.round(1240 * factor);
  const height = Math.round(1754 * factor);
  const margin = Math.round(100 * factor);
  const fontSize = Math.round(28 * factor);
  const lineHeight = Math.round(44 * factor);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const pages = [];
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#1d1d1f';
  ctx.font = `${fontSize}px "Microsoft YaHei", sans-serif`;
  let y = margin + fontSize;
  for (const raw of text.split(/\r?\n/)) {
    const chars = [...raw];
    let line = '';
    for (const ch of chars) {
      const test = line + ch;
      if (ctx.measureText(test).width > width - margin * 2) {
        ctx.fillText(line, margin, y);
        y += lineHeight;
        line = ch;
        if (y > height - margin) {
          pages.push({ dataUrl: canvas.toDataURL('image/png'), width, height, blank: false, coverage: 0.06 });
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
          ctx.fillStyle = '#1d1d1f'; ctx.font = `${fontSize}px "Microsoft YaHei", sans-serif`;
          y = margin + fontSize;
        }
      } else line = test;
    }
    ctx.fillText(line, margin, y);
    y += lineHeight;
    if (y > height - margin) {
      pages.push({ dataUrl: canvas.toDataURL('image/png'), width, height, blank: false });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#1d1d1f'; ctx.font = `${fontSize}px "Microsoft YaHei", sans-serif`;
      y = margin + fontSize;
    }
  }
  if (!pages.length || y > margin + fontSize) pages.push({ dataUrl: canvas.toDataURL('image/png'), width, height, blank: false });
  return pages;
}

export async function renderFilePages(file, item, { dpi = 300, range = '', onProgress } = {}) {
  if (dpi === 'auto') dpi = isImage(file) ? 600 : 300;
  const ext = String(file.ext || '').toLowerCase();
  if (ext === 'pdf') {
    return renderPdfPages(file.path, { revision: fileRevision(file), dpi, range, onPage: (n, total) => onProgress?.(n, total) });
  }
  if (isOffice(file)) {
    let pdfPath = file.convertedPdf;
    if (!pdfPath) {
      const res = await window.cloudPrint.convertOffice(file.path);
      if (!res?.ok) throw new Error(res?.error || 'Office 文档转换失败');
      pdfPath = res.pdfPath;
    }
    return renderPdfPages(pdfPath, { revision: fileRevision(file), dpi, range, onPage: (n, total) => onProgress?.(n, total) });
  }
  if (ext === 'txt') {
    const pages = await renderTextPages(file, item, dpi);
    return parsePageRange(range, pages.length).map((n) => pages[n - 1]);
  }
  if (isImage(file)) {
    if (!parsePageRange(range, 1).length) return [];
    return [await renderImagePage(file.path, dpi, fileRevision(file))];
  }
  throw new Error(`暂不支持 ${ext.toUpperCase()} 格式，请先转为 PDF 或图片。`);
}

export async function preparePrint(files, item, options = {}) {
  const { copies = 1, pageRange = '', skipBlank = false, onProgress, dpi = 300 } = options;
  const nativePdf = !options.pdfAsImage && item.printer !== VIRTUAL_PDF_NAME;
  const dpiFor = (file) => {
    if (dpi === 'auto') return isImage(file) ? 600 : 300;
    const n = Number(dpi);
    return Number.isFinite(n) && n > 0 ? n : 300;
  };
  const pages = [];
  const fileSummaries = [];
  let coverageWeight = 0;
  let coverageArea = 0;

  for (let fi = 0; fi < files.length; fi += 1) {
    const file = files[fi];
    onProgress?.({ stage: 'render', fileIndex: fi, fileCount: files.length, name: file.name, percent: Math.round((fi / files.length) * 70) });
    let rendered = [];
    try {
      const progress = (n, total) => onProgress?.({
        stage: 'render', fileIndex: fi, fileCount: files.length, name: file.name,
        page: n, pageTotal: total, percent: Math.round(((fi + n / Math.max(1, total)) / files.length) * 70),
      });
      // 转换器按源文件版本复用缓存。送印校验必须使用生成的 PDF 自身的大小和时间。
      let source = file;
      if (nativePdf && isOffice(file)) {
        const pdf = await window.cloudPrint.convertOffice(file.path);
        if (!pdf?.ok || !pdf.pdfPath) throw new Error(pdf?.error || 'Office 文档转换失败');
        source = { ext:'pdf', path:pdf.pdfPath, size:pdf.size, mtime:pdf.mtime };
      }
      rendered = nativePdf && isPdf(source)
        ? await preparePdfPages(source, pageRange, skipBlank, progress)
        : await renderFilePages(file, item, { dpi: dpiFor(file), range: pageRange, onProgress: progress });
    } catch (err) {
      throw new Error(`${file.name}：${err.message}`);
    }
    const filtered = skipBlank ? rendered.filter((p) => !p.blank) : rendered;
    if (!filtered.length) continue;
    fileSummaries.push({ ...file, printedPages: filtered.length });
    for (const p of filtered) {
      // 实际大小以点（1/72 英寸）跨进程传递，不能用取决于渲染 DPI 的画布宽度。
      // PDF 原生单位为点，文本按 A4 排版，普通图片按 96 像素每英寸换算。
      const widthPt = isImage(file) ? p.width * 72 / 96 : file.ext === 'txt' ? 210 * 72 / 25.4 : p.width;
      pages.push({ ...p, widthPt });
      const area = (p.width || 1) * (p.height || 1);
      coverageWeight += (p.coverage || 0) * area;
      coverageArea += area;
    }
  }

  if (!pages.length) return { pages: 0, files: [] };
  const forced = item.orientation === 'landscape' ? true : item.orientation === 'portrait' ? false : null;
  const orientations = pages.map((p) => forced === null ? (p.width > p.height * 1.12) : forced);
  const landscape = orientations[0];
  const size = paperSize(item, landscape);
  const pageCss = `${size.w}mm ${size.h}mm`;
  const objectFit = item.scale === 'fill' ? 'cover' : item.scale === 'actual' ? 'none' : 'contain';
  // 混合任务保持每页索引，原生 PDF 不传图片，也不能误走空白 HTML 回退。
  const pdfPages = pages.some((p) => p.pdf) ? pages.map((p) => p.pdf || null) : null;
  const html = pdfPages ? '' : `<!doctype html>
<html><head><meta charset="utf-8"><title>打印</title>
<style>
  @page { size: ${pageCss}; margin: 0; }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:#fff}
  .sheet{width:${size.w}mm;height:${size.h}mm;page-break-after:always;break-after:page;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#fff;position:relative}
  .sheet:last-child{page-break-after:auto;break-after:auto}
  .sheet img{width:100%;height:100%;object-fit:contain;display:block}
  .sheet .num{position:absolute;right:4mm;bottom:2.5mm;font:9pt "Microsoft YaHei",sans-serif;color:#8a8a8a}
  @media print{.sheet{page-break-inside:avoid}}
</style></head><body>
${pages.map((p, i) => `<div class="sheet"><img src="${p.dataUrl}" alt="" style="object-fit:${objectFit};${item.scale === 'actual' ? 'width:auto;height:auto;max-width:100%;max-height:100%' : ''}"><span class="num">${i + 1}</span></div>`).join('')}
</body></html>`;

  return {
    html,
    pages: pages.length,
    files: fileSummaries,
    paper: item.paper || 'A4',
    landscape,
    orientations,
    widthsPt: pages.map((page) => page.widthPt),
    pageCss,
    copies: Math.max(1, Number(copies) || 1),
    coverage: pdfPages && !skipBlank ? null : coverageArea ? coverageWeight / coverageArea : 0,
    pdfPages,
    images: pages.map((p) => p.dataUrl || null),
  };
}

export function sheetsToHtml(sheets, paper, landscape) {
  const size = paperSize({ paper }, landscape);
  const pageCss = `${size.w}mm ${size.h}mm`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page{size:${pageCss};margin:0}
  *{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}
  .sheet{width:${size.w}mm;height:${size.h}mm;page-break-after:always;break-after:page;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#fff}
  .sheet:last-child{page-break-after:auto;break-after:auto}.sheet img{width:100%;height:100%;object-fit:contain;display:block}
  </style></head><body>${sheets.map((s) => `<div class="sheet"><img src="${s.dataUrl}" alt=""></div>`).join('')}</body></html>`;
}

export async function executePrint({ html, images, pdfPages, orientations, widthsPt, item, copies, paper, landscape, simulate, jobId, label, collate, manualSide }) {
  const collateOn = collate !== false;
  if (item?.printer === VIRTUAL_PDF_NAME) {
    return window.cloudPrint.exportPdf({
      images,
      orientations,
      widthsPt,
      collate: collateOn,
      copies,
      pageSize: paper || item.paper || 'A4',
      landscape: !!landscape,
      item,
      label,
    });
  }
  if (pdfPages && !window.cloudPrint.printImages) throw new Error('原生打印组件不可用，请选择作为图片打印。');
  if (images?.length && window.cloudPrint.printImages) {
    const result = await window.cloudPrint.printImages({
      images, pdfPages, manualSide,
      widthsPt,
      jobId,
      deviceName: item.printer || '',
      item,
      copies,
      pageSize: paper || item.paper || 'A4',
      duplex: item.duplex || 'simplex',
      color: item.color !== 'mono',
      landscape: !!landscape,
      orientations: orientations || [],
      devmode: item.devmode || '',
      collate: collateOn,
      simulate: !!simulate,
    });
    if (result && result.ok) return result;
    if (pdfPages) return { ok:false, error: result?.error || 'PDF 打印失败，请核对打印队列后再重试。' };
    if (result && result.fallback) {
      // C# helper unavailable: fall through to Chromium printing.
    } else if (result && !result.ok) {
      return result;
    }
  }
  return window.cloudPrint.printHtml({
    html,
    jobId,
    deviceName: item.printer || '',
    item,
    copies,
    pageSize: paper || item.paper || 'A4',
    duplex: item.duplex || 'simplex',
    landscape: !!landscape,
    collate: collateOn,
    simulate: !!simulate,
  });
}

export function previewUrl(file) {
  if (!file) return '';
  if (isImage(file)) return toLocalUrl(file.path);
  return '';
}

export function filePageLabel(file) {
  if (String(file.ext).toLowerCase() === 'pdf') return `${filePages(file)} 页`;
  return '1 页';
}
