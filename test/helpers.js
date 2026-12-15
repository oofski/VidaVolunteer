'use strict';
// Shared setup for the test files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openStore } = require('../src/main/db.js');
const { createApi } = require('../src/main/api.js');

// A tiny valid PNG (> 200 bytes) standing in for a drawn signature.
function fakeSignature() {
  const zlib = require('node:zlib');
  const w = 60, h = 20;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919) % 251;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32 ? zlib.crc32(td) : 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vida-test-'));
  const store = openStore(path.join(dir, 't.db'));
  const api = createApi(store, { version: '0.0.1-test' });
  return { store, api, dir };
}

const REG = {
  first_name: 'Ana', last_name: 'López', dob: '04/03/1990', sex: 'female', phone: '5555-1234',
  address: 'Casa 4, calle principal', community: 'San Juan', municipality: 'Sololá', region: 'Sololá', country: 'Guatemala'
};
function answers(overrides = {}) {
  const F = require('../src/shared/forms.js');
  const a = {};
  for (const q of F.MEDICAL_QUESTIONS) a[q.key] = 'no';
  for (const q of F.DENTAL_QUESTIONS) a[q.key] = 'no';
  return { answers: { ...a, ...overrides }, medications: [], reason: 'Dolor de muela' };
}

async function setupAdmin(api) {
  const s = { user: null };
  const r = await api.call(s, 'setup:firstAdmin', { name: 'Lucia', pin: '1234' });
  assert.equal(r.ok, true, r.error);
  return s;
}


module.exports = { fakeSignature, fresh, REG, answers, setupAdmin };
