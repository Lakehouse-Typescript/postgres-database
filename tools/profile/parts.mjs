// Makes tools/parts.txt from what run.sh recorded: node tools/profile/parts.mjs FOLDER...
import fs from 'node:fs';
import path from 'node:path';

const BACKGROUND = /^(PostmasterMain|CheckpointerMain|BackgroundWriterMain|WalWriterMain|AutoVacLauncherMain|StartupProcessMain|PgArchiverMain|SysLoggerMain|WalReceiverMain|WalSummarizerMain|IoWorkerMain|ApplyLauncherMain)$/m;
const SESSION = /^(PostgresMain|AutoVacWorkerMain|BootstrapModeMain|PostgresSingleUserMain|ParallelWorkerMain|BackgroundWorkerMain)$/m;
const background = new Set(), session = new Set();
for (const dir of process.argv.slice(2)) for (const f of fs.readdirSync(dir)) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8'), to = !SESSION.test(text) || /^ApplyLauncherMain$/m.test(text) ? background : session; if (to === background && !BACKGROUND.test(text)) continue;
  for (const name of text.split('\n')) if (name) to.add(name);
}
for (const name of background) session.delete(name);
fs.writeFileSync(path.join(import.meta.dirname, '../parts.txt'), `# functions that background processes use\n${[...background].sort().join('\n')}\n\n# functions that ordinary sessions use\n${[...session].sort().join('\n')}\n`);
console.log(`${background.size} functions for background processes, ${session.size} for sessions`);
