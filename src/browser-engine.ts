import { fresh, Spare, type Engine, type EnginePart } from './embed/parts.ts';

// Literal paths let bundlers include all the built parts.
export const browserParts = [
  () => import('./engine-0.mjs' as string),
  () => import('./engine-1.mjs' as string),
  () => import('./engine-2.mjs' as string),
  () => import('./engine-3.mjs' as string),
  () => import('./engine-4.mjs' as string),
  () => import('./engine-5.mjs' as string),
  () => import('./engine-6.mjs' as string),
  () => import('./engine-7.mjs' as string),
  () => import('./engine-8.mjs' as string),
  () => import('./engine-9.mjs' as string),
];

const spare = new Spare();

export async function browserEngine(base?: string): Promise<Engine> {
  const idle = spare.take(base);
  if (idle) return idle;

  // A session loads code synchronously. Capture a complete set from this asset directory first.
  const parts = await Promise.all(browserParts.map(async (load, index): Promise<EnginePart> => {
    const part = base
      ? await import(/* @vite-ignore */ /* webpackIgnore: true */ new URL(`engine-${index}.mjs`, base).href)
      : await load();
    if (typeof part.default !== 'function') {
      throw new Error(`Invalid engine part: engine-${index}.mjs. Deploy the browser and engine files from the same build.`);
    }
    return part.default;
  }));
  return fresh((index) => parts[index]);
}

export function releaseBrowserEngine(engine: Engine, base?: string): void {
  spare.give(engine, base);
}
