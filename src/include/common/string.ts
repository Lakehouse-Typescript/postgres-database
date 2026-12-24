import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';

export class PromptInterruptContext extends Struct {
  /** existing longjmp buffer */
  jmpbuf: any = null;
  /** flag that enables longjmp-on-interrupt */
  enabled: Arr<number> = null;
  /** indicates whether cancellation occurred */
  canceled: boolean = false;
  $copy(s: any): void { this.jmpbuf = s.jmpbuf; this.enabled = s.enabled; this.canceled = s.canceled; }
  $clear(): void { this.jmpbuf = null; this.enabled = null; this.canceled = false; }
  static at(p: PromptInterruptContext, i: number): PromptInterruptContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["jmpbuf", 0, "ptr", 0], ["enabled", 8, "ptr", 0], ["canceled", 16, "bool", 0]];
}
