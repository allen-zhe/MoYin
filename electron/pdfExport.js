const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { buildPrintOrder, buildOrientationOrder } = require('./printOrder');

const PAPER_POINTS = {
  A3: [841.89, 1190.55],
  A4: [595.28, 841.89],
  B5: [515.91, 728.50],
  A5: [419.53, 595.28],
  LETTER: [612, 792],
  '5寸': [252, 360],
  '6寸': [288, 432],
  '7寸': [360, 504],
  '8寸': [432, 576],
};

function decodeDataUrl(dataUrl) {
  const text = String(dataUrl || '');
  const comma = text.indexOf(',');
  if (comma < 0) throw new Error('页面图像格式无效');
  const meta = text.slice(0, comma);
  const bytes = Buffer.from(text.slice(comma + 1), 'base64');
  return { bytes, mime: /jpe?g/i.test(meta) ? 'image/jpeg' : 'image/png' };
}

async function exportImagesPdf(job, filePath) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('墨印 PDF 检查');
  pdf.setProducer('墨印 MoPrint');
  pdf.setCreator('墨印 MoPrint');

  const images = Array.isArray(job.images) ? job.images : [];
  if (!images.length) throw new Error('没有可导出的页面。');

  const paper = String(job.pageSize || job.item?.paper || 'A4').toUpperCase();
  const base = PAPER_POINTS[paper] || PAPER_POINTS.A4;
  const order = buildPrintOrder(images.length, job.copies, job.collate, job.duplex || job.item?.duplex);
  const orientations = buildOrientationOrder(order, job.orientations, job.landscape);
  const embedded = new Map();
  for (let pageNo = 0; pageNo < order.length; pageNo++) {
    const index = order[pageNo];
    const [width, height] = orientations[pageNo] ? [base[1], base[0]] : base;
    const page = pdf.addPage([width, height]);
    if (index < 0) continue;
    if (!embedded.has(index)) {
      const { bytes, mime } = decodeDataUrl(images[index]);
      embedded.set(index, mime === 'image/jpeg' ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes));
    }
    const image = embedded.get(index);
    const scale = job.item?.scale;
    const ratio = scale === 'actual' && job.widthsPt?.[index] > 0 ? job.widthsPt[index] / image.width
      : (scale === 'fill' ? Math.max : Math.min)(width / image.width, height / image.height);
    const size = image.scale(ratio);
    page.drawImage(image, { x: (width - size.width) / 2, y: (height - size.height) / 2, ...size });
  }
  const pageCount = order.length;
  const out = await pdf.save();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(out));
  return { ok: true, virtual: true, printer: '墨印 PDF 检查机', pdfPath: filePath, pages: pageCount };
}

module.exports = { exportImagesPdf };
