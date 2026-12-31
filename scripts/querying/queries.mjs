/**
 * npm run query -- batch                          the next batch: where each agent stands, who's still out, who could fill gaps
 * npm run query -- batch remove <id,…> --why "…"  take agents out of the batch
 * npm run query -- batch add <id,…>               put agents in it
 * npm run query -- sent <agent> --method email [--letter v1] [--pages v1|none] [--date YYYY-MM-DD] [--note "…"]
 * npm run query -- reply <agent> partial|full|offer|pass|closed|withdrawn|nudge [--date …] [--note "…"]
 * npm run query -- fix <agent> column=value …     correct the newest entry
 * npm run query -- due                            what needs doing today
 * npm run query -- review                         the results so far, counted
 */
import { parseArgs } from 'node:util';
import { localToday, open, saveBook, saveLog, stop } from './files.mjs';
import { due, fix, nextBatch, replan, reply, sent } from './log.mjs';
import { findAgent } from './packet.mjs';
import { review, reviewText } from './review.mjs';

const today = localToday();
const { values: o, positionals: [cmd, ...rest] } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(['date', 'letter', 'pages', 'method', 'note', 'why'].map((k) => [k, { type: 'string' }])),
});
const show = (r) => Object.entries(r).filter(([, v]) => v !== '').map(([k, v]) => `  ${k}: ${v}`).join('\n');
const list = (items, f) => items.map((x) => `- ${f(x)}`).join('\n');

function record(ctx, res) {
  saveLog(res.rows);
  console.log(`Logged:\n${show(res.row)}`);
  for (const k of res.know) console.log(`Note: ${k}`);
}

function batch(ctx) {
  const [act, ids] = rest;
  if (act) {
    const b = nextBatch({ ...ctx, today });
    if (!['add', 'remove'].includes(act) || !ids) stop('Use: batch, batch add <ids>, or batch remove <ids> --why "…".');
    if (act === 'remove' && !o.why) stop('Say why, with --why "…".');
    if (!b) stop('Every agent in a batch has been queried.');
    const agents = ids.split(',').map((q) => findAgent(ctx.agents, q));
    for (const a of agents) if (ctx.log.some((r) => r.agent_id === a.id)) stop(`${a.name} has already been queried, so the batch can’t change.`);
    if (act === 'add') {
      const inIt = b.members.filter((m) => m.state !== 'stop').map((m) => m.agent);
      for (const a of agents) {
        const mate = [...inIt, ...agents].find((x) => x.id !== a.id && x.agency === a.agency);
        if (mate) stop(`${a.name} and ${mate.name} are both at ${a.agency}: one at a time.`);
      }
    }
    ctx.book.agents = replan(ctx.agents, agents.map((a) => a.id), act === 'add' ? b.n : null, o.why ?? 'fills a gap', today);
    saveBook(ctx.book);
    ctx.agents = ctx.book.agents;
    console.log(`${act === 'add' ? 'Added to' : 'Taken out of'} batch ${b.n}: ${agents.map((a) => a.name).join(', ')}.\n`);
  }
  const b = nextBatch({ ...ctx, today });
  if (!b) return console.log('Every agent in a batch has been queried.');
  console.log(`Batch ${b.n}${b.gone ? ` (${b.gone} already sent)` : ''}`);
  if (b.waiting.length) {
    console.log(`\nHOLD: ${b.waiting.length} earlier ${b.waiting.length === 1 ? 'query is' : 'queries are'} still waiting for a reply. Agents usually consider a book once, so what they say protects this batch.`);
    console.log(list(b.waiting, (r) => `${r.agent_id}, sent ${r.date_sent}${r.reply_by ? `, reply by ${r.reply_by}` : ', no reply time stated'}`));
  }
  for (const [state, title] of [['ready', 'Ready to send'], ['todo', 'Not ready yet'], ['recheck', 'Needs a live recheck'], ['stop', 'STOP: take out of the batch']]) {
    const m = b.members.filter((x) => x.state === state);
    if (m.length) console.log(`\n${title}\n${list(m, (x) => `${x.agent.name} (${x.agent.id}), ${x.agent.agency}, fit ${x.agent.tier}${x.notes.length ? `: ${x.notes.join(' ')}` : ''}`)}`);
  }
  if (b.fill.length) console.log(`\nCould fill the gaps (recheck each first)\n${list(b.fill, (a) => `${a.name} (${a.id}), ${a.agency}, fit ${a.tier}, ${(a.plan ? a.plan.batch : a.batch) ? `from batch ${a.plan ? a.plan.batch : a.batch}` : 'in no batch'}`)}`);
  const shut = ctx.agents.filter((a) => a.recheck?.status === 'closed');
  if (shut.length) console.log(`\nClosed when last checked\n${list(shut, (a) => `${a.name} (${a.id}), ${a.recheck.date}: ${a.recheck.facts.open.value}`)}`);
  if (b.first) console.log('\nBefore the first real send, Austin confirms: third draft finished, with beta feedback considered · letter read by at least one human who hasn’t read the book · every packet in this batch rechecked within seven days · ai-use.md filled in.');
}

function dueToday(ctx) {
  const d = due(ctx.log, ctx.agents, today);
  if (d.close.length) console.log(`Closed by silence\n${list(d.close, (x) => `${x.agent.name} (${x.agent.id}): no reply by ${x.since}, and their rule is that means no.`)}`);
  if (d.nudge.length) console.log(`Nudge allowed\n${list(d.nudge, (x) => `${x.agent.name} (${x.agent.id}): sent ${x.row.date_sent}, nudge allowed since ${x.since}.`)}`);
  if (!d.close.length && !d.nudge.length) console.log('Nothing needs doing today.');
  if (d.quiet.length) console.log(`(Past their reply time with no rule found, so nothing is due: ${d.quiet.map((x) => x.agent.id).join(', ')}.)`);
}

try {
  const ctx = open();
  if (cmd === 'batch') batch(ctx);
  else if (cmd === 'due') dueToday(ctx);
  else if (cmd === 'review') console.log(reviewText(review(ctx.log, ctx.agents, today)));
  else if (['sent', 'reply', 'fix'].includes(cmd) && rest[0]) {
    const agent = findAgent(ctx.agents, rest[0]);
    if (cmd === 'sent') {
      const v = (k) => (ctx.files[k] ? `v${ctx.files[k].version}` : undefined);
      // Whether pages went along is a result Phase 4 compares, so it's never guessed.
      if (!o.pages) stop('Did sample pages go with it? Give --pages v1 (the version), or --pages none.');
      record(ctx, sent(ctx.log, agent, ctx.agents, { ...o, letter: o.letter ?? v('letter'), pages: o.pages === 'none' ? '' : o.pages }, today));
    } else if (cmd === 'reply') record(ctx, reply(ctx.log, agent, (rest[1] ?? '').toLowerCase(), o, today));
    else record(ctx, fix(ctx.log, agent, Object.fromEntries(rest.slice(1).map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)])), today));
  } else stop('Use: batch, sent, reply, fix, due or review.');
} catch (e) { stop(e.message); }
