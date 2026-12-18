'use strict';

const fs = require('fs');
const path = require('path');

function inboxPath(dir) {
  return path.join(dir, 'received-files.json');
}

// Older versions stored a single payload or a flat list of files.
function pendingOrders(dir) {
  const file = inboxPath(dir);
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (Array.isArray(data)) return data.length ? [{ files: data }] : [];
  return data.orders || (data.files ? [data] : []);
}

function write(dir, orders) {
  const file = inboxPath(dir);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ orders }), 'utf8');
  fs.renameSync(tmp, file);
}

function enqueue(dir, payload) {
  write(dir, [...pendingOrders(dir), payload]);
}

// Only acknowledge after state.json has been atomically replaced.
function acknowledge(dir, stacks) {
  const orders = pendingOrders(dir);
  if (!orders.length) return;
  const ids = new Set(stacks.flatMap((s) => (s.files || []).map((f) => f.id)));
  const pending = orders.filter((o) => !o.files.every((f) => ids.has(f.id)));
  if (pending.length !== orders.length) write(dir, pending);
}

module.exports = { pendingOrders, enqueue, acknowledge };
