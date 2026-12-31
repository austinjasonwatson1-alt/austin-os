/** One agent's checklist: checks the researched facts, counts the materials, works out the warnings. Pure functions only. */

/** Every packet answers all of these, in this order. */
export const TOPICS = {
  open: 'Open or closed', wants: 'What they want', send: 'How to send', materials: 'What to send, with exact counts',
  reply: 'Reply time', silence: 'Whether no reply means no', ai: 'AI policy', fees: 'Fees charged to authors', colleagues: 'Querying colleagues',
};
const STATUS = ['open', 'closed', 'unknown'];
/** none: no rule found on pages that were read. asks: a form question. text: no AI-written text. help: no AI feedback or query help either. */
const AI_RULES = ['none', 'asks', 'text', 'help', 'unknown'];

const isUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s/]+\.[^\s]+$/.test(u);
const unquoted = (s) => s.replace(/“[^”]*”|"[^"]*"/g, '');

/**
 * What's wrong with a facts file; empty means it can become a packet.
 * Each topic is exactly one of: {value, says, url} confirmed · {silent: url} read, but it doesn't say · {unconfirmed: why, look?: url}.
 */
export function problems(f, today) {
  const out = [];
  if (f.date !== today) out.push(`date must be today (${today}): facts are rechecked live for every packet`);
  if (!STATUS.includes(f.status)) out.push(`status must be one of ${STATUS.join(', ')}`);
  if (!AI_RULES.includes(f.aiRule)) out.push(`aiRule must be one of ${AI_RULES.join(', ')}`);
  if (![true, false, null].includes(f.fee)) out.push('fee must be true, false or null (not confirmed)');
  for (const k of Object.keys(f.facts ?? {})) if (!(k in TOPICS)) out.push(`${k}: not a packet topic`);
  for (const k of Object.keys(TOPICS)) {
    const x = f.facts?.[k];
    const kinds = ['value', 'silent', 'unconfirmed'].filter((t) => x?.[t]);
    if (kinds.length !== 1) out.push(`${k}: needs exactly one of value, silent or unconfirmed`);
    else if (x.value && !(isUrl(x.url) && x.says)) out.push(`${k}: a confirmed fact needs its source link and the page's own words`);
    else if (x.silent && !isUrl(x.silent)) out.push(`${k}: silent needs the link of the page that was read`);
    else if (x.look && !isUrl(x.look)) out.push(`${k}: look must be a link`);
  }
  const sure = (k) => !!f.facts?.[k]?.value;
  if (f.status !== 'unknown' && STATUS.includes(f.status) && !sure('open')) out.push('status says open or closed, but the fact isn’t confirmed');
  if (f.fee !== null && !sure('fees')) out.push('fee is set, but the fact isn’t confirmed');
  if (['asks', 'text', 'help'].includes(f.aiRule) && !sure('ai')) out.push('aiRule names a policy, but the fact isn’t confirmed');
  if (f.aiRule === 'none' && !f.facts?.ai?.silent) out.push('aiRule none needs the page that was read and didn’t mention AI');
  if (Object.keys(f.limits ?? {}).length && !sure('materials')) out.push('limits are set, but the materials fact isn’t confirmed');
  for (const k of f.optional ?? []) if (!(k in (f.limits ?? {}))) out.push(`optional: ${k} isn’t in limits`);
  // The numbers `due` runs on. Each must rest on a confirmed fact.
  const t = f.timing ?? {};
  for (const k of ['days', 'nudgeDays']) if (t[k] != null && !(Number.isInteger(t[k]) && t[k] > 0)) out.push(`timing.${k} must be a whole number of days`);
  if (t.silence != null && !['pass', 'answers'].includes(t.silence)) out.push('timing.silence must be pass, answers or null');
  if ((t.days || t.nudgeDays) && !sure('reply')) out.push('timing has days, but the reply time isn’t confirmed');
  if (t.silence && !sure('silence')) out.push('timing.silence is set, but the fact isn’t confirmed');
  if ((f.why ?? []).length > 3) out.push('why: three facts at most');
  for (const [i, w] of (f.why ?? []).entries()) {
    if (!w.fact || !isUrl(w.url)) out.push(`why ${i + 1}: needs a fact and its source link`);
    // Austin writes the personal line. A fact about the agent never speaks as him or to them.
    else if (/\b(I|I'm|I’m|me|my|you|your)\b/.test(unquoted(w.fact))) out.push(`why ${i + 1}: reads like a line for the letter; give the fact only`);
  }
  return out;
}

/** Find one agent by id or by part of a name. */
export function findAgent(agents, q) {
  const s = q.trim().toLowerCase();
  const exact = agents.filter((a) => a.id === s || a.name.toLowerCase() === s);
  const hits = exact.length ? exact : agents.filter((a) => a.name.toLowerCase().includes(s));
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `“${q}” fits ${hits.map((a) => `${a.name} (${a.id})`).join(', ')}. Say which.` : `No agent called “${q}”.`);
}

/** CSV to objects keyed by the header, with quoted fields. */
export function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) { if (c !== '"') cell += c; else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0]);
  return (body ?? []).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** A query still in play. Anything not clearly over counts as in play, so a typo can't hide one. */
const OVER = ['pass', 'closed', 'withdrawn'];
export const active = (row) => !OVER.includes(row.status.toLowerCase());

/* ── materials ─────────────────────────────────────────── */

/** Double-spaced manuscript pages run about 250 words, a single-spaced page about 500. Estimates, and labelled so. */
const PER_PAGE = { pages: 250, synopsis: 500, letter: 500, bio: 500 };

/** Words a reader would count: Markdown marks and lone dashes don't. */
export function countWords(text) {
  return text.replace(/<!--[\s\S]*?-->/g, ' ').replace(/^\s*(#+|>|[-*+])\s/gm, ' ').replace(/[—–]/g, ' ')
    .split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
export const countChapters = (text) => (text.match(/^#{1,3}\s+\S/gm) ?? []).length;

/** The newest version of each kind: letter-v2.md beats letter-v1.md, and v10 beats v9. */
export function newest(names) {
  const out = {};
  for (const n of names) {
    const m = /^([a-z]+)-v(\d+)\.(md|txt)$/.exec(n);
    if (m && +m[2] > (out[m[1]]?.version ?? 0)) out[m[1]] = { file: n, version: +m[2] };
  }
  return out;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Does one file fit what the agent asks? `limit` is true (wanted, no number given) or {words} / {pages} / {chapters}. */
export function fit(kind, limit, file) {
  if (!file) return { state: 'missing', note: 'no file yet' };
  const words = countWords(file.text);
  const have = `${file.file}: ${plural(words, 'word')}`;
  if (limit === true) return { state: 'ready', note: `${have}. No limit is stated` };
  const per = PER_PAGE[kind] ?? 500;
  if (kind === 'pages') {
    if (limit.chapters) {
      const n = countChapters(file.text);
      return n < limit.chapters ? { state: 'short', note: `${have}, ${plural(n, 'chapter heading')}; they ask for ${limit.chapters}` } : { state: 'ready', note: `${have}, ${plural(n, 'chapter')}. Send the first ${limit.chapters}` };
    }
    const want = limit.words ?? limit.pages * per;
    const asked = limit.words ? plural(limit.words, 'word') : `${plural(limit.pages, 'page')} (about ${want} words double-spaced)`;
    if (words < want * 0.9) return { state: 'short', note: `${have}; they ask for ${asked}` };
    if (words > want) return { state: 'ready', note: `${have}. Send only the first ${asked}` };
    return { state: 'ready', note: `${have}, which fits ${asked}` };
  }
  const max = limit.words ?? limit.pages * per;
  const asked = limit.words ? plural(limit.words, 'word') : `${plural(limit.pages, 'page')} (about ${max} words single-spaced)`;
  return words > max ? { state: 'too long', note: `${have}, ${words - max} over the limit of ${asked}` } : { state: 'ready', note: `${have}, within ${asked}` };
}

/* ── AI use ────────────────────────────────────────────── */

/** Which answers in ai-use.md each kind of policy turns on. */
const TURNS_ON = { text: ['text'], help: ['text', 'idea', 'help'] };

/** Rows of ai-use.md: `| id | text, idea, help or tool | question | yes/no | detail |`. */
export function parseAiUse(md) {
  return [...md.matchAll(/^\|\s*([a-z-]+)\s*\|\s*(text|idea|help|tool)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|\s*$/gm)]
    .map(([, id, group, question, answer]) => ({ id, group, question: question.trim(), answer: /^(yes|no)$/i.test(answer.trim()) ? answer.trim().toLowerCase() : null }));
}

/** ok · judge (Austin decides) · ask (a form question to answer) · out (the policy rules him out) · unanswered · unknown. */
export function aiVerdict(rule, use) {
  if (rule === 'none') return { state: 'ok', note: 'No AI rule on the pages read. A form may still ask.' };
  if (rule === 'unknown') return { state: 'unknown', note: 'AI policy not confirmed. Find it before sending.' };
  const blank = use.filter((u) => u.answer === null);
  if (rule === 'asks') return { state: blank.length || !use.length ? 'unanswered' : 'ask', note: `The form asks about AI use. Answer it from ai-use.md${blank.length || !use.length ? ', which isn’t filled in yet' : ''}.` };
  const rows = use.filter((u) => TURNS_ON[rule].includes(u.group));
  const yes = rows.filter((u) => u.answer === 'yes');
  if (yes.length) return { state: 'out', note: `Their AI policy rules this out: ai-use.md says yes to “${yes.map((u) => u.question).join('”, “')}”. Skip this agent.` };
  // A ban on AI "creating" the work may or may not reach borrowed ideas. That's his call, on their exact words.
  if (rule === 'text' && use.some((u) => u.group === 'idea' && u.answer !== 'no')) return { state: 'judge', note: 'Their policy bars AI-written work. ai-use.md doesn’t say no to AI ideas, so read their exact words and decide.' };
  if (!rows.length || rows.some((u) => u.answer === null)) return { state: 'unanswered', note: 'They have an AI policy, and ai-use.md isn’t filled in, so whether it rules this out isn’t known.' };
  return { state: 'ok', note: 'They have an AI policy, and nothing in ai-use.md breaks it.' };
}

/* ── the checklist ─────────────────────────────────────── */

/** Reasons to stop (never send) and to wait or look again. */
export function warnings({ agent, facts, log, use, agents }) {
  const stop = [], look = [];
  if (facts.status === 'closed') stop.push('Closed to queries.');
  if (facts.status === 'unknown') look.push('Open or closed isn’t confirmed.');
  if (facts.fee === true) stop.push('A fee is charged to authors. Never query.');
  if (facts.fee === null) look.push('No page read says whether authors are charged a fee.');
  const names = new Map(agents.map((a) => [a.id, a]));
  for (const r of log) {
    if (r.agent_id === agent.id) stop.push(`Already queried on ${r.date_sent} (${r.status}).`);
    else if (active(r) && (names.get(r.agent_id)?.agency ?? r.agency) === agent.agency) stop.push(`${names.get(r.agent_id)?.name ?? r.agent_id} at the same agency has had it since ${r.date_sent} (${r.status}).`);
  }
  const ai = aiVerdict(facts.aiRule, use);
  if (ai.state === 'out') stop.push(ai.note);
  else if (ai.state !== 'ok') look.push(ai.note);
  return { stop, look };
}

const link = (url) => `[${new URL(url).hostname.replace(/^www\./, '')}](${url})`;
function line(label, x) {
  if (x.value) return `- [ ] **${label}:** ${x.value} “${x.says.replace(/^[“"]|[”"]$/g, '')}” ${link(x.url)}`;
  if (x.silent) return `- [ ] **${label}:** not stated on ${link(x.silent)}`;
  return `- [ ] **${label}:** NOT CONFIRMED. ${x.unconfirmed}${x.look ? ` Look here: ${link(x.look)}` : ''}`;
}

/** The packet as Markdown. `files` is {kind: {file, text}}, the newest of each. */
export function packet({ agent, facts, log, use, agents, files }) {
  const w = warnings({ agent, facts, log, use, agents });
  const wanted = Object.entries({ letter: true, ...facts.limits });
  const out = [
    `# ${agent.name}, ${agent.agency}`, '',
    `Rechecked ${facts.date} · ${agent.batch ? `batch ${agent.batch}` : 'no batch'} · fit ${agent.tier}`, '',
    '## Warnings', '',
    ...w.stop.map((s) => `- **STOP:** ${s}`), ...w.look.map((s) => `- **Check:** ${s}`), ...(w.stop.length + w.look.length ? [] : ['None.']), '',
    '## Requirements', '', 'Tick each one after opening its link and seeing it for yourself.', '',
    ...Object.entries(TOPICS).map(([k, label]) => line(label, facts.facts[k])), '',
    '## Why this agent', '', 'Facts only. The line in the letter is yours to write.', '',
    ...((facts.why ?? []).length ? facts.why.map((x) => `- [ ] ${x.fact} ${link(x.url)}`) : ['Nothing sourced turned up.']), '',
    '## Materials', '',
  ];
  if (!facts.facts.materials.value) out.push('What they want isn’t confirmed, so only the letter is checked.', '');
  for (const [kind, limit] of wanted) {
    const r = fit(kind, limit, files[kind]);
    out.push(`- **${kind}**${facts.optional?.includes(kind) ? ' (optional)' : ''}: ${r.state}. ${r.note}.`);
  }
  return out.join('\n') + '\n';
}
