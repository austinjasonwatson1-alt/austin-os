/** npm run query:import -- <saved desk page.html>   Writes querying/agents.json once; never over an existing one. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readDesk, toAgentsFile } from './desk.mjs';

const page = process.argv[2];
if (!page) { console.error('Give the path of the saved desk page.'); process.exit(1); }
if (!existsSync('querying')) { console.error('querying/ leads nowhere: clone the private austin-querying repo beside this one first.'); process.exit(1); }
const html = readFileSync(page, 'utf8');
const file = toAgentsFile(readDesk(html), { pageSha256: createHash('sha256').update(html).digest('hex') });
try {
  // 'wx' fails if the file is there: later rechecks live in it, and a second import would wipe them.
  writeFileSync('querying/agents.json', JSON.stringify(file, null, 2) + '\n', { flag: 'wx' });
} catch (e) {
  if (e.code !== 'EEXIST') throw e;
  console.error('querying/agents.json already exists, so nothing was changed. Move it aside first if you really want a fresh import.');
  process.exit(1);
}
console.log(`Imported ${file.agents.length} agents, checked ${file.source.checked}.`);
