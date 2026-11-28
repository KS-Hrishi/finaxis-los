// Minimal ZIP reader — the counterpart to zip.js (which only writes).
//
// Reads STORE (method 0) and DEFLATE (method 8) entries using Node's built-in zlib, so a
// user can upload a .zip of documents and we extract each file for classification. No
// dependency; hand-rolled like zip.js. Guards against zip bombs.
import { inflateRawSync } from 'node:zlib';

const EOCD_SIG = 0x06054b50; // end of central directory
const CEN_SIG = 0x02014b50;  // central directory file header
const LOC_SIG = 0x04034b50;  // local file header

const MAX_ENTRIES = 60;
const MAX_ENTRY_BYTES = 15 * 1024 * 1024;   // per file — matches the single-upload limit
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;  // whole archive, inflated

// Scan backward for the end-of-central-directory signature (there may be a trailing comment).
function findEOCD(buf) {
  const minPos = Math.max(0, buf.length - (22 + 0xffff));
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

// readZip(buffer) -> { files: [{ name, path, data }], skipped: [{ name, reason }] }
export function readZip(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const eocd = findEOCD(buf);
  if (eocd < 0) throw new Error('Not a valid ZIP file (no end-of-central-directory record).');
  const total = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (total > MAX_ENTRIES) throw new Error(`ZIP has too many entries (${total} > ${MAX_ENTRIES}).`);

  const files = [];
  const skipped = [];
  let totalBytes = 0;
  let p = cdOffset;

  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const fnLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + fnLen);
    p += 46 + fnLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;                         // directory entry
    const base = name.split(/[\\/]/).pop();
    if (!base || base.startsWith('.')) continue;              // junk / hidden (e.g. __MACOSX)
    if (name.includes('..')) { skipped.push({ name, reason: 'unsafe path' }); continue; }
    if (/\.zip$/i.test(base)) { skipped.push({ name, reason: 'nested zip' }); continue; }
    if (uncompSize > MAX_ENTRY_BYTES) { skipped.push({ name, reason: 'file too large' }); continue; }
    totalBytes += uncompSize;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error('ZIP inflates to too much data.');

    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== LOC_SIG) {
      skipped.push({ name, reason: 'bad local header' }); continue;
    }
    const lfnLen = buf.readUInt16LE(localOff + 26);
    const lextraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lfnLen + lextraLen;
    const slice = buf.subarray(dataStart, dataStart + compSize);
    try {
      let data;
      if (method === 0) data = Buffer.from(slice);
      else if (method === 8) data = inflateRawSync(slice);
      else { skipped.push({ name, reason: `unsupported compression (${method})` }); continue; }
      files.push({ name: base, path: name, data });
    } catch {
      skipped.push({ name, reason: 'could not decompress' });
    }
  }
  return { files, skipped };
}
