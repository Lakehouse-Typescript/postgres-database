// Ported from ICU 76.1 collationbuilder.cpp, Copyright (C) 2013 and later: Unicode, Inc. and others,
// Copyright (C) 2013-2014, International Business Machines Corporation. Unicode License v3.
import { combinations, equivalentPieces, forEachComposite, getCanonStartSet, isFCD } from './canonical.ts';
import {
  type CE,
  CollationData,
  COMMON_SEC_AND_TER_CE,
  COMMON_WEIGHT16,
  FIRST_TRAILING_PRIMARY,
  NO_CE_PRIMARY,
  ONLY_TERTIARY_MASK,
  SCRIPT_HAN,
  UNASSIGNED_CE32,
  UNASSIGNED_IMPLICIT_BYTE,
} from './collation.ts';
import { DataBuilder, Elements, MAX_EXPANSION } from './databuilder.ts';
import {
  IcuError,
  U_BUFFER_OVERFLOW_ERROR,
  U_ILLEGAL_ARGUMENT_ERROR,
  U_INPUT_TOO_LONG_ERROR,
  U_UNSUPPORTED_ERROR,
} from './error.ts';
import { updateFastLatin } from './fastlatin.ts';
import { CollationIterator } from './iterator.ts';
import { getCombiningClass, isSyllable, nfd } from './normalizer.ts';
import { Tailoring } from './reader.ts';
import { BEFORE_WEIGHT16, RootElements } from './rootelements.ts';
import { type Importer, POSITION_BASE, POSITION_LEAD, positions, RuleParser, type Sink } from './rules.ts';
import { IDENTICAL, PRIMARY, QUATERNARY, SECONDARY, TERTIARY } from './settings.ts';
import { codePoints, type UnicodeSet } from './unicodeset.ts';
import { Weights } from './weights.ts';

const unsupported = (reason: string): IcuError => new IcuError(U_UNSUPPORTED_ERROR, reason);
const noGap = (level: string): IcuError => new IcuError(U_BUFFER_OVERFLOW_ERROR, level + ' tailoring gap too small');

// Temporary CEs hold the index of a node and the strength of the CE. Their secondary weights are
// between the common one and those that the root collation has.

const temporary = (index: number, strength: number): CE => [
  (0x40400000 + ((index & 0xfe000) << 11) + ((index & 0x1fc0) << 10)) | 0,
  0x06002000 + ((index & 0x3f) << 24) + (strength << 8),
];

function isTemporary(lo: number): boolean {
  const s = lo >>> 24;
  return s >= 6 && s <= 0x45;
}

function temporaryIndex(hi: number, lo: number): number {
  hi = (hi - 0x40400000) | 0;
  return ((hi >> 11) & 0xfe000) | ((hi >> 10) & 0x1fc0) | ((lo >>> 24) - 6);
}

function strengthOf(hi: number, lo: number): number {
  if (isTemporary(lo)) return (lo >> 8) & 3;
  if (hi >>> 24 !== 0) return PRIMARY;
  if (lo >>> 24 !== 0) return SECONDARY;
  return lo !== 0 ? TERTIARY : IDENTICAL;
}

/**
 * One weight of the root collation or of a tailored CE. The list for each primary weight of the root
 * collation starts with that weight, followed by the other nodes in their order.
 */
class Node {
  index: number;
  strength: number;
  /** Is it from a relation in the rules? Then it has no weight yet. */
  isTailored: boolean;
  weight: number;
  previous: Node | null = null;
  next: Node | null = null;
  /** Are there secondary or tertiary weights below the common one? Then that one has a node too. */
  hasBefore2 = false;
  hasBefore3 = false;
  /** The final CE of a tailored node. */
  ce: CE = [0, 0];

  constructor(index: number, strength: number, weight: number, isTailored: boolean) {
    this.index = index;
    this.strength = strength;
    this.weight = weight;
    this.isTailored = isTailored;
  }
}

/** The explicit node for the common weight if there is one, or else the node that implies it. */
function findCommon(node: Node, strength: number): Node {
  if (node.strength >= strength) return node;
  if (!(strength === SECONDARY ? node.hasBefore2 : node.hasBefore3)) return node;
  node = node.next;
  do node = node.next;
  while (node.isTailored || node.strength > strength || node.weight < COMMON_WEIGHT16);
  return node;
}

/** Tailored nodes with this strength from here on, up to a root node or a stronger one. */
function countTailored(node: Node | null, strength: number): number {
  let count = 0;
  for (; node !== null && node.strength >= strength; node = node.next) {
    if (node.strength !== strength) continue;
    if (!node.isTailored) break;
    ++count;
  }
  return count;
}

/** More canonically equivalent strings than this are an error. */
const MAX_CLOSURE = 3000;

const isJamoL = (c: number): boolean => c >= 0x1100 && c <= 0x1112;
const isJamoV = (c: number): boolean => c >= 0x1161 && c <= 0x1175;

const ignored = (s: string): boolean => !isFCD(s) || isSyllable(s.charCodeAt(0));

export class Builder implements Sink {
  private base: Tailoring;
  private data: CollationData;
  private root: RootElements;
  private dataBuilder: DataBuilder;
  private optimized: UnicodeSet[] = [];
  private nodes: Node[] = [];
  private primaryNodes = new Map<number, Node>();
  /** The CEs of the current position. */
  private ces = new Elements();
  private oldCEs = new Elements();

  constructor(base: Tailoring) {
    this.base = base;
    this.data = base.data;
    this.root = new RootElements(base.data.rootElements);
    this.dataBuilder = new DataBuilder(base.data);
  }

  build(rules: string, importer: Importer): Tailoring {
    const { base } = this;
    const settings = base.settings.clone();
    new RuleParser(this.data, settings, this, importer).parse(rules);
    let { data } = this;
    if (this.dataBuilder.modified) {
      this.makeTailoredCEs();
      this.closeOverComposites();
      const final = new DataBuilder(this.data);
      final.copyFrom(this.dataBuilder, (hi, lo) => {
        if (!isTemporary(lo)) return null;
        const [finalHi, finalLo] = this.nodes[temporaryIndex(hi, lo)].ce;
        return [finalHi, finalLo | (lo & 0xc000)];
      });
      // Hangul syllables always get their CEs from the Jamo.
      for (const set of [...this.optimized, [0, 0x80, 0xc0, 0x100]]) {
        final.optimize(filter(codePoints(set), (c) => !isSyllable(c)));
      }
      data = final.build();
    }
    updateFastLatin(data, settings);
    const tailoring = new Tailoring(data, settings);
    tailoring.rules = rules;
    const [, major, minor] = base.version;
    tailoring.version = [9, major, minor & 0xc0, 0];
    return tailoring;
  }

  suppressContractions(set: UnicodeSet): void {
    this.dataBuilder.suppressContractions(codePoints(set));
  }

  optimize(set: UnicodeSet): void {
    this.optimized.push(set);
  }

  // ---- positions ----

  addReset(strength: number, position: string): void {
    const { ces, root } = this;
    ces.length = 0;
    if (position.startsWith(POSITION_LEAD)) {
      ces.push(...this.specialPosition(position.charCodeAt(1) - POSITION_BASE));
    } else {
      this.dataBuilder.getCEs('', nfd(position), ces);
      if (ces.length > MAX_EXPANSION) {
        throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR, 'reset position maps to too many collation elements (more than 31)');
      }
    }
    if (strength === IDENTICAL) return;

    // &[before strength]
    let node = this.nodeForCEs(strength);
    while (node.strength > strength) node = node.previous;
    if (node.strength === strength && node.isTailored) {
      node = node.previous;
    } else if (strength === PRIMARY) {
      const p = node.weight;
      if (p === 0) throw unsupported('reset primary-before ignorable not possible');
      if (p <= root.firstPrimary) throw unsupported('reset primary-before first non-ignorable not supported');
      if (p === FIRST_TRAILING_PRIMARY >>> 0) throw unsupported('reset primary-before [first trailing] not supported');
      node = this.nodeForPrimary(root.primaryBefore(p, this.isCompressible(p)));
      while (node.next !== null) node = node.next;
    } else {
      node = this.nodeBefore(node, strength);
      strength = strengthOf(ces.hi[ces.length - 1], ces.lo[ces.length - 1]);
    }
    this.setLast(temporary(node.index, strength));
  }

  private setLast([hi, lo]: CE): void {
    const { ces } = this;
    ces.hi[ces.length - 1] = hi;
    ces.lo[ces.length - 1] = lo;
  }

  private isCompressible(p: number): boolean {
    return this.data.compressibleBytes[p >>> 24] !== 0;
  }

  /** The node for the secondary or tertiary weight before the one of a node. */
  private nodeBefore(node: Node, strength: number): Node {
    node = findCommon(node, SECONDARY);
    if (strength >= TERTIARY) node = findCommon(node, TERTIARY);
    if (node.strength !== strength) return this.weakNode(node, this.weightBefore(node, strength), strength);

    if (node.weight === 0) {
      throw unsupported(
        strength === SECONDARY ? 'reset secondary-before secondary ignorable not possible'
          : 'reset tertiary-before completely ignorable not possible',
      );
    }
    const weight = this.weightBefore(node, strength);
    // Is there already a node for this weight?
    let other = node.previous;
    while (other.strength > strength || (other.strength === strength && other.isTailored)) other = other.previous;
    const previousWeight = other.strength < strength ? COMMON_WEIGHT16 : other.weight;
    return previousWeight === weight ? node.previous : this.insertAfter(node.previous, this.newNode(strength, weight));
  }

  /** The weight of the root collation before the one of a node, or a low one if it is for a tailored CE. */
  private weightBefore(node: Node, strength: number): number {
    const t = node.strength === TERTIARY ? node.weight : COMMON_WEIGHT16;
    while (node.strength > SECONDARY) node = node.previous;
    if (node.isTailored) return BEFORE_WEIGHT16;
    const s = node.strength === SECONDARY ? node.weight : COMMON_WEIGHT16;
    while (node.strength > PRIMARY) node = node.previous;
    if (node.isTailored) return BEFORE_WEIGHT16;
    const p = node.weight;
    return strength === SECONDARY ? this.root.secondaryBefore(p, s) : this.root.tertiaryBefore(p, s, t);
  }

  private specialPosition(position: number): CE {
    const { root, data } = this;
    const variableTop = this.base.settings.variableTop >>> 0;
    const primary = (p: number): CE => [p | 0, COMMON_SEC_AND_TER_CE];
    let ce: CE;
    let strength = PRIMARY;
    let isBoundary = false;
    switch (positions[position]) {
      case 'first tertiary ignorable':
      case 'last tertiary ignorable':
        return [0, 0];
      case 'first secondary ignorable': {
        const { next } = this.nodeForRootCE(0, 0, TERTIARY);
        if (next !== null && next.isTailored && next.strength === TERTIARY) return temporary(next.index, TERTIARY);
        return [0, root.firstTertiaryCE | 0];
      }
      case 'last secondary ignorable':
        ce = [0, root.lastTertiaryCE | 0];
        strength = TERTIARY;
        break;
      case 'first primary ignorable': {
        let node = this.nodeForRootCE(0, 0, SECONDARY).next;
        while (node !== null && node.strength > SECONDARY) node = node.next;
        if (node !== null && node.strength === SECONDARY && node.isTailored) {
          if (node.hasBefore3) node = node.next.next;
          return temporary(node.index, SECONDARY);
        }
        ce = [0, root.firstSecondaryCE | 0];
        strength = SECONDARY;
        break;
      }
      case 'last primary ignorable':
        ce = [0, root.lastSecondaryCE | 0];
        strength = SECONDARY;
        break;
      case 'first variable':
        ce = primary(root.firstPrimary);
        isBoundary = true;
        break;
      case 'last variable': {
        const [hi, lo] = root.lastCEBefore(variableTop + 1);
        ce = [hi | 0, lo | 0];
        break;
      }
      case 'first regular':
        ce = primary(root.firstPrimaryAtLeast(variableTop + 1));
        isBoundary = true;
        break;
      case 'last regular':
        // where the Han characters start
        ce = primary(root.firstPrimaryAtLeast(data.firstPrimaryForGroup(SCRIPT_HAN) >>> 0));
        break;
      case 'first implicit': {
        const iterator = new CollationIterator(data);
        iterator.setUTF16('\u4e00', 0, false, false);
        iterator.nextCE();
        ce = [iterator.hi[0], iterator.lo[0]];
        break;
      }
      case 'last implicit':
        throw unsupported('reset to [last implicit] not supported');
      case 'first trailing':
        ce = primary(FIRST_TRAILING_PRIMARY);
        isBoundary = true;
        break;
      default:
        throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR, 'LDML forbids tailoring to U+FFFF');
    }

    let node = this.nodeForRootCE(ce[0], ce[1], strength);
    if ((position & 1) === 0) {
      // [first x]: The boundary of a group is not a real character.
      if (isBoundary && !node.hasBefore2 && !node.hasBefore3) {
        if (node.next !== null) {
          node = node.next;
          ce = temporary(node.index, strength);
        } else {
          const p = ce[0] >>> 0;
          ce = primary(root.primaryAfter(p, root.find(p), this.isCompressible(p)));
          node = this.nodeForRootCE(ce[0], ce[1], PRIMARY);
        }
      }
      if (node.hasBefore2 || node.hasBefore3) {
        // the first one that was tailored before it with a weaker strength
        if (node.hasBefore2) node = node.next.next;
        if (node.hasBefore3) node = node.next.next;
        ce = temporary(node.index, strength);
      }
    } else {
      // [last x]: what was tailored after it
      while (node.next !== null && node.next.strength >= strength) node = node.next;
      if (node.isTailored) ce = temporary(node.index, strength);
    }
    return ce;
  }

  // ---- nodes ----

  private newNode(strength: number, weight: number, isTailored = false): Node {
    const node = new Node(this.nodes.length, strength, weight, isTailored);
    this.nodes.push(node);
    return node;
  }

  private insertAfter(previous: Node, node: Node): Node {
    node.previous = previous;
    node.next = previous.next;
    if (node.next !== null) node.next.previous = node;
    previous.next = node;
    return node;
  }

  /** The node of the last CE that is at least as strong; drops those after it. */
  private nodeForCEs(strength: number): Node {
    const { ces } = this;
    while (ces.length > 0 && strengthOf(ces.hi[ces.length - 1], ces.lo[ces.length - 1]) > strength) --ces.length;
    if (ces.length === 0) ces.push(0, 0);
    const hi = ces.hi[ces.length - 1];
    const lo = ces.lo[ces.length - 1];
    if (isTemporary(lo)) return this.nodes[temporaryIndex(hi, lo)];
    if (hi >>> 24 === UNASSIGNED_IMPLICIT_BYTE) {
      throw unsupported('tailoring relative to an unassigned code point not supported');
    }
    return this.nodeForRootCE(hi, lo, strength);
  }

  private nodeForRootCE(hi: number, lo: number, strength: number): Node {
    let node = this.nodeForPrimary(hi >>> 0);
    if (strength >= SECONDARY) node = this.weakNode(node, lo >>> 16, SECONDARY);
    if (strength >= TERTIARY) node = this.weakNode(node, lo & ONLY_TERTIARY_MASK, TERTIARY);
    return node;
  }

  private nodeForPrimary(p: number): Node {
    let node = this.primaryNodes.get(p);
    if (node === undefined) {
      node = this.newNode(PRIMARY, p);
      this.primaryNodes.set(p, node);
    }
    return node;
  }

  /** The node for a secondary or tertiary weight of the root collation after a stronger node. */
  private weakNode(node: Node, weight: number, strength: number): Node {
    if (weight === COMMON_WEIGHT16) return findCommon(node, strength);
    const isSecondary = strength === SECONDARY;
    if (weight !== 0 && weight < COMMON_WEIGHT16 && !(isSecondary ? node.hasBefore2 : node.hasBefore3)) {
      // The first one below the common weight, which needs its own node now.
      const below = this.newNode(strength, weight);
      const common = this.newNode(strength, COMMON_WEIGHT16);
      if (isSecondary) {
        common.hasBefore3 = node.hasBefore3;
        node.hasBefore3 = false;
        node.hasBefore2 = true;
      } else {
        node.hasBefore3 = true;
      }
      this.insertAfter(node, below);
      this.insertAfter(below, common);
      return below;
    }
    let next: Node | null;
    while ((next = node.next) !== null) {
      if (next.strength < strength) break;
      if (next.strength === strength && !next.isTailored) {
        if (next.weight === weight) return next;
        if (next.weight > weight) break;
      }
      node = next;
    }
    return this.insertAfter(node, this.newNode(strength, weight));
  }

  private insertTailored(node: Node, strength: number): Node {
    if (strength >= SECONDARY) node = findCommon(node, SECONDARY);
    if (strength >= TERTIARY) node = findCommon(node, TERTIARY);
    while (node.next !== null && node.next.strength > strength) node = node.next;
    return this.insertAfter(node, this.newNode(strength, 0, true));
  }

  // ---- mappings ----

  addRelation(strength: number, prefix: string, s: string, extension: string): void {
    const { ces } = this;
    const nfdPrefix = nfd(prefix);
    const nfdString = nfd(s);
    const { length } = nfdString;
    if (length >= 2) {
      // The Jamo of a Hangul syllable are not visible for contractions.
      const first = nfdString.charCodeAt(0);
      if (isJamoL(first) || isJamoV(first)) {
        throw unsupported('contractions starting with conjoining Jamo L or V not supported');
      }
      const last = nfdString.charCodeAt(length - 1);
      if (isJamoL(last) || (isJamoV(last) && isJamoL(nfdString.charCodeAt(length - 2)))) {
        throw unsupported('contractions ending with conjoining Jamo L or L+V not supported');
      }
    }

    if (strength !== IDENTICAL) {
      const node = this.nodeForCEs(strength);
      const hi = ces.hi[ces.length - 1];
      const lo = ces.lo[ces.length - 1];
      if (strength === PRIMARY && !isTemporary(lo) && hi === 0) {
        throw unsupported('tailoring primary after ignorables not supported');
      }
      if (strength === QUATERNARY && hi === 0 && lo === 0) {
        throw unsupported('tailoring quaternary after tertiary ignorables not supported');
      }
      // The CE may get stronger but not weaker.
      const { index } = this.insertTailored(node, strength);
      this.setLast(temporary(index, Math.min(strength, strengthOf(hi, lo))));
    }
    this.setCaseBits(nfdString);

    const lengthWithoutExtension = ces.length;
    if (extension !== '') {
      this.dataBuilder.getCEs('', nfd(extension), ces);
      if (ces.length > MAX_EXPANSION) {
        throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR, 'extension string adds too many collation elements (more than 31 total)');
      }
    }
    let ce32 = UNASSIGNED_CE32;
    if ((prefix !== nfdPrefix || s !== nfdString) && isFCD(prefix) && !ignored(s)) {
      // in case that the following does not find it
      ce32 = this.addIfDifferent(prefix, s, ces, ce32);
    }
    ce32 = this.addIfDifferent(nfdPrefix, nfdString, ces, ce32);
    this.addEquivalents(nfdPrefix, nfdString, ces, ce32);
    this.addTailComposites(nfdPrefix, nfdString);
    ces.length = lengthWithoutExtension;
  }

  /** The case bits of the CEs in the root collation. */
  private setCaseBits(s: string): void {
    const { ces } = this;
    let primaries = 0;
    for (let i = 0; i < ces.length; ++i) if (strengthOf(ces.hi[i], ces.lo[i]) === PRIMARY) ++primaries;
    const cases: number[] = [];
    if (primaries > 0) {
      const iterator = new CollationIterator(this.data);
      iterator.setUTF16(s, 0, false, false);
      const all: number[] = [];
      for (let p = iterator.nextCE(); p !== NO_CE_PRIMARY; p = iterator.nextCE()) {
        if (p !== 0) all.push((iterator.lo[iterator.current] >> 14) & 3);
      }
      // mixed case for the last one if there are others after it
      const last = all[primaries - 1];
      cases.push(...all.slice(0, primaries));
      if (all.slice(primaries).some((x) => x !== last)) cases[primaries - 1] = 1;
    }
    let next = 0;
    for (let i = 0; i < ces.length; ++i) {
      let lo = ces.lo[i] & ~0xc000;
      const strength = strengthOf(ces.hi[i], lo);
      if (strength === PRIMARY) lo |= (cases[next++] ?? 0) << 14;
      else if (strength === TERTIARY) lo |= 0x8000;
      ces.lo[i] = lo;
    }
  }

  /** Maps prefix | s to the CEs unless it already gives the same; returns their CE32 if it was needed. */
  private addIfDifferent(prefix: string, s: string, ces: Elements, ce32: number): number {
    const { oldCEs, dataBuilder } = this;
    oldCEs.length = 0;
    dataBuilder.getCEs(prefix, s, oldCEs);
    if (!oldCEs.equals(ces)) {
      if (ce32 === UNASSIGNED_CE32) ce32 = dataBuilder.encode(ces);
      dataBuilder.addCE32(prefix, s, ce32);
    }
    return ce32;
  }

  /** Adds the mapping for the canonically equivalent strings. */
  private addEquivalents(nfdPrefix: string, nfdString: string, ces: Elements, ce32: number): void {
    const prefixes = equivalentPieces(nfdPrefix);
    const strings = equivalentPieces(nfdString);
    let count = 0;
    for (const prefix of combinations(prefixes)) {
      if (!isFCD(prefix)) continue;
      for (const s of combinations(strings)) {
        if (count++ > MAX_CLOSURE) throw new IcuError(U_INPUT_TOO_LONG_ERROR);
        if (ignored(s) || (prefix === nfdPrefix && s === nfdString)) continue;
        ce32 = this.addIfDifferent(prefix, s, ces, ce32);
      }
    }
  }

  /** Adds strings where the last starter is part of a composite with more combining marks. */
  private addTailComposites(nfdPrefix: string, nfdString: string): void {
    let end = nfdString.length;
    let starter: number;
    for (;;) {
      if (end === 0) return;
      starter = nfdString.codePointAt(end - 1);
      if ((starter & ~0x3ff) === 0xdc00 && end > 1) starter = nfdString.codePointAt(end - 2);
      if (getCombiningClass(starter) === 0) break;
      end -= starter > 0xffff ? 2 : 1;
    }
    if (isJamoL(starter)) return;
    const ces = new Elements();
    for (const composite of getCanonStartSet(starter)) {
      const merged = merge(nfdString, end, composite);
      if (merged === null) continue;
      const [decomposed, composed] = merged;
      ces.length = 0;
      this.dataBuilder.getCEs(nfdPrefix, decomposed, ces);
      if (ces.length > MAX_EXPANSION) continue;
      const ce32 = this.addIfDifferent(nfdPrefix, composed, ces, UNASSIGNED_CE32);
      if (ce32 !== UNASSIGNED_CE32) this.addEquivalents(nfdPrefix, decomposed, ces, ce32);
    }
  }

  /** Gives composites the CEs of their decomposition. */
  private closeOverComposites(): void {
    const ces = new Elements();
    forEachComposite((c) => {
      const s = String.fromCodePoint(c);
      ces.length = 0;
      this.dataBuilder.getCEs('', nfd(s), ces);
      if (ces.length <= MAX_EXPANSION) this.addIfDifferent('', s, ces, UNASSIGNED_CE32);
    });
  }

  // ---- weights ----

  private makeTailoredCEs(): void {
    const lists = Array.from(this.primaryNodes.values()).sort((a, b) => a.weight - b.weight);
    for (const list of lists) this.makeWeights(list);
  }

  /** Finds weights for the tailored nodes of one list. */
  private makeWeights(start: Node): void {
    const { root } = this;
    const primaries = new Weights();
    const secondaries = new Weights();
    const tertiaries = new Weights();
    let p = start.weight;
    let s = p === 0 ? 0 : COMMON_WEIGHT16;
    let t = s;
    let q = 0;
    let pTailored = false;
    let sTailored = false;
    let tTailored = false;
    const index = p === 0 ? 0 : root.find(p);

    for (let node = start.next; node !== null; node = node.next) {
      const { strength, isTailored } = node;
      if (strength === QUATERNARY) {
        if (q === 3) throw noGap('quaternary');
        ++q;
      } else {
        q = 0;
        if (strength === TERTIARY) {
          if (!isTailored) {
            t = node.weight;
          } else {
            if (!tTailored) {
              let limit: number;
              if (t === 0) {
                t = root.tertiaryBoundary - 0x100;
                limit = root.firstTertiaryCE & ONLY_TERTIARY_MASK;
              } else if (!pTailored && !sTailored) {
                limit = root.tertiaryAfter(index, s, t);
              } else {
                limit = t === BEFORE_WEIGHT16 ? COMMON_WEIGHT16 : root.tertiaryBoundary;
              }
              tertiaries.initForTertiary();
              if (!tertiaries.alloc(t, limit, countTailored(node, TERTIARY))) throw noGap('tertiary');
            }
            t = tertiaries.next();
          }
          tTailored = isTailored;
        } else {
          if (strength === SECONDARY) {
            if (!isTailored) {
              s = node.weight;
            } else {
              if (!sTailored) {
                let limit: number;
                if (s === 0) {
                  s = root.secondaryBoundary - 0x100;
                  limit = root.firstSecondaryCE >>> 16;
                } else if (!pTailored) {
                  limit = root.secondaryAfter(index, s);
                } else {
                  limit = s === BEFORE_WEIGHT16 ? COMMON_WEIGHT16 : root.secondaryBoundary;
                }
                // The weights up to this one are for compression in sort keys.
                if (s === COMMON_WEIGHT16) s = root.lastCommonSecondary;
                secondaries.initForSecondary();
                if (!secondaries.alloc(s, limit, countTailored(node, SECONDARY))) throw noGap('secondary');
              }
              s = secondaries.next();
            }
            sTailored = isTailored;
          } else {
            if (!pTailored) {
              const compressible = this.isCompressible(p);
              primaries.initForPrimary(compressible);
              const limit = root.primaryAfter(p, index, compressible);
              if (!primaries.alloc(p, limit, countTailored(node, PRIMARY))) throw noGap('primary');
              pTailored = true;
            }
            p = primaries.next();
            s = COMMON_WEIGHT16;
            sTailored = false;
          }
          t = s === 0 ? 0 : COMMON_WEIGHT16;
          tTailored = false;
        }
      }
      if (isTailored) node.ce = [p | 0, (s << 16) | t | (q << 6)];
    }
  }
}

/**
 * Combines the combining marks after the last starter with those of a composite that starts with it.
 * Returns the string in NFD and with the composite, or null if they do not go together.
 */
function merge(s: string, end: number, composite: number): [decomposed: string, composed: string] | null {
  const decomposition = nfd(String.fromCodePoint(composite));
  const starterLength = decomposition.codePointAt(0) > 0xffff ? 2 : 1;
  if (starterLength === decomposition.length || s.slice(end) === decomposition.slice(starterLength)) return null;

  let decomposed = s.slice(0, end);
  let composed = s.slice(0, end - starterLength) + String.fromCodePoint(composite);
  let i = end;
  let j = starterLength;
  let sourceCC = 0;
  let cc = 0;
  while (i < s.length) {
    const source = s.codePointAt(i);
    sourceCC = getCombiningClass(source);
    if (j >= decomposition.length) break;
    const c = decomposition.codePointAt(j);
    cc = getCombiningClass(c);
    // The composite would hide a mark that belongs before or between its own ones.
    if (cc === 0 || sourceCC < cc || (sourceCC === cc && c !== source)) return null;
    const mark = String.fromCodePoint(c);
    decomposed += mark;
    j += mark.length;
    if (sourceCC === cc) i += mark.length;
  }
  if (i < s.length) {
    if (sourceCC < cc) return null;
    decomposed += s.slice(i);
    composed += s.slice(i);
  } else {
    decomposed += decomposition.slice(j);
  }
  return [decomposed, composed];
}

function* filter<T>(items: Iterable<T>, accept: (item: T) => boolean): Generator<T> {
  for (const item of items) if (accept(item)) yield item;
}
