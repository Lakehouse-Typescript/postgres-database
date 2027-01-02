// Part zero starts an engine. The other parts supply the functions it needs on demand.
export type EnginePart = (...args: any[]) => void;
export type Engine = typeof import('../engine.ts') & {
  /** Load a part now. Part 1 contains the common session functions. */
  load(part: number): void;
  /** Start a new session with the compiled code from the previous one. */
  reset(): void;
};

/** A fresh engine, with state of its own. */
export function fresh(part: (k: number) => EnginePart): Engine {
  const module: { exports: Partial<Engine>; load?: Engine['load']; reset?: Engine['reset'] } = { exports: {} };
  part(0)(module, part);
  for (const key of ['load', 'reset'] as const) {
    Object.defineProperty(module.exports, key, { value: module[key] });
  }
  return module.exports as Engine;
}

interface IdleEngine {
  engine: Engine;
  source?: string;
  ready: boolean;
}

/** Reuse compiled code only for databases opened from the same assets. */
export class Spare {
  readonly #idle: IdleEngine[] = [];

  take(source?: string): Engine | undefined {
    const index = this.#idle.findLastIndex((item) => item.source === source);
    if (index < 0) return undefined;
    const [item] = this.#idle.splice(index, 1);
    if (!item.ready) item.engine.reset();
    return item.engine;
  }

  give(engine: Engine, source?: string): void {
    if (this.#idle.length >= 4) return;
    const item = { engine, source, ready: false };
    this.#idle.push(item);
    // Reset off the close path. A quick reopen may already have taken this entry.
    const timer = setTimeout(() => {
      if (!this.#idle.includes(item)) return;
      engine.reset();
      item.ready = true;
    }, 0);
    if (typeof timer === 'object') timer.unref?.();
  }
}
