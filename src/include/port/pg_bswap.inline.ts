

export function pg_bswap16(x: number): number {
  return (x << 8 & 0xff00 | x >> 8 & 0xff) & 0xffff;
}

export function pg_bswap32(x: number): number {
  return (((((x << 24) >>> 0 & 0xff000000) >>> 0 | (x << 8) >>> 0 & 0xff0000) >>> 0 | x >>> 8 & 0xff00) >>> 0 | x >>> 24 & 0xff) >>> 0;
}

export function pg_bswap64(x: bigint): bigint {
  return BigInt.asUintN(64, x << 56n) & 0xff00000000000000n | BigInt.asUintN(64, x << 40n) & 0xff000000000000n | BigInt.asUintN(64, x << 24n) & 280375465082880n | BigInt.asUintN(64, x << 8n) & 1095216660480n | x >> 8n & 4278190080n | x >> 24n & 16711680n | x >> 40n & 65280n | x >> 56n & 255n;
}
