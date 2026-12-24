// Dates and times without BigInt: microseconds since 2000 are exact as doubles for 285 years to both sides.
import type { Mem } from './c.ts';
import type { pg_tm } from '../include/pgtime.ts';

const DAY = 86400000000;

/** The day since 2000 and the microseconds within it. */
export function splitDay(t: number): [number, number] { let day = Math.floor(t / DAY), rest = t - day * DAY; if (rest < 0) { day--; rest += DAY; } else if (rest >= DAY) { day++; rest -= DAY; } return [day, rest]; }
/** Year, month (from 1) and day of a Julian day, like j2date(). */
export function setDate(tm: pg_tm, jd: number): void {
  let j = jd + 32044, q = Math.floor(j / 146097); const extra = (j - q * 146097) * 4 + 3; j += 60 + q * 3 + Math.floor(extra / 146097);
  q = Math.floor(j / 1461); j -= q * 1461; let y = Math.floor(j * 4 / 1461); j = (y !== 0 ? (j + 305) % 365 : (j + 306) % 366) + 123; y += q * 4;
  tm.tm_year = y - 4800; q = (j * 2141) >>> 16; tm.tm_mday = j - ((7834 * q) >>> 8); tm.tm_mon = ((q + 10) % 12) + 1;
}
/** Hours, minutes and seconds of a time of day; the result is the microseconds left. */
export function setTime(tm: pg_tm, t: number): number {
  const s = Math.floor(t / 1000000), m = (s / 60) | 0, h = (m / 60) | 0; tm.tm_hour = h; tm.tm_min = m - h * 60; tm.tm_sec = s - m * 60; return t - s * 1000000;
}
/** timesub() for a zone without leap seconds: the fields of a time at an offset from UTC. */
export function setLocal(tm: pg_tm, t: number, offset: number): void {
  const local = t + offset, day = Math.floor(local / 86400), rem = local - day * 86400; setDate(tm, day + 2440588); setTime(tm, rem * 1000000);
  const y = tm.tm_year, m = tm.tm_mon - 1, leap = (y & 3) === 0 && (y % 100 !== 0 || y % 400 === 0) ? 1 : 0;
  tm.tm_yday = BEFORE[m] + (m > 1 ? leap : 0) + tm.tm_mday - 1; tm.tm_wday = (((day + 4) % 7) + 7) % 7; tm.tm_mon = m; tm.tm_year = y - 1900; tm.tm_isdst = 0; tm.tm_gmtoff = offset;
}
const BEFORE = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

const two = (u: Uint8Array | Int8Array, p: number, v: number): void => { const t = (v / 10) | 0; u[p] = 48 + t; u[p + 1] = 48 + v - t * 10; };
/** "2020-01-02 03:04:05.6": where it ends. The year has four digits. */
export function writeStamp(m: Mem, p: number, tm: pg_tm, fsec: number): number {
  const u = m.u8, y = tm.tm_year, c = (y / 100) | 0; two(u, p, c); two(u, p + 2, y - c * 100); u[p + 4] = 45; two(u, p + 5, tm.tm_mon); u[p + 7] = 45; two(u, p + 8, tm.tm_mday); u[p + 10] = 32;
  two(u, p + 11, tm.tm_hour); u[p + 13] = 58; two(u, p + 14, tm.tm_min); u[p + 16] = 58; two(u, p + 17, tm.tm_sec); p += 19;
  if (fsec > 0) { u[p] = 46; let end = p + 7; for (let i = end - 1; i > p; i--) { const q = (fsec / 10) | 0; u[i] = 48 + fsec - q * 10; fsec = q; } while (u[end - 1] === 48) end--; p = end; }
  return p;
}
/** "+02" for an offset of whole hours: false if there is more to say. */
export function writeZone(m: Mem, p: number, tz: number): boolean { const t = Math.abs(tz); if (t % 3600 !== 0 || t >= 360000) return false; m.u8[p] = tz <= 0 ? 43 : 45; two(m.u8, p + 1, t / 3600); return true; }
/** Two digits of a date or time. */
export const writeTwo = (m: Mem, p: number, v: number): void => two(m.u8, p, v);
/** Microseconds since 2000 of a date and time in an ordinary year, or NaN. */
export function ordinary(tm: pg_tm, day: number, fsec: number): number {
  return tm.tm_year > 1800 && tm.tm_year < 2200 && tm.tm_hour >= 0 && tm.tm_hour <= 24 ? day * DAY + ((tm.tm_hour * 60 + tm.tm_min) * 60 + tm.tm_sec) * 1000000 + fsec : NaN;
}
/** Writes an interval of days and time, both with the sign of t. */
export function writeSpan(m: Mem, o: number, t: number): void { const [day, rest] = splitDay(Math.abs(t)); m.setN64(o, t < 0 ? -rest : rest); m.setI32(o + 8, t < 0 ? -day : day); m.setI32(o + 12, 0); }
