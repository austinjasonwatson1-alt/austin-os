/** The query log (querying/log.csv), what's due, and the next batch. Pure functions only; the command is queries.mjs. */
import { active, fit, parseCsv, warnings } from './packet.mjs';

export const COLUMNS = ['date_sent', 'agent_id', 'agency', 'batch', 'letter_version', 'pages_version', 'method', 'reply_by', 'status', 'date_replied', 'note'];
/** sent, then a request (partial, full), an offer, or an end. `closed` means closed by silence. */
export const STATUSES = ['sent', 'partial', 'full', 'offer', 'pass', 'closed', 'withdrawn'];
export const BATCH_SIZE = 8;
/** A packet older than this is rechecked before sending. */
export const FRESH_DAYS = 7;

/* ── dates: YYYY-MM-DD strings, counted in whole days ──── */
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && addDays(s, 0) === s;
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return Number.isNaN(+t) ? '' : t.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/* ── reading and writing the file ──────────────────────── */

/** Rows, or an error naming every line that can't be trusted (a spreadsheet may have rewritten the dates). */
export function readLog(text, agents) {
  if (!text.trim()) return [];
  const head = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(',').map((h) => h.trim());
  if (head.join() !== COLUMNS.join()) throw new Error(`log.csv has different columns from the ones expected (${COLUMNS.join(',')}).`);
  const ids = new Set(agents.map((a) => a.id));
  const rows = parseCsv(text).map((r) => ({ ...r, status: r.status.toLowerCase() }));
  const bad = rows.flatMap((r, i) => [
    !isDate(r.date_sent) && `date_sent “${r.date_sent}”`,
    r.reply_by && !isDate(r.reply_by) && `reply_by “${r.reply_by}”`,
    r.date_replied && !isDate(r.date_replied) && `date_replied “${r.date_replied}”`,
    !STATUSES.includes(r.status) && `status “${r.status}”`,
    !ids.has(r.agent_id) && `agent_id “${r.agent_id}”`,
  ].filter(Boolean).map((x) => `line ${i + 2}: ${x}`));
  if (bad.length) throw new Error(`log.csv has entries that don’t read right, so nothing was changed:\n- ${bad.join('\n- ')}`);
  return rows;
}

const cell = (v) => { const s = String(v ?? '').replace(/\s*\r?\n\s*/g, ' '); return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const writeLog = (rows) => [COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(','))].join('\n') + '\n';

/* ── history: dated tags in the note, so a later pass never hides an earlier request ── */
const tag = (date, what) => `[${date} ${what}]`;
export const history = (row) => [...row.note.matchAll(TAG)].map(([, date, what]) => ({ date, what }));
const addNote = (row, ...bits) => [row.note, ...bits].filter(Boolean).join(' ');

/* ── what the agent said about waiting ─────────────────── */

/** {days, silence: 'pass'|'answers'|null, nudgeDays} from the live recheck, or failing that the desk. */
export function timing(agent) {
  if (agent.recheck) return { days: null, silence: null, nudgeDays: null, ...agent.recheck.timing };
  const nudge = agent.respKind === 'nudge';
  return { days: agent.respDays ?? null, silence: agent.respKind === 'pass' ? 'pass' : null, nudgeDays: nudge ? agent.respDays ?? null : null };
}

export const batchOf = (a) => (a.plan ? a.plan.batch : a.batch ?? null);

/* ── sent, reply, fix ──────────────────────────────────── */

const latest = (rows, id) => rows.findLast((r) => r.agent_id === id);

/** A new row for a query Austin has sent. Returns the rows and anything he should know; what he did is always recorded. */
export function sent(rows, agent, agents, o, today) {
  const date = o.date ?? today;
  if (!isDate(date) || date > today) throw new Error(`The date sent must be a real date, today or earlier (got “${date}”).`);
  if (!o.letter) throw new Error('Which letter version went out? (for example v1)');
  if (!o.method) throw new Error('How was it sent? (for example email or QueryManager)');
  const before = latest(rows, agent.id);
  if (before && active(before)) throw new Error(`${agent.name} already has a query in play, sent ${before.date_sent}.`);
  const t = timing(agent);
  const know = [];
  if (before) know.push(`${agent.name} was queried before, on ${before.date_sent} (${before.status}).`);
  for (const r of rows) {
    const other = agents.find((a) => a.id === r.agent_id);
    if (active(r) && r.agent_id !== agent.id && other?.agency === agent.agency) know.push(`${other.name} at the same agency still has it, since ${r.date_sent}.`);
  }
  const age = agent.recheck ? daysBetween(agent.recheck.date, date) : -1;
  if (age < 0 || age > FRESH_DAYS) know.push('It went out without a recheck in the seven days before.');
  if (!t.days) know.push('No reply time is on record, so no reply-by date is set.');
  const row = {
    date_sent: date, agent_id: agent.id, agency: agent.agency, batch: batchOf(agent) ?? '', letter_version: o.letter, pages_version: o.pages ?? '',
    method: o.method, reply_by: t.days ? addDays(date, t.days) : '', status: 'sent', date_replied: '', note: o.note ?? '',
  };
  return { rows: [...rows, row], row, know };
}

/** What came back. `what` is a status, or `nudge` for a follow-up Austin sent. */
export function reply(rows, agent, what, o, today) {
  const row = latest(rows, agent.id);
  const date = o.date ?? today;
  if (!row) throw new Error(`${agent.name} has no query in the log. Record it as sent first.`);
  if (what !== 'nudge' && (what === 'sent' || !STATUSES.includes(what))) throw new Error(`“${what}” isn’t a reply. Use ${STATUSES.slice(1).join(', ')} or nudge.`);
  if (!isDate(date) || date > today || date < row.date_sent) throw new Error(`The date must be between ${row.date_sent}, when it was sent, and today (got “${date}”).`);
  // A late reply after silence is real. After a pass it's more likely the wrong agent.
  if (!active(row) && row.status !== 'closed') throw new Error(`${agent.name} is already recorded as ${row.status}. If that was wrong, fix it first.`);
  if (what === 'nudge' && row.status !== 'sent') throw new Error(`${agent.name} isn’t waiting on a query, so there’s nothing to nudge.`);
  const note = addNote(row, tag(date, what), o.note);
  // Closing by silence isn't a reply.
  const next = what === 'nudge' ? { ...row, note } : { ...row, status: what, date_replied: what === 'closed' ? row.date_replied : date, note };
  const know = [];
  if (row.status === 'closed') know.push('It had been closed by silence, so this reopens it.');
  if (what === 'offer') know.push('Get professional advice before agreeing to anything.', ...inPlay(rows, agent.id));
  return { rows: rows.map((r) => (r === row ? next : r)), row: next, know };
}
const inPlay = (rows, but) => { const l = rows.filter((r) => active(r) && r.agent_id !== but); return l.length ? [`Still in play elsewhere: ${l.map((r) => `${r.agent_id} (${r.status})`).join(', ')}.`] : []; };

const TAG = /\[(\d{4}-\d{2}-\d{2}) ([a-z]+)\]/g;
const tidy = (s) => s.replace(/ {2,}/g, ' ').trim();

/** The note and reply date after a correction. The tags are what the results are counted from, so a wrong one goes. */
function retag(row, changes, today) {
  let note = row.note;
  // New words replace the old words, never the tags.
  if ('note' in changes) note = tidy([...(note.match(TAG) ?? []), changes.note].join(' '));
  if (!changes.status && !changes.date_replied) return { note };
  const steps = () => [...note.matchAll(TAG)].filter((m) => m[2] !== 'nudge');
  const swap = (m, to) => { note = tidy(note.slice(0, m.index) + to + note.slice(m.index + m[0].length)); };
  const last = steps().at(-1);
  if (changes.status === 'sent') while (steps().length) swap(steps().at(-1), '');
  else {
    const what = changes.status ?? row.status;
    const date = changes.date_replied || last?.[1] || today;
    if (what === 'sent') throw new Error('No reply is recorded, so there’s no reply date to correct.');
    if (last && steps().at(-2)?.[2] === what && !changes.date_replied) swap(last, '');
    else if (last) swap(last, tag(date, what));
    else note = tidy(`${note} ${tag(date, what)}`);
  }
  return { note, date_replied: steps().findLast((m) => m[2] !== 'closed')?.[1] ?? '' };
}

/** Correct a mistake in an agent's newest row. A new send date moves the reply-by date with it, and a new status fixes its tag. */
export function fix(rows, agent, changes, today) {
  const row = latest(rows, agent.id);
  if (!row) throw new Error(`${agent.name} has no query in the log.`);
  for (const k of Object.keys(changes)) if (!COLUMNS.includes(k) || ['agent_id', 'agency'].includes(k)) throw new Error(`“${k}” can’t be corrected here.`);
  const next = { ...row, ...changes, ...retag(row, changes, today) };
  if (changes.date_sent && !changes.reply_by) next.reply_by = row.reply_by && isDate(changes.date_sent) ? addDays(changes.date_sent, daysBetween(row.date_sent, row.reply_by)) : '';
  if (next.date_sent > today || next.date_replied > today || (next.date_replied && next.date_replied < next.date_sent)) throw new Error('Those dates don’t work: a reply can’t come before the query, and nothing can be in the future.');
  const out = rows.map((r) => (r === row ? next : r));
  readLog(writeLog(out), [agent, ...rows.map((r) => ({ id: r.agent_id }))]);
  return { rows: out, row: next, know: [] };
}

/* ── due ───────────────────────────────────────────────── */

/**
 * Only what needs doing today: nudges the agent's own words allow, and queries now closed by silence.
 * `quiet` is the rest that is past its reply-by date: no rule was found, so nothing is due, but it won't close itself.
 */
export function due(rows, agents, today) {
  const nudge = [], close = [], quiet = [];
  for (const r of rows.filter((x) => x.status === 'sent')) {
    const agent = agents.find((a) => a.id === r.agent_id);
    const t = timing(agent);
    const from = t.nudgeDays ? addDays(r.date_sent, t.nudgeDays) : null;
    const item = { agent, row: r, since: r.reply_by };
    if (t.silence === 'pass' && r.reply_by && today > r.reply_by) close.push(item);
    else if (from && today >= from && !history(r).some((h) => h.what === 'nudge')) nudge.push({ ...item, since: from });
    else if (r.reply_by && today > r.reply_by) quiet.push(item);
  }
  return { nudge, close, quiet };
}

/* ── the next batch ────────────────────────────────────── */

/** Where one unsent agent stands: stop · recheck · todo · ready, with reasons. */
export function readiness(agent, { agents, log, use, files, today }) {
  const f = agent.recheck;
  // A colleague in play stops it whether or not it's been rechecked.
  const w = warnings({ agent, facts: f ?? { status: 'unknown', fee: null, aiRule: 'unknown' }, log, use, agents });
  if (w.stop.length) return { state: 'stop', notes: w.stop };
  if (!f) return { state: 'recheck', notes: [`Not rechecked since the desk, ${agent.checked}.`] };
  const age = daysBetween(f.date, today);
  if (age > FRESH_DAYS) return { state: 'recheck', notes: [`Last rechecked ${age} days ago, on ${f.date}.`] };
  const notes = [];
  if (f.status !== 'open') notes.push('Open or closed isn’t confirmed.');
  if (!f.facts.materials.value) notes.push('What to send isn’t confirmed.');
  if (!f.facts.send.value) notes.push('How to send isn’t confirmed.');
  notes.push(...w.look.filter((s) => /AI/.test(s) && !/^The form asks about AI use\. Answer it from ai-use\.md\.$/.test(s)));
  const not = {};
  for (const [kind, limit] of Object.entries({ letter: true, ...f.limits })) {
    const { state } = fit(kind, limit, files[kind]);
    if (state !== 'ready' && !(state === 'missing' && f.optional?.includes(kind))) (not[state] ??= []).push(kind);
  }
  for (const [state, kinds] of Object.entries(not)) notes.push(`${state[0].toUpperCase()}${state.slice(1)}: ${kinds.join(', ')}.`);
  return notes.length ? { state: 'todo', notes } : { state: 'ready', notes: [] };
}

/** Not known to be unavailable. The desk's word is only a guide; everyone is rechecked before sending. */
function mayBeOpen(a, today) {
  if (a.recheck) return a.recheck.status !== 'closed';
  if (a.avail === 'reopens') return !!a.reopen && a.reopen <= today;
  return ['open', 'likely', 'check'].includes(a.avail);
}

/**
 * The next batch: its unsent agents and where each stands, who is still being waited for, and who could fill the gaps.
 * A gap is filled from the earliest later batch, by the same fit letter if possible, never from an agency already in it or in play.
 */
export function nextBatch(ctx) {
  const { agents, log, today } = ctx;
  const logged = new Set(log.map((r) => r.agent_id));
  const unsent = agents.filter((a) => !logged.has(a.id));
  const numbers = unsent.map(batchOf).filter(Boolean);
  if (!numbers.length) return null;
  const n = Math.min(...numbers);
  const members = unsent.filter((a) => batchOf(a) === n).map((agent) => ({ agent, ...readiness(agent, ctx) }));
  const gone = log.filter((r) => String(r.batch) === String(n)).length;
  const waiting = log.filter((r) => r.status === 'sent' && r.batch !== '' && +r.batch < n);

  const keep = members.filter((m) => m.state !== 'stop');
  const taken = new Set([...keep.map((m) => m.agent.agency), ...log.filter(active).map((r) => agents.find((a) => a.id === r.agent_id)?.agency ?? r.agency)]);
  // The slots to fill, by fit letter: first those of the agents just stopped or set aside from this batch, then any.
  const lost = [...members.filter((m) => m.state === 'stop').map((m) => m.agent), ...agents.filter((a) => a.plan?.from === n && a.plan.batch === null)].map((a) => a.tier);
  for (const a of agents) if (a.plan?.batch === n && lost.includes(a.tier)) lost.splice(lost.indexOf(a.tier), 1);
  const pool = unsent.filter((a) => batchOf(a) !== n && mayBeOpen(a, today) && readiness(a, ctx).state !== 'stop')
    .sort((a, b) => (batchOf(a) ?? Infinity) - (batchOf(b) ?? Infinity) || a.tier.localeCompare(b.tier));
  const fill = [];
  for (let need = BATCH_SIZE - gone - keep.length, i = 0; need > 0; need--, i++) {
    const free = pool.filter((a) => !taken.has(a.agency) && !fill.includes(a));
    const pick = free.find((a) => a.tier === lost[i]) ?? free[0];
    if (!pick) break;
    fill.push(pick); taken.add(pick.agency);
  }
  return { n, members, gone, waiting, fill, first: !log.length };
}

/** Take agents out of the batch, or put them in. The desk's own `batch` stays; `plan` is what counts. */
export function replan(agents, ids, batch, why, today) {
  return agents.map((a) => (ids.includes(a.id) ? { ...a, plan: { batch, from: batchOf(a), why, date: today } } : a));
}
