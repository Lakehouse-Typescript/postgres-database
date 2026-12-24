import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved, setArr } from '../../runtime/c.ts';

export const EPSILON = 0.000001;

/** Point - (x,y) */
export class Point extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get x(): number { return this.$m.getF64(this.$o); }
  set x(v: number) { this.$m.setF64(this.$o, v); }
  get y(): number { return this.$m.getF64(this.$o + 8); }
  set y(v: number) { this.$m.setF64(this.$o + 8, v); }
  static of(p: any): Point { return p === null || p.constructor === Point ? p : p.$m !== undefined ? new Point(p.$m, p.$o) : asView(Point, p); }
  static at(p: Ptr, i: number): Point { return new Point(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): Point { return new Point(p.$m, p.$o + n); }
  static alloc(n: number = 16): Point { const o = reserve(n); return new Point(reserved, o); }
  static palloc(n: number = 16): Point { const o = allocator.take(allocator.current(), n); return new Point(reserved, o); }
  static $size = 16;
}

/** LSEG - A straight line, specified by endpoints. */
export class LSEG extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get p(): Point { return new Point(this.$m, this.$o); }
  set p(v: Point) { setArr(this.p, v, 2); }
  static of(p: any): LSEG { return p === null || p.constructor === LSEG ? p : p.$m !== undefined ? new LSEG(p.$m, p.$o) : asView(LSEG, p); }
  static at(p: Ptr, i: number): LSEG { return new LSEG(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): LSEG { return new LSEG(p.$m, p.$o + n); }
  static alloc(n: number = 32): LSEG { const o = reserve(n); return new LSEG(reserved, o); }
  static palloc(n: number = 32): LSEG { const o = allocator.take(allocator.current(), n); return new LSEG(reserved, o); }
  static $size = 32;
}

/** PATH - Specified by vertex points. */
export class PATH extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get npts(): number { return this.$m.getI32(this.$o + 4); }
  set npts(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** is this a closed polygon? */
  get closed(): number { return this.$m.getI32(this.$o + 8); }
  set closed(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** padding to make it double align */
  get dummy(): number { return this.$m.getI32(this.$o + 12); }
  set dummy(v: number) { this.$m.setI32(this.$o + 12, v); }
  get p(): Point { return new Point(this.$m, this.$o + 16); }
  set p(v: Point) { setArr(this.p, v, -1); }
  static of(p: any): PATH { return p === null || p.constructor === PATH ? p : p.$m !== undefined ? new PATH(p.$m, p.$o) : asView(PATH, p); }
  static at(p: Ptr, i: number): PATH { return new PATH(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PATH { return new PATH(p.$m, p.$o + n); }
  static alloc(n: number = 16): PATH { const o = reserve(n); return new PATH(reserved, o); }
  static palloc(n: number = 16): PATH { const o = allocator.take(allocator.current(), n); return new PATH(reserved, o); }
  static $size = 16;
}

/** LINE - Specified by its general equation (Ax+By+C=0). */
export class LINE extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get A(): number { return this.$m.getF64(this.$o); }
  set A(v: number) { this.$m.setF64(this.$o, v); }
  get B(): number { return this.$m.getF64(this.$o + 8); }
  set B(v: number) { this.$m.setF64(this.$o + 8, v); }
  get C(): number { return this.$m.getF64(this.$o + 16); }
  set C(v: number) { this.$m.setF64(this.$o + 16, v); }
  static of(p: any): LINE { return p === null || p.constructor === LINE ? p : p.$m !== undefined ? new LINE(p.$m, p.$o) : asView(LINE, p); }
  static at(p: Ptr, i: number): LINE { return new LINE(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): LINE { return new LINE(p.$m, p.$o + n); }
  static alloc(n: number = 24): LINE { const o = reserve(n); return new LINE(reserved, o); }
  static palloc(n: number = 24): LINE { const o = allocator.take(allocator.current(), n); return new LINE(reserved, o); }
  static $size = 24;
}

/**
 * BOX  - Specified by two corner points, which are
 *    sorted to save calculation time later.
 */
export class BOX extends bare(Point) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** corner POINTs */
  get low(): Point { return new Point(this.$m, this.$o + 16); }
  set low(v: Point) { this.low.$set(v); }
  static of(p: any): BOX { return p === null || p.constructor === BOX ? p : p.$m !== undefined ? new BOX(p.$m, p.$o) : asView(BOX, p); }
  static at(p: Ptr, i: number): BOX { return new BOX(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): BOX { return new BOX(p.$m, p.$o + n); }
  static alloc(n: number = 32): BOX { const o = reserve(n); return new BOX(reserved, o); }
  static palloc(n: number = 32): BOX { const o = allocator.take(allocator.current(), n); return new BOX(reserved, o); }
  static $size = 32;
}

/**
 * POLYGON - Specified by an array of doubles defining the points,
 *   keeping the number of points and the bounding box for
 *   speed purposes.
 */
export class POLYGON extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get npts(): number { return this.$m.getI32(this.$o + 4); }
  set npts(v: number) { this.$m.setI32(this.$o + 4, v); }
  get boundbox(): BOX { return new BOX(this.$m, this.$o + 8); }
  set boundbox(v: BOX) { this.boundbox.$set(v); }
  get p(): Point { return new Point(this.$m, this.$o + 40); }
  set p(v: Point) { setArr(this.p, v, -1); }
  static of(p: any): POLYGON { return p === null || p.constructor === POLYGON ? p : p.$m !== undefined ? new POLYGON(p.$m, p.$o) : asView(POLYGON, p); }
  static at(p: Ptr, i: number): POLYGON { return new POLYGON(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): POLYGON { return new POLYGON(p.$m, p.$o + n); }
  static alloc(n: number = 40): POLYGON { const o = reserve(n); return new POLYGON(reserved, o); }
  static palloc(n: number = 40): POLYGON { const o = allocator.take(allocator.current(), n); return new POLYGON(reserved, o); }
  static $size = 40;
}

/** CIRCLE - Specified by a center point and radius. */
export class CIRCLE extends bare(Point) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get radius(): number { return this.$m.getF64(this.$o + 16); }
  set radius(v: number) { this.$m.setF64(this.$o + 16, v); }
  static of(p: any): CIRCLE { return p === null || p.constructor === CIRCLE ? p : p.$m !== undefined ? new CIRCLE(p.$m, p.$o) : asView(CIRCLE, p); }
  static at(p: Ptr, i: number): CIRCLE { return new CIRCLE(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): CIRCLE { return new CIRCLE(p.$m, p.$o + n); }
  static alloc(n: number = 24): CIRCLE { const o = reserve(n); return new CIRCLE(reserved, o); }
  static palloc(n: number = 24): CIRCLE { const o = allocator.take(allocator.current(), n); return new CIRCLE(reserved, o); }
  static $size = 24;
}
