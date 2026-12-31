/**
 * npm run query:packet -- show <agent>        what's on file for an agent, before the live recheck
 * npm run query:packet -- write <facts.json>  checks the facts, writes the packet, records the recheck in agents.json
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { active, findAgent, newest, packet, parseAiUse, parseCsv, problems, warnings } from './packet.mjs';

const stop = (msg) => { console.error(msg); process.exit(1); };
const [cmd, arg] = process.argv.slice(2);
if (!['show', 'write'].includes(cmd) || !arg) stop('Use: show <agent>, or write <facts.json>.');
if (!existsSync('querying/agents.json')) stop('querying/agents.json isn’t there: clone the private austin-querying repo beside this one first.');

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const book = JSON.parse(read('querying/agents.json'));
const log = parseCsv(read('querying/log.csv'));
const use = parseAiUse(read('querying/ai-use.md'));
const dir = 'querying/materials';
const files = Object.fromEntries(Object.entries(newest(existsSync(dir) ? readdirSync(dir) : [])).map(([k, v]) => [k, { ...v, text: read(`${dir}/${v.file}`) }]));
const find = (q) => { try { return findAgent(book.agents, q); } catch (e) { return stop(e.message); } };

if (cmd === 'show') {
  const a = find(arg);
  console.log(JSON.stringify(a, null, 2));
  const out = log.filter((r) => active(r) && (r.agent_id === a.id || book.agents.find((x) => x.id === r.agent_id)?.agency === a.agency));
  console.log(`In play at ${a.agency}: ${out.map((r) => `${r.agent_id} (${r.status}, ${r.date_sent})`).join(', ') || 'nobody'}`);
  console.log(`Materials: ${Object.values(files).map((f) => f.file).join(', ') || 'none yet'}`);
  process.exit(0);
}

const facts = JSON.parse(readFileSync(arg, 'utf8'));
const agent = find(facts.agent ?? '');
const d = new Date();
const today = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
const wrong = problems(facts, today);
if (wrong.length) stop(`No packet written:\n- ${wrong.join('\n- ')}`);

// Austin ticks packets by hand. Never replace one whose ticks aren't committed yet.
mkdirSync('querying/packets', { recursive: true });
const path = `querying/packets/${agent.id}.md`;
if (existsSync(path) && execFileSync('git', ['-C', 'querying/', 'status', '--porcelain', '--', `packets/${agent.id}.md`], { encoding: 'utf8' }).trim()) {
  stop(`${path} has changes that aren’t committed. Commit them first, so no ticks are lost.`);
}
const again = existsSync(path);
writeFileSync(path, packet({ agent, facts, log, use, agents: book.agents, files }));
const { agent: _, ...recheck } = facts;
Object.assign(agent, { checked: facts.date, recheck });
writeFileSync('querying/agents.json.new', JSON.stringify(book, null, 2) + '\n');
renameSync('querying/agents.json.new', 'querying/agents.json');

const w = warnings({ agent, facts, log, use, agents: book.agents });
console.log(`Wrote ${path}${again ? ' (the ticks start over, since every fact was rechecked)' : ''}.`);
for (const s of w.stop) console.log(`STOP: ${s}`);
for (const s of w.look) console.log(`Check: ${s}`);
