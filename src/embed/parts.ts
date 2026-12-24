// The built engine is a few files, see tools/split.ts. Each has a function; the
// first makes the engine and calls the others when it needs them.

export type Engine = typeof import('../engine.ts') & { /** Load a part now instead of when it is needed: 1 has what sessions use. */ load(part: number): void; /** Start again, as fresh as a new one: nothing of the last run is left but compiled code. */ reset(): void };

/** A fresh engine, with state of its own. */
export function fresh(part: (k: number) => (...a: any[]) => void): Engine {
  const module: any = { exports: {} }; part(0)(module, part); for (const f of ['load', 'reset']) Object.defineProperty(module.exports, f, { value: module[f] }); return module.exports;
}

/** Engines whose database was closed, for the next one: they start quickly and their code is compiled. */
export class Spare {
  readonly #used: Engine[] = []; readonly #ready: Engine[] = [];
  take(): Engine | undefined { const e = this.#used.pop(); if (!e) return this.#ready.pop(); e.reset(); return e; }
  /** Takes an engine back. What it holds goes as soon as there is a moment, not while somebody waits for the end of `close()`. */
  give(e: Engine): void {
    if (this.#used.length + this.#ready.length >= 4) return; this.#used.push(e);
    const t: any = setTimeout(() => { const i = this.#used.indexOf(e); if (i < 0) return; this.#used.splice(i, 1); e.reset(); this.#ready.push(e); }, 0); t?.unref?.();
  }
}
