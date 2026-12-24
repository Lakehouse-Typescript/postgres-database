// The postgres command for test runs: SIGUSR2 prints what each thread is doing.
import { fileURLToPath } from 'node:url';
import { run } from '../node/cli.ts';
import { stacksOnSignal } from './stacks.ts';
stacksOnSignal(); await run('postgres', fileURLToPath(import.meta.url), process.argv.slice(2));
