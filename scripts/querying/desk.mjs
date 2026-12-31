/** Agent Query Desk → querying/agents.json. Pure functions only; the commands are import.mjs and check.mjs. */
import { isDeepStrictEqual } from 'node:util';

/** The desk's sample codes, in words. */
export const SAMPLE = {
  p1: 'first page', p5: 'first 5 pages', p10: 'first 10 pages', p20: 'first 20 pages', p30: 'first 30 pages',
  p50: 'first three chapters or 50 pages', ch1: 'first chapter', ch12: 'first one to two chapters', ch3: 'first three chapters',
  full: 'full manuscript',
};
const SYNOPSIS = { yes: 'synopsis', short: '2–4 paragraph synopsis', request: 'synopsis' };
const EXTRA = { comps: '2–3 comps', bio: 'bio', pitch: 'one-line pitch', marketing: 'marketing plan', social: 'social media presence' };

const BLOCK = /<script id="desk-data" type="application\/json">([\s\S]*?)<\/script>/g;

/** The JSON the desk page carries. Throws rather than guess if it isn't exactly one block of agents. */
export function readDesk(html) {
  const blocks = [...html.matchAll(BLOCK)];
  if (blocks.length !== 1) throw new Error(`Expected one desk-data block in the page, found ${blocks.length}.`);
  const desk = JSON.parse(blocks[0][1]);
  if (!Array.isArray(desk.agents) || !desk.agents.length) throw new Error('The desk-data block has no agents.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desk.verified ?? '')) throw new Error('The desk has no date for when it was checked.');
  return desk;
}

/** Every desk field is kept as it was; `checked` is the only addition to an agent. */
export function toAgentsFile(desk, meta) {
  return {
    source: { name: 'Agent Query Desk', checked: desk.verified, ...meta },
    batchCount: desk.batchCount,
    agents: desk.agents.map((a) => ({ ...a, checked: desk.verified })),
    comps: desk.comps ?? [],
    held: desk.held ?? [],
    skip: desk.skip ?? [],
  };
}

/** Where the file and the desk disagree, one line each. Empty means they match field by field. */
export function differences(desk, file) {
  const out = [];
  const mine = new Map(file.agents.map((a) => [a.id, a]));
  if (mine.size !== file.agents.length) out.push('agents.json repeats an agent id');
  if (file.agents.length !== desk.agents.length) out.push(`desk has ${desk.agents.length} agents, agents.json has ${file.agents.length}`);
  if (file.batchCount !== desk.batchCount) out.push('the number of batches differs');
  for (const want of desk.agents) {
    const got = mine.get(want.id);
    if (!got) { out.push(`${want.id}: missing from agents.json`); continue; }
    for (const k of new Set([...Object.keys(want), ...Object.keys(got)])) {
      // Added here, after the desk: when it was last checked, what the live recheck found, and batch changes.
      if (['checked', 'recheck', 'plan'].includes(k) && !(k in want)) continue;
      if (!isDeepStrictEqual(want[k], got[k])) out.push(`${want.id}: "${k}" differs`);
    }
  }
  const ids = new Set(desk.agents.map((a) => a.id));
  for (const a of file.agents) if (!ids.has(a.id)) out.push(`${a.id}: not on the desk`);
  return out;
}

const listed = (a) => !!(a.sample || a.syn || a.extras?.length);

/** What the desk says to send, in words, or null when it found nothing. */
export function materials(a) {
  if (!listed(a)) return null;
  const onRequest = a.syn === 'request';
  const bits = [a.sample && SAMPLE[a.sample], a.syn && SYNOPSIS[a.syn]].filter(Boolean);
  const extras = (a.extras ?? []).map((x) => EXTRA[x] ?? x);
  if (onRequest) return ['letter only', ...extras].join(' + ') + ` (on request: ${bits.join(' + ')})`;
  return ['letter', ...bits, ...extras].join(' + ');
}

/** The facts a query can't go out without, that the first research pass didn't find. */
export function gaps(a) {
  const out = [];
  if (!listed(a)) out.push('materials');
  else if (!a.sample) out.push('sample pages');
  if (!a.how) out.push('how to send');
  else if (!a.addr) out.push('address or form link');
  // `response` can be text that says no time was given, so only a number of days counts.
  if (!a.respDays) out.push('reply time');
  if (!a.ai) out.push('AI policy');
  if (a.avail === 'check') out.push('open or closed');
  return out;
}

const tally = (list, key) => list.reduce((m, x) => m.set(key(x), (m.get(key(x)) ?? 0) + 1), new Map());

/** Batch sizes, in order, with the agents in no batch last (key null). */
export function batchSizes(file) {
  const t = tally(file.agents, (a) => a.batch ?? null);
  return [...t].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity));
}

/** Agencies with more than one agent on the list. `sameBatch` must be false: one agent per agency at a time. */
export function sharedAgencies(file) {
  const by = new Map();
  for (const a of file.agents) by.set(a.agency, [...(by.get(a.agency) ?? []), a]);
  return [...by].filter(([, l]) => l.length > 1).map(([agency, l]) => {
    const agents = [...l].sort((a, b) => (a.batch ?? Infinity) - (b.batch ?? Infinity));
    const batches = agents.map((a) => a.batch).filter(Boolean);
    return { agency, agents, sameBatch: new Set(batches).size !== batches.length };
  });
}

/** Count of agents missing each fact, most common first. */
export function gapTotals(file) {
  return [...tally(file.agents.flatMap(gaps), (g) => g)].sort((a, b) => b[1] - a[1]);
}

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

/** The missing-requirements report, as Markdown. */
export function requirementsReport(file) {
  const have = file.agents.filter(listed).length;
  const lines = [
    '# What the first research pass didn’t find', '',
    `From the Agent Query Desk, checked ${file.source.checked}. ${have} of ${file.agents.length} agents have materials listed; ${file.agents.length - have} don’t.`,
    'A gap means the pages read didn’t say. It doesn’t mean the agent has no rule.', '',
    '| Not found | Agents |', '|---|---|', ...gapTotals(file).map(([g, n]) => `| ${g} | ${n} |`), '',
  ];
  for (const [batch] of batchSizes(file)) {
    lines.push(`## ${batch === null ? 'In no batch' : `Batch ${batch}`}`, '', '| Agent | Agency | Send | Not found |', '|---|---|---|---|');
    for (const a of file.agents.filter((x) => (x.batch ?? null) === batch)) {
      lines.push(`| ${cell(a.name)} | ${cell(a.agency)} | ${materials(a) ?? '**not listed**'} | ${gaps(a).join(', ') || '–'} |`);
    }
    lines.push('');
  }
  lines.push('## Agencies with more than one agent', '', 'One at a time: the later agent waits until the earlier one has passed or closed.', '');
  for (const s of sharedAgencies(file)) {
    lines.push(`- **${s.agency}**: ${s.agents.map((a) => `${a.name} (${a.batch ? `batch ${a.batch}` : 'no batch'})`).join(', ')}${s.sameBatch ? ' ⚠ same batch' : ''}`);
  }
  return lines.join('\n') + '\n';
}

/** Pick n at random. `rand(max)` returns an integer below max. */
export function sample(list, n, rand) {
  const pool = [...list];
  return Array.from({ length: Math.min(n, pool.length) }, () => pool.splice(rand(pool.length), 1)[0]);
}

/** Five agents, every field, to hold up against the desk by eye. */
export function spotCheck(agents) {
  const show = (v) => (Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? x.join(': ') : x)).join('; ') || '(none)' : v === null || v === '' ? '(none)' : v);
  const lines = ['# Five agents picked at random', '', 'Open each one on the desk and compare. Fields use the desk’s own short names.', ''];
  for (const a of agents) {
    lines.push(`## ${a.name}`, '', '| Field | agents.json |', '|---|---|', ...Object.entries(a).map(([k, v]) => `| ${k} | ${cell(show(v))} |`), '');
  }
  return lines.join('\n');
}
