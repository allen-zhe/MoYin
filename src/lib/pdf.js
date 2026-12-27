import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { parsePageRange } from './format.js';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

// 方正、旧期刊等 PDF 常用 GBK-EUC-H 等预定义 CMap。没有映射时仅靠系统字体无法识别汉字。
const pdfAssets = new URL(location.protocol === 'file:' ? './pdfjs/' : '/node_modules/pdfjs-dist/', document.baseURI);


const docCache = new Map();
const thumbCache = new Map();

export async function readBytes(path) {
  const res = await window.cloudPrint.readFile(path);
  if (!res || !res.ok) throw new Error(res?.error || '文件读取失败');
  const bytes = res.data instanceof Uint8Array ? res.data : new Uint8Array(res.data);
  return new Uint8Array(bytes);
}

// 同一路径可能被新 PDF 覆盖。元数据不全的旧记录按文件 ID 隔离。
export function fileRevision(file) {
  return file?.mtime != null ? String(file.mtime) + ':' + file.size : (file?.id || '');
}

async function loadDoc(path, revision) {
  const key = JSON.stringify([path, revision]);
  if (docCache.has(key)) return docCache.get(key);
  const promise = readBytes(path).then((data) =>
    pdfjsLib.getDocument({
      data, isEvalSupported: false, useSystemFonts: true,
      cMapUrl: new URL('cmaps/', pdfAssets).href, cMapPacked: true,
      standardFontDataUrl: new URL('standard_fonts/', pdfAssets).href,
      useWorkerFetch: false,
    }).promise);
  docCache.set(key, promise);
  try {
    const doc = await promise;
    if (docCache.size > 10) {
      const first = docCache.keys().next().value;
      if (first !== key) docCache.delete(first);
    }
    return doc;
  } catch (err) {
    docCache.delete(key);
    throw err;
  }
}

export async function getPdfPageCount(path, revision = '') {
  const doc = await loadDoc(path, revision);
  return doc.numPages;
}

export async function renderPdfThumb(path, width = 300, revision = '') {
  const key = JSON.stringify([path, revision, width]);
  if (thumbCache.has(key)) return thumbCache.get(key);
  const task = (async () => {
    const doc = await loadDoc(path, revision);
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = width / base.width;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
    return canvas.toDataURL('image/jpeg', 0.86);
  })();
  thumbCache.set(key, task);
  if (thumbCache.size > 120) thumbCache.delete(thumbCache.keys().next().value);
  try {
    return await task;
  } catch (err) {
    thumbCache.delete(key);
    throw err;
  }
}

const pageCache = new Map();
const PAGE_CACHE_MAX = 96;
const PAGE_CACHE_MAX_CHARS = 96 * 1024 * 1024;
let pageCacheChars = 0;

function rememberPage(key, result) {
  const previous = pageCache.get(key);
  if (previous) {
    pageCacheChars -= previous.dataUrl?.length || 0;
    pageCache.delete(key);
  }
  pageCache.set(key, result);
  pageCacheChars += result.dataUrl?.length || 0;
  while (pageCache.size > PAGE_CACHE_MAX || (pageCacheChars > PAGE_CACHE_MAX_CHARS && pageCache.size > 1)) {
    const firstKey = pageCache.keys().next().value;
    const first = pageCache.get(firstKey);
    pageCacheChars -= first?.dataUrl?.length || 0;
    pageCache.delete(firstKey);
  }
}

// 普通 PDF 只读取纸张尺寸和页序。只有主动跳空白页才绘制小样，小样不会送印。
export async function preparePdfPages(file, range, skipBlank, onPage) {
  const doc = await loadDoc(file.path, fileRevision(file));
  const numbers = parsePageRange(range, doc.numPages);
  const pages = [];
  for (const number of numbers) {
    const page = await doc.getPage(number);
    const { width, height } = page.getViewport({ scale: 1 });
    const info = { width, height, pdf: { path: file.path, page: number, size: file.size, mtime: file.mtime } };
    if (skipBlank) {
      const viewport = page.getViewport({ scale: 512 / Math.max(width, height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d', { alpha:false, willReadFrequently:true });
      await page.render({ canvasContext:ctx, viewport, background:'#ffffff' }).promise;
      Object.assign(info, analyzeCanvas(canvas));
    }
    pages.push(info);
    onPage?.(pages.length, numbers.length);
  }
  return pages;
}

export async function previewLayout(bytes, stale){
  const doc=await pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:true,
    cMapUrl:new URL('cmaps/',pdfAssets).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',pdfAssets).href,useWorkerFetch:false}).promise;
  try{
    const sheets=[];
    for(let i=1;i<=doc.numPages&&!stale();i++)sheets.push(await renderPdfPage(doc,i,85));
    return sheets;
  }finally{await doc.destroy()}
}

async function renderPdfPage(doc, pageNo, dpi) {
  const page = await doc.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(8.34, Math.max(1, dpi / 72));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
  const analysis = analyzeCanvas(canvas);
  const dataUrl = canvas.toDataURL('image/png');
  return { page: pageNo, dataUrl, width: base.width, height: base.height, blank: analysis.blank, coverage: analysis.coverage };
}

export async function renderPdfPages(path, { revision = '', dpi = 300, range = '', onPage } = {}) {
  const doc = await loadDoc(path, revision);
  const pages = parsePageRange(range, doc.numPages);
  if (!pages.length) return [];
  const out = new Array(pages.length);
  let done = 0;
  let cursor = 0;
  // 高分辨率单页就占 100MB+ 位图，并行度按 DPI 收缩，避免爆内存。
  const concurrency = dpi >= 600 ? 1 : dpi >= 450 ? 2 : 3;

  const worker = async () => {
    while (true) {
      const i = cursor;
      cursor += 1;
      if (i >= pages.length) return;
      const pageNo = pages[i];
      const key = JSON.stringify([path, revision, dpi, pageNo]);
      let result = pageCache.get(key);
      if (!result) {
        result = await renderPdfPage(doc, pageNo, dpi);
        rememberPage(key, result);
      }
      out[i] = result;
      done += 1;
      if (onPage) onPage(done, pages.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, pages.length) }, worker));
  return out;
}

export function analyzeCanvas(canvas) {
  try {
    // 高 DPI 页面（600 DPI 约 3500 万像素）直接把整张 RGBA 读回 JS 非常慢，
    // 缩到长边 ~512px 后再抽样即可满足空白页/覆盖率估算。
    const maxSide = 512;
    const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));
    let sampleCanvas = canvas;
    if (scale < 1) {
      sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = width;
      sampleCanvas.height = height;
      const sampleCtx = sampleCanvas.getContext('2d', { alpha: false });
      sampleCtx.fillStyle = '#ffffff';
      sampleCtx.fillRect(0, 0, width, height);
      sampleCtx.drawImage(canvas, 0, 0, width, height);
    }
    const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
    let nonWhite = 0;
    let samples = 0;
    for (let i = 0; i < data.length; i += 4) {
      samples += 1;
      const r = data[i]; const g = data[i + 1]; const b = data[i + 2];
      if (r < 245 || g < 245 || b < 245) nonWhite += 1;
    }
    const coverage = samples > 0 ? nonWhite / samples : 0;
    return { blank: samples > 0 && coverage < 0.001, coverage };
  } catch {
    return { blank: false, coverage: 0 };
  }
}

export async function renderImagePage(path, dpi = 300, revision = '') {
  const key = JSON.stringify([path, revision, dpi]);
  if (pageCache.has(key)) return pageCache.get(key);
  const url = toLocalUrl(path);
  const img = await loadImage(url);
  const maxWidth = Math.round((dpi / 25.4) * 297);
  const scale = Math.min(4.6, maxWidth / img.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const analysis = analyzeCanvas(canvas);
  const result = { dataUrl: canvas.toDataURL('image/png'), width: img.naturalWidth, height: img.naturalHeight, blank: analysis.blank, coverage: analysis.coverage };
  rememberPage(key, result);
  return result;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

export function toLocalUrl(filePath) {
  if (!filePath) return '';
  const normalized = String(filePath).replace(/\\/g, '/');
  const encoded = normalized
    .split('/')
    .map((part, index) => (index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)))
    .join('/');
  return `file:///${encoded}`;
}

export function isImage(file) {
  return ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'tif', 'tiff'].includes(String(file.ext || '').toLowerCase());
}

export function isPdf(file) {
  return String(file.ext || '').toLowerCase() === 'pdf';
}

export const OFFICE_EXTS = ['doc', 'docx', 'rtf', 'xls', 'xlsx', 'xlsm', 'csv', 'ppt', 'pptx', 'pptm'];

export function isOffice(file) {
  return OFFICE_EXTS.includes(String(file.ext || '').toLowerCase());
}

export function clearCaches() {
  docCache.clear();
  thumbCache.clear();
  pageCache.clear();
  pageCacheChars = 0;
}
