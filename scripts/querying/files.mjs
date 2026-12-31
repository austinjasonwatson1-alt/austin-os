/** Reads and writes the private folder for the query commands. Everything decided lives in desk, packet and log. */
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { readLog, writeLog } from './log.mjs';
import { newest, parseAiUse } from './packet.mjs';

export const stop = (msg) => { console.error(msg); process.exit(1); };
export const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
/** Local calendar date: a query sent in the evening belongs to that day. */
export function localToday(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

export function open() {
  if (!existsSync('querying/agents.json')) stop('querying/agents.json isn’t there: clone the private austin-querying repo beside this one first.');
  const book = JSON.parse(read('querying/agents.json'));
  const dir = 'querying/materials';
  const files = Object.fromEntries(Object.entries(newest(existsSync(dir) ? readdirSync(dir) : [])).map(([k, v]) => [k, { ...v, text: read(`${dir}/${v.file}`) }]));
  return { book, agents: book.agents, log: readLog(read('querying/log.csv'), book.agents), use: parseAiUse(read('querying/ai-use.md')), files };
}

/** Write beside, then swap in, so a crash can't leave half a file. */
function swap(path, text) { writeFileSync(`${path}.new`, text); renameSync(`${path}.new`, path); }
export const saveBook = (book) => swap('querying/agents.json', JSON.stringify(book, null, 2) + '\n');
export const saveLog = (rows) => swap('querying/log.csv', writeLog(rows));
