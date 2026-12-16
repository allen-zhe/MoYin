const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'tif', 'tiff']);
const DUPLEX_VALUES = new Set(['simplex', 'longEdge', 'shortEdge']);

export function isImageFile(file) {
  if (!file) return false;
  const ext = String(file.ext || '').replace(/^\./, '').toLowerCase();
  if (IMAGE_EXTS.has(ext)) return true;
  const match = /\.([^.]+)$/.exec(String(file.name || ''));
  return !!match && IMAGE_EXTS.has(match[1].toLowerCase());
}

/** Spec chosen on the phone for this file. Covers and files without phone metadata return null. */
export function requestedSpecOf(file) {
  if (!file || file.role === 'cover' || !file.requestedPaper) return null;
  const paper = file.requestedPaper === 'A3' ? 'A3' : 'A4';
  const color = file.requestedColor === 'color' ? 'color' : 'mono';
  const requestedDuplex = DUPLEX_VALUES.has(file.requestedDuplex) ? file.requestedDuplex : 'longEdge';
  return {
    paper,
    color,
    duplex: isImageFile(file) ? 'simplex' : requestedDuplex,
  };
}

export function itemSpecOf(item) {
  if (!item) return null;
  return {
    paper: item.paper === 'A3' ? 'A3' : 'A4',
    color: item.color === 'color' ? 'color' : 'mono',
    duplex: DUPLEX_VALUES.has(item.duplex) ? item.duplex : 'simplex',
  };
}

export function sameSpec(a, b) {
  return !!a && !!b && a.paper === b.paper && a.color === b.color && a.duplex === b.duplex;
}

export function findItemForSpec(items, spec) {
  if (!spec || !items?.length) return null;
  return items.find((item) => sameSpec(itemSpecOf(item), spec)) || null;
}

/**
 * Returns one spec only when every selected printable file carries the same phone spec.
 * Manual files (no phone metadata) and mixed selections return null.
 */
export function commonRequestedSpec(files) {
  const printable = (files || []).filter((file) => file && file.role !== 'cover');
  if (!printable.length) return null;
  const specs = printable.map(requestedSpecOf);
  if (specs.some((spec) => !spec)) return null;
  return specs.every((spec) => sameSpec(spec, specs[0])) ? specs[0] : null;
}

/** true = matches current item, false = mismatch, null = file has no phone spec. */
export function fileMatchesItem(file, item) {
  const requested = requestedSpecOf(file);
  if (!requested) return null;
  return sameSpec(requested, itemSpecOf(item));
}

export function specText(spec) {
  if (!spec) return '';
  const duplex = spec.duplex === 'simplex' ? '单面' : spec.duplex === 'shortEdge' ? '双面短边' : '双面长边';
  return `${spec.paper} · ${spec.color === 'color' ? '彩色' : '黑白'} · ${duplex}`;
}

export function normalizePrintOptions(copies, collate) {
  const count = Math.max(1, Math.min(99, Math.floor(Number(copies)) || 1));
  return { copies: count, collate: count < 2 ? true : collate !== false };
}

/** Copies/order chosen on the phone for this file. Covers and legacy files return null. */
export function requestedPrintOf(file) {
  if (!file || file.role === 'cover' || file.requestedCopies == null) return null;
  return normalizePrintOptions(file.requestedCopies, file.requestedCollate);
}

/**
 * Returns one print-count choice only when every selected printable file
 * carries the same phone selection. Manual or mixed selections return null.
 */
export function commonRequestedPrint(files) {
  const printable = (files || []).filter((file) => file && file.role !== 'cover');
  if (!printable.length) return null;
  const prints = printable.map(requestedPrintOf);
  if (prints.some((print) => !print)) return null;
  return prints.every((print) => print.copies === prints[0].copies && print.collate === prints[0].collate)
    ? prints[0]
    : null;
}

export function printRequestMatches(requested, copies, collate) {
  if (!requested) return true;
  const wanted = normalizePrintOptions(requested.copies, requested.collate);
  const current = normalizePrintOptions(copies, collate);
  return wanted.copies === current.copies && wanted.collate === current.collate;
}

export function printSpecText(print) {
  if (!print) return '';
  const normalized = normalizePrintOptions(print.copies, print.collate);
  if (normalized.copies === 1) return '1 份';
  return `${normalized.copies} 份 · ${normalized.collate ? '逐份打印' : '逐页打印'}`;
}
