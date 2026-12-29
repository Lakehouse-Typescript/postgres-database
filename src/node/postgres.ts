// The postgres command. The server's main thread runs here; the engine itself
// runs in threads, also for --single, --boot and the like.
import os from 'node:os';
import { basename } from 'node:path';
import { postgresHelp, postgresVersion } from '../common/postgres-help.ts';
import { NodeServer } from './server.ts';
import { runThread, type Program } from './initdb.ts';
import { waitForAddress } from './address.ts';

const ONCE = /^--(single|boot|check|describe-config)$/;
export async function postgresMain(p: Program, args: string[], announceUser?: string): Promise<number> {
  if (args[0] === '--help' || args[0] === '-?') {
    process.stdout.write(postgresHelp(basename(p.program)));
    return 0;
  }
  if (args[0] === '--version' || args[0] === '-V') {
    process.stdout.write(postgresVersion);
    return 0;
  }
  if ((args[0] && ONCE.test(args[0])) || args.includes('-C')) return runThread(p, { args });
  const server = new NodeServer({ ...p, args }); const S = os.constants.signals;
  for (const name of ['SIGHUP', 'SIGINT', 'SIGQUIT', 'SIGTERM', 'SIGUSR1', 'SIGUSR2'] as const) process.on(name, () => server.signal(S[name]));
  if (announceUser !== undefined) {
    const address = await waitForAddress(server, announceUser);
    if (address) process.stdout.write(`connect with: psql "${address.url}"\n`);
  }
  return server.ended;
}
