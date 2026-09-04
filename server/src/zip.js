// Minimal ZIP archive writer — Node built-ins only, no dependency.
//
// Uses the STORE method (no compression): the uploaded files are already
// compressed (PDF / JPEG / PNG / xlsx), so deflating them buys almost nothing
// while adding failure surface. A stored ZIP is just a container, and this keeps
// the implementation small and provably correct.
//
// Format reference: PKWARE APPNOTE — Local File Header (30B) + data per entry,
// then a Central Directory (46B + name per entry), then the End-of-Central-
// Directory record (22B). All integers little-endian.

// Precomputed CRC-32 (IEEE 802.3) table.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Convert a JS Date into the packed DOS date/time fields ZIP uses.
function dosDateTime(d) {
  const y = d.getFullYear();
  if (y < 1980) return { date: 0x21, time: 0 }; // 1980-01-01, ZIP's epoch
  const date = ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { date: date & 0xffff, time: time & 0xffff };
}

// entries: [{ name: string, data: Buffer, date?: Date }]  ->  Buffer (a .zip)
export function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const data = e.data;
    const crc = crc32(data);
    const { date, time } = dosDateTime(e.date instanceof Date ? e.date : new Date(0));
    const FLAG_UTF8 = 0x0800; // filenames are UTF-8

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4);         // version needed to extract (2.0)
    local.writeUInt16LE(FLAG_UTF8, 6);  // general purpose bit flag
    local.writeUInt16LE(0, 8);          // compression method: 0 = store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); // compressed size
    local.writeUInt32LE(data.length, 22); // uncompressed size
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);           // extra field length
    localParts.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central directory header signature
    central.writeUInt16LE(20, 4);         // version made by
    central.writeUInt16LE(20, 6);         // version needed
    central.writeUInt16LE(FLAG_UTF8, 8);
    central.writeUInt16LE(0, 10);         // method: store
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);         // extra len
    central.writeUInt16LE(0, 32);         // comment len
    central.writeUInt16LE(0, 34);         // disk number start
    central.writeUInt16LE(0, 36);         // internal attrs
    central.writeUInt32LE(0, 38);         // external attrs
    central.writeUInt32LE(offset, 42);    // offset of this entry's local header
    centralParts.push(central, nameBuf);

    offset += 30 + nameBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);      // end of central directory signature
  eocd.writeUInt16LE(0, 4);               // number of this disk
  eocd.writeUInt16LE(0, 6);               // disk with central directory
  eocd.writeUInt16LE(entries.length, 8);  // entries on this disk
  eocd.writeUInt16LE(entries.length, 10); // total entries
  eocd.writeUInt32LE(centralBuf.length, 12); // size of central directory (bytes 12–15)
  eocd.writeUInt32LE(offset, 16);         // offset of central directory (bytes 16–19)
  eocd.writeUInt16LE(0, 20);              // comment length

  return Buffer.concat([...localParts, centralBuf, eocd]);
}
