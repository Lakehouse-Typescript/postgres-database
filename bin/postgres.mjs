#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { run } from '../dist/cli.mjs';

const args = process.argv.slice(2);
// With a value, -h keeps its PostgreSQL host meaning.
if (args.length === 1 && args[0] === '-h') args[0] = '--help';
await run('postgres', fileURLToPath(import.meta.url), args);
