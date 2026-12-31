'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

// Hash original files, never thumbnails or Office conversion results. Do not persist customer fingerprints.
const cache = new Map();
const inFlight = new Map();
let active = 0;
const waiting = [];

function signature(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

async function readDigest(file) {
  const key = path.resolve(file).toLowerCase();
  for (let attempt = 0; attempt < 2; attempt++) {
    const stat = await fs.stat(file, { bigint: true });
    if (!stat.isFile()) return null;
    const version = signature(stat);
    const saved = cache.get(key);
    if (saved?.version === version) return saved.hash;
    const handle = await fs.open(file, 'r');
    try {
      const hash = createHash('sha256');
      // Bound memory usage and let the event loop service printing and phone uploads between chunks.
      for await (const chunk of handle.createReadStream({ highWaterMark: 256 * 1024, autoClose: false })) {
        hash.update(chunk);
      }
      // A download can finish or get replaced during the read. Never cache a partial version.
      if (signature(await handle.stat({bigint:true})) !== version ||
          signature(await fs.stat(file, {bigint:true})) !== version) continue;
      const value = hash.digest('hex');
      cache.delete(key);
      cache.set(key, {version, hash:value});
      if (cache.size > 4096) cache.delete(cache.keys().next().value);
      return value;
    } finally { await handle.close(); }
  }
  return null;
}

function digest(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return null;
  const key = path.resolve(file).toLowerCase();
  if (!inFlight.has(key)) {
    const job = new Promise(resolve => {
      const run = () => {
        active++;
        readDigest(file).catch(() => null).finally(() => {
          inFlight.delete(key);
          active--;
          waiting.shift()?.();
        }).then(resolve);
      };
      if (active < 2) run();
      else waiting.push(run);
    });
    inFlight.set(key, job);
  }
  return inFlight.get(key);
}

module.exports = { hashFiles: files => Promise.all(files.map(digest)) };
