import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export class ConfigData extends Struct {
  name: Ptr = null;
  setting: Ptr = null;
  $copy(s: any): void { this.name = s.name; this.setting = s.setting; }
  $clear(): void { this.name = null; this.setting = null; }
  static at(p: ConfigData, i: number): ConfigData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["setting", 8, "ptr", 0]];
}
