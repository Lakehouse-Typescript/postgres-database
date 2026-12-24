// Turns a copy of a ready-made data folder into a database of its own: a new
// system identifier, and a log that starts empty with the segment size asked
// for. This is what pg_resetwal does, on the bytes of the two files.

let table: Uint32Array | null = null;
/** CRC-32C, which protects the control file and every record of the log. */
export function crc32c(...parts: Uint8Array[]): number {
  if (!table) { table = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1; table[i] = c >>> 0; } }
  let c = 0xffffffff; for (const p of parts) for (let i = 0; i < p.length; i++) c = table[(c ^ p[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}

const LOG_PAGE = 8192, PAGE_HEADER = 40, RECORD_HEADER = 24, CHECKPOINT = 96, COPY = 40, CRC = 308;
const PAGE_MAGIC = 0xd122, SHUTDOWNED = 1;

export interface Reset { /** The control file. */ control: Uint8Array; /** Name of the first log segment. */ segment: string; /** Its first page; zeros follow. */ page: Uint8Array }

/** The control file as a shutdown would leave it, for files that hold everything up to an online checkpoint. */
export function asShutDown(old: Uint8Array): Uint8Array { const control = old.slice(), c = new DataView(control.buffer); c.setInt32(16, SHUTDOWNED, true); c.setUint32(COPY + 88, 0, true); c.setUint32(CRC, crc32c(control.subarray(0, CRC)), true); return control; }

/** Works on the control file of a database that was shut down cleanly. */
export function reset(old: Uint8Array, segmentSize: number, random: (b: Uint8Array) => void, now = Date.now()): Reset {
  const control = old.slice(), c = new DataView(control.buffer, control.byteOffset); if (c.getUint32(CRC, true) !== crc32c(control.subarray(0, CRC))) throw new Error('the control file is damaged'); if (c.getInt32(16, true) !== SHUTDOWNED) throw new Error('the database was not shut down');
  // the log goes on in the first whole segment after the old end, so that every page is older than what comes
  const end = c.getBigUint64(COPY, true) + BigInt(c.getUint32(240, true)), size = BigInt(segmentSize), seg = end / size + 1n, start = seg * size + BigInt(PAGE_HEADER);
  const seconds = BigInt(Math.floor(now / 1000)), low = new Uint8Array(4); random(low); const id = (seconds << 32n) | BigInt(new DataView(low.buffer).getUint32(0));
  c.setBigUint64(0, id, true); c.setBigUint64(24, seconds, true); c.setBigUint64(32, start, true); c.setBigUint64(COPY, start, true); c.setBigUint64(COPY + 72, seconds, true);
  control.fill(0, 144, 177); c.setInt32(180, 0, true); control[184] = 0; c.setInt32(188, 100, true); c.setInt32(192, 8, true); c.setInt32(196, 10, true); c.setInt32(200, 0, true); c.setInt32(204, 128, true); control[208] = 0;
  c.setUint32(240, segmentSize, true); random(control.subarray(273, 305)); c.setUint32(CRC, crc32c(control.subarray(0, CRC)), true);

  const page = new Uint8Array(LOG_PAGE), p = new DataView(page.buffer), line = c.getUint32(COPY + 8, true);
  p.setUint16(0, PAGE_MAGIC, true); p.setUint16(2, 2, true); p.setUint32(4, line, true); p.setBigUint64(8, start - BigInt(PAGE_HEADER), true); p.setBigUint64(24, id, true); p.setUint32(32, segmentSize, true); p.setUint32(36, LOG_PAGE, true);
  const r = PAGE_HEADER, total = RECORD_HEADER + 2 + CHECKPOINT; p.setUint32(r, total, true); page[r + RECORD_HEADER] = 255; page[r + RECORD_HEADER + 1] = CHECKPOINT; page.set(control.subarray(COPY, COPY + CHECKPOINT), r + RECORD_HEADER + 2);
  p.setUint32(r + 20, crc32c(page.subarray(r + RECORD_HEADER, r + total), page.subarray(r, r + 20)), true);

  const perId = 0x100000000n / size, hex = (n: bigint | number): string => n.toString(16).toUpperCase().padStart(8, '0'); return { control, segment: hex(line) + hex(seg / perId) + hex(seg % perId), page };
}
