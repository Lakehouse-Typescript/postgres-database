import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { NodeServer } from './server.ts';

/** Choose a port for PostgreSQL when the caller requests an ephemeral one. */
export function freePort(host: string): Promise<number> {
  const first = host.split(',')[0].trim();
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, first === '*' ? undefined : first || '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** The postmaster records the first successful listener of each kind. */
export async function waitForAddress(server: NodeServer, user: string): Promise<{ dataDir: string; port: number; url: string } | null> {
  let ended = false;
  void server.ended.then(() => { ended = true; });
  while (!ended) {
    const dataDir = server.dataDir;
    if (server.listening && dataDir) {
      let lines: string[] = [];
      try { lines = fs.readFileSync(path.join(dataDir, 'postmaster.pid'), 'utf8').split('\n'); }
      catch { /* the file is being updated */ }
      // A different server may already have a ready file in this folder.
      if (Number(lines[0]) === server.pid && /^(ready|standby)\s*$/.test(lines[7] ?? '')) {
        const port = Number(lines[3]), socketDir = lines[4], host = lines[5];
        let address: string;
        if (!host) address = encodeURIComponent(path.resolve(dataDir, socketDir));
        else if (host === '*' || host === '0.0.0.0') address = 'localhost';
        else if (host === '::') address = '[::1]';
        else address = host.includes(':') ? `[${host}]` : host;
        return { dataDir, port, url: `postgresql://${encodeURIComponent(user)}@${address}:${port}/postgres` };
      }
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return null;
}
