#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { run } from '../dist/cli.mjs';

await run('serve', fileURLToPath(import.meta.url), process.argv.slice(2));
