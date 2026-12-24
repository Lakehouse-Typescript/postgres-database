import { sockaddr_storage } from '../system.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, memset, reserve, reserved, setArr } from '../../runtime/c.ts';

export const UNIXSOCK_PATH_BUFLEN = 108;
export const PG_PROTOCOL_LATEST = 196610;
export const MAX_STARTUP_PACKET_LENGTH = 10000;
export const CANCEL_REQUEST_CODE = 80877102;
export const NEGOTIATE_SSL_CODE = 80877103;
export const NEGOTIATE_GSS_CODE = 80877104;
export const PG_PROTOCOL_EARLIEST = 196608;
export const PG_PROTOCOL_GREASE = 206607;
export const PG_PROTOCOL_RESERVED_31 = 196609;
export type ProtocolVersion = number;
export type AuthRequest = number;

export class SockAddr extends bare(sockaddr_storage) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get salen(): number { return this.$m.getU32(this.$o + 128); }
  set salen(v: number) { this.$m.setU32(this.$o + 128, v); }
  static of(p: any): SockAddr { return p === null || p.constructor === SockAddr ? p : p.$m !== undefined ? new SockAddr(p.$m, p.$o) : asView(SockAddr, p); }
  static at(p: Ptr, i: number): SockAddr { return new SockAddr(p.$m, p.$o + i * 136); }
  static from(p: Ptr, n: number): SockAddr { return new SockAddr(p.$m, p.$o + n); }
  static alloc(n: number = 136): SockAddr { const o = reserve(n); return new SockAddr(reserved, o); }
  static palloc(n: number = 136): SockAddr { const o = allocator.take(allocator.current(), n); return new SockAddr(reserved, o); }
  static $size = 136;
}

export class AddrInfo extends Struct {
  family: number = 0;
  addr: SockAddr = SockAddr.alloc();
  $copy(s: any): void { this.family = s.family; this.addr.$set(s.addr); }
  $clear(): void { this.family = 0; memset(this.addr, 0, SockAddr.$size); }
  static at(p: AddrInfo, i: number): AddrInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["family", 0, "i32", 0], ["addr", 8, "mem", 0, () => SockAddr]];
}

/**
 * The packet used with a CANCEL_REQUEST_CODE.
 *
 * Before PostgreSQL v18 and the protocol version bump from 3.0 to 3.2, the
 * cancel key was always 4 bytes.  With protocol version 3.2, it's variable
 * length.
 */
export class CancelRequestPacket extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** code to identify a cancel request */
  get cancelRequestCode(): ProtocolVersion { return this.$m.getU32(this.$o); }
  set cancelRequestCode(v: ProtocolVersion) { this.$m.setU32(this.$o, v); }
  /** PID of client's backend */
  get backendPID(): number { return this.$m.getU32(this.$o + 4); }
  set backendPID(v: number) { this.$m.setU32(this.$o + 4, v); }
  cancelAuthCode$at(i: number): number { return this.$m.getU8(this.$o + 8 + i); }
  cancelAuthCode$put(i: number, v: number): number { this.$m.setU8(this.$o + 8 + i, v); return v; }
  get cancelAuthCode(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set cancelAuthCode(v: Ptr) { setArr(this.cancelAuthCode, v, -1); }
  static of(p: any): CancelRequestPacket { return p === null || p.constructor === CancelRequestPacket ? p : p.$m !== undefined ? new CancelRequestPacket(p.$m, p.$o) : asView(CancelRequestPacket, p); }
  static at(p: Ptr, i: number): CancelRequestPacket { return new CancelRequestPacket(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): CancelRequestPacket { return new CancelRequestPacket(p.$m, p.$o + n); }
  static alloc(n: number = 8): CancelRequestPacket { const o = reserve(n); return new CancelRequestPacket(reserved, o); }
  static palloc(n: number = 8): CancelRequestPacket { const o = allocator.take(allocator.current(), n); return new CancelRequestPacket(reserved, o); }
  static $size = 8;
}
