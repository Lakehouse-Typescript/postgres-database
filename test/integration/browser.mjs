import { readFile } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright-core';

/** Give each test a fresh profile, while keeping IndexedDB between browser launches. */
export async function openBrowser(profile) {
  const engine = process.env.BROWSER ?? 'chromium';
  const browser = { chromium, firefox, webkit }[engine];
  const context = await browser.launchPersistentContext(profile, {
    executablePath: process.env.BROWSER_BIN, headless: true,
  });
  await context.route('http://localhost/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<title>Persistence test</title>' });
    if (!/^\/[\w-]+\.(mjs|bin)$/.test(path)) return route.fulfill({ status: 404 });
    const body = await readFile(new URL(`../../dist${path}`, import.meta.url));
    await route.fulfill({ contentType: path.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream', body });
  });
  return context;
}

export async function newPage(context) {
  const page = await context.newPage();
  await page.goto('http://localhost/');
  await page.evaluate(async () => { window.Postgres = (await import('/browser.mjs')).Postgres; });
  return page;
}
