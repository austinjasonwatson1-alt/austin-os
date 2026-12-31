/** npm run query:check -- <saved desk page.html>   Compares agents.json with the desk and writes the two reports. */
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { batchSizes, differences, gapTotals, readDesk, requirementsReport, sample, sharedAgencies, spotCheck } from './desk.mjs';

const page = process.argv[2];
if (!page) { console.error('Give the path of the saved desk page.'); process.exit(1); }
if (!existsSync('querying')) { console.error('querying/ leads nowhere: clone the private austin-querying repo beside this one first.'); process.exit(1); }
const desk = readDesk(readFileSync(page, 'utf8'));
const file = JSON.parse(readFileSync('querying/agents.json', 'utf8'));

const diff = differences(desk, file);
const clashes = sharedAgencies(file).filter((s) => s.sameBatch);
console.log(`Agents: desk ${desk.agents.length}, agents.json ${file.agents.length}`);
console.log(`Batches: ${batchSizes(file).map(([b, n]) => `${b ?? 'none'}: ${n}`).join(', ')}`);
console.log(`Not found: ${gapTotals(file).map(([g, n]) => `${g} ${n}`).join(', ')}`);
console.log(diff.length ? `DIFFERENCES\n${diff.join('\n')}` : 'Every field of every agent matches the desk.');
console.log(clashes.length ? `SAME AGENCY IN ONE BATCH: ${clashes.map((c) => c.agency).join(', ')}` : 'No batch has two agents from one agency.');

const five = sample(file.agents, 5, randomInt);
mkdirSync('querying/reports', { recursive: true });
writeFileSync('querying/reports/requirements.md', requirementsReport(file));
writeFileSync('querying/reports/spot-check.md', spotCheck(five));
console.log(`Spot check: ${five.map((a) => a.name).join(', ')}`);
process.exit(diff.length || clashes.length ? 1 : 0);
