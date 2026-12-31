/** What the query log says so far: the counting for /query-review. Pure functions only. */
import { due, history } from './log.mjs';

/** Below this many resolved queries, a group is too small to conclude much from. */
export const ENOUGH = 20;
/** Under one request in ten counts as "few". A judgment call, not a law of publishing. */
export const FEW = 0.1;

const REQUESTS = ['partial', 'full', 'offer'];

/**
 * One query: did they ask for anything, for the full, did they offer, and where does it stand?
 * A request counts even if they passed later. Still waiting is `pending`, never a rejection.
 * One Austin withdrew before any answer is neither.
 */
export function outcome(row) {
  const steps = new Set([row.status, ...history(row).map((h) => h.what)]);
  const requested = REQUESTS.some((s) => steps.has(s));
  const over = ['pass', 'closed'].includes(row.status);
  const full = steps.has('full');
  return {
    state: requested || over ? 'resolved' : row.status === 'withdrawn' ? 'withdrawn' : 'pending',
    requested, full, offer: steps.has('offer'),
    // A full that has had its answer. One still being read says nothing yet.
    fullDecided: full && (over || steps.has('offer')), fullOut: full && row.status === 'full',
    silent: !requested && row.status === 'closed',
  };
}

export function tally(rows) {
  const all = rows.map(outcome);
  const n = (f) => all.filter(f).length;
  const resolved = n((o) => o.state === 'resolved');
  const requests = n((o) => o.requested);
  return {
    sent: rows.length, resolved, pending: n((o) => o.state === 'pending'), withdrawn: n((o) => o.state === 'withdrawn'),
    requests, rate: resolved ? requests / resolved : null,
    passes: n((o) => !o.requested && o.state === 'resolved' && !o.silent), silent: n((o) => o.silent),
    fulls: n((o) => o.full), fullsDecided: n((o) => o.fullDecided), fullsOut: n((o) => o.fullOut), offers: n((o) => o.offer),
  };
}

/** [{name, …tally}], in name order. */
function groups(rows, name) {
  const by = new Map();
  for (const r of rows) by.set(name(r), [...(by.get(name(r)) ?? []), r]);
  return [...by].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).map(([k, v]) => ({ name: k, ...tally(v) }));
}

export const PAGES = 'With sample pages';
export const LETTER = 'No sample pages';

export function review(rows, agents, today) {
  const total = tally(rows);
  const pages = groups(rows, (r) => (r.pages_version.trim() ? PAGES : LETTER));
  return {
    total, pages,
    letters: groups(rows, (r) => `Letter ${r.letter_version.trim().toLowerCase()}`),
    fit: groups(rows, (r) => `Fit ${agents.find((a) => a.id === r.agent_id)?.tier ?? 'unknown'}`),
    // Silence that already means no, but isn't logged: the rate reads too high until it is.
    unlogged: due(rows, agents, today).close.length,
    reading: reading(total, pages),
  };
}

/** What the numbers can and can't say. Nothing is read into fewer than ENOUGH resolved queries. */
export function reading(total, pages) {
  if (total.resolved < ENOUGH) return [`${total.resolved} resolved. Under ${ENOUGH}, the numbers are too small to conclude much.`];
  const out = [];
  for (const g of pages) {
    const it = g.name === PAGES ? 'Queries with pages' : 'Letter-only queries';
    if (g.resolved < ENOUGH) out.push(`${it}: ${g.resolved} resolved, too few to read on their own.`);
    else if (g.rate >= FEW) out.push(`${it}: requests aren’t few (${share(g)}), so nothing here points at a problem.`);
    else if (g.name === PAGES) out.push(`${it}: few requests (${share(g)}). It could be the letter and premise, or the pages. These numbers can’t say which.`);
    else out.push(`${it}: few requests (${share(g)}). Look at the letter or the premise first.`);
  }
  if (total.fulls && !total.offers) {
    out.push(total.fullsDecided
      ? `Fulls: ${total.fullsDecided} answered, no offers. Look at the manuscript.${total.fullsOut ? ` ${total.fullsOut} still being read.` : ''}`
      : `Fulls: ${total.fulls} requested, none answered yet, so they say nothing so far.`);
  }
  return out;
}

const share = (t) => (t.resolved ? `${t.requests} of ${t.resolved}, ${Math.round(t.rate * 100)}%` : 'none resolved');

export function reviewText(r) {
  const t = r.total;
  if (!t.sent) return 'Nothing has been sent yet, so there’s nothing to review.';
  const line = (g) => `- ${g.name}: ${share(g)}${g.resolved && g.resolved < ENOUGH ? ' (small)' : ''}. ${g.pending} pending.`;
  return [
    `Sent ${t.sent}: ${t.resolved} resolved, ${t.pending} pending${t.withdrawn ? `, ${t.withdrawn} withdrawn before an answer` : ''}`,
    `Request rate: ${share(t)} (resolved queries only)`,
    `Of the resolved: ${t.requests} asked for pages or the book, ${t.passes} passed, ${t.silent} closed by silence`,
    `Fulls: ${t.fulls} requested, ${t.fullsOut} being read. Offers: ${t.offers}`,
    ...(r.unlogged ? [`\nLOG FIRST: ${r.unlogged} pending ${r.unlogged === 1 ? 'query is' : 'queries are'} closed by silence but not logged. The rate reads too high until ${r.unlogged === 1 ? 'it is' : 'they are'}. Run due.`] : []),
    '\nBy letter', ...r.letters.map(line), '\nBy pages', ...r.pages.map(line), '\nBy fit', ...r.fit.map(line),
    '\nWhat it says', ...r.reading.map((s) => `- ${s}`),
  ].join('\n');
}
