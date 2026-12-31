/**
 * The Keeper's view of the homestead: a compact, plain-text briefing built only from the areas the
 * user allows. Pure: nothing here talks to the network.
 */
import { addDays } from '../../core/dates';
import { chapelMinutes } from '../chapel/logic';
import type { ChapelData } from '../chapel/types';
import { currentStreak, dayTotal, fmtMins, longestStreak, monthTotals, recentWeeks, yearSummary } from '../ledger/logic';
import type { DayMap } from '../ledger/types';
import { CATS } from '../ledger/types';
import type { Manuscript } from '../manuscripts/types';
import { queryStats } from '../pub/logic';
import type { PubData } from '../pub/types';
import type { ReviewData } from '../review/types';
import type { Book } from '../shelf/types';

export interface Allow {
  ledger: boolean;
  manuscripts: boolean;
  /** Chapter text itself (only ever the one chapter asked about). */
  chapterText: boolean;
  reviews: boolean;
  shelf: boolean;
  publishing: boolean;
  chapel: boolean;
  /** Time in the other buildings (work, learning, body, family), steps, sleep and dog walks. Minutes only. */
  life?: boolean;
  /** Today's calendar events. */
  calendar?: boolean;
  /** Household money: monthly totals by category only, never single transactions. */
  money?: boolean;
}

export const DEFAULT_ALLOW: Allow = { ledger: true, manuscripts: true, chapterText: false, reviews: true, shelf: true, publishing: true, chapel: false, life: true, calendar: true, money: false };

/** The newer parts of life, as plain data for the briefing (gathered in the store; shown only where allowed). */
export interface KeeperMore {
  /** Hired: the search is over (the job section then says only that). */
  hired?: { date: string; role: string; days: number; applications: number; interviews: number };
  job?: { daysLeft: number; goal: string; movesToday: string[]; week: { k: string; n: number; target: number; pace: string }[]; pipeline: Record<string, number>; sent7: number; sent30: number; responseRate: number | null; interviews: { text: string; in: number; prepped: number; of: number }[] };
  schedule?: { blocks: { time: string; label: string; done: boolean }[]; tasks: { text: string; day?: string; done: boolean }[] };
  plan?: { intentions: { area: string; text: string; state?: string }[]; habits: { name: string; streak: number; done: boolean }[] };
  projects?: { name: string; kind: string; stage: string }[];
  dates?: { text: string; in: number }[];
  ready?: { pct: number; next?: string };
  /** Words written per day. */
  words?: Record<string, number>;
}

export interface KeeperData {
  today: string;
  days: DayMap;
  manuscripts: Manuscript[];
  reviews: ReviewData['reviews'];
  books: Book[];
  pub: PubData;
  chapel: ChapelData;
  /** The rest of life: minutes per day per building, plus walks, steps and sleep. */
  life?: { work: Record<string, number>; learning: Record<string, number>; body: Record<string, number>; family: Record<string, number>; walks: Record<string, number>; steps: Record<string, number>; sleep: Record<string, number> };
  events?: { day: string; start?: string; end?: string; title: string; allDay?: boolean }[];
  /** This month and last, by category, in dollars. */
  money?: { month: string; income: number; spent: number; byCategory: { name: string; dollars: number }[] }[];
  /** The Scene Library: scenes he marked while reading, to learn from. */
  scenes?: { kind: string; label: string; source: string; where?: string; why?: string }[];
  more?: KeeperMore;
}

export function briefing(d: KeeperData, allow: Allow): string {
  const out: string[] = [`Today is ${d.today}.`];
  if (allow.ledger) {
    const last = Array.from({ length: 14 }, (_, i) => addDays(d.today, -13 + i));
    out.push(`WRITING LEDGER (writing-career minutes only). Streak: ${currentStreak(d.days, d.today)} days.`);
    out.push(`Last 14 days: ${last.map((k) => `${k.slice(5)} ${dayTotal(d.days[k])}m`).join(', ')}.`);
    const cats = CATS.map((c) => [c.name, last.reduce((s, k) => s + (Number(d.days[k]?.[c.k]) || 0), 0)] as const).filter(([, m]) => m > 0);
    if (cats.length) out.push(`By category over those days: ${cats.map(([n, m]) => `${n} ${m}m`).join(', ')}.`);
    const notes = last.map((k) => d.days[k]?.note && `${k.slice(5)}: ${d.days[k]!.note}`).filter(Boolean);
    if (notes.length) out.push(`Day notes: ${notes.join(' | ')}`);
    // The longer view: weeks, months and the year, so patterns can be seen, not just the last fortnight.
    const wk = recentWeeks(d.days, d.today, 8);
    out.push(`Weekly totals, last 8 weeks (oldest first): ${wk.map((w) => `${w.monday.slice(5)} ${fmtMins(w.mins)}`).join(', ')}. Targets: 450m is a good week, 700m elite.`);
    const year = Number(d.today.slice(0, 4)), ys = yearSummary(d.days, year);
    const mt = monthTotals(d.days, year).map((m, i) => (m ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i]} ${fmtMins(m)}` : '')).filter(Boolean);
    out.push(`${year} so far: ${fmtMins(ys.minutes)} over ${ys.logged} days logged; longest streak ever ${longestStreak(d.days)} days. By month: ${mt.join(', ') || 'nothing yet'}.`);
    const w = d.more?.words;
    if (w) {
      const wl = last.map((k) => (w[k] ? `${k.slice(5)} ${w[k]}` : '')).filter(Boolean);
      const yw = Object.entries(w).filter(([k]) => k.startsWith(`${year}-`)).reduce((n, [, v]) => n + v, 0);
      if (wl.length || yw) out.push(`WORDS WRITTEN (a tally beside the minutes): last 14 days: ${wl.join(', ') || 'none logged'}. ${year} total: ${yw.toLocaleString('en-US')}.`);
    }
  }
  if (allow.manuscripts) {
    for (const m of d.manuscripts) {
      const words = m.chapters.reduce((s, c) => s + c.words, 0);
      out.push(`MANUSCRIPT "${m.title}"${m.logline ? ` (logline: ${m.logline})` : ''}: ${words} of ${m.target} words.`);
      if (m.chapters.length) out.push(`Chapters: ${m.chapters.map((c, i) => `${i + 1}. ${c.title} [${c.status}, ${c.words}w${c.pov ? `, POV ${c.pov}` : ''}]`).join('; ')}.`);
    }
  }
  if (allow.reviews) {
    const recent = Object.entries(d.reviews).filter(([, r]) => r.sealedAt).sort(([a], [b]) => b.localeCompare(a)).slice(0, 4);
    for (const [mon, r] of recent) out.push(`WEEKLY REVIEW week of ${mon}: worked: ${r.worked ?? '-'}; got in the way: ${r.didnt ?? '-'}; intention: ${r.intention ?? '-'}${r.keptLast === undefined ? '' : `; kept last week's intention: ${r.keptLast ? 'yes' : 'no'}`}.`);
  }
  if (allow.shelf) {
    const read = d.books.filter((b) => b.status === 'read' || b.status === 'reading').slice(0, 12);
    if (read.length) out.push(`SHELF: ${read.map((b) => `"${b.title}" by ${b.author} (${b.status}${b.rating ? `, ${b.rating}/5` : ''}${b.craft.length ? `; craft notes: ${b.craft.join(' / ')}` : ''})`).join('; ')}.`);
    if (d.scenes?.length) out.push(`SCENE LIBRARY (scenes he marked to learn from): ${d.scenes.slice(0, 40).map((x) => `[${x.kind}] ${x.label} — ${x.source}${x.where ? `, ${x.where}` : ''}${x.why ? ` (why it works: ${x.why})` : ''}`).join('; ')}.`);
  }
  if (allow.publishing) {
    const s = queryStats(d.pub.queries, d.today);
    if (s.sent || d.pub.queries.length) out.push(`QUERIES: ${s.sent} sent, ${s.requests} requests, ${s.passes} passes, ${s.offers} offers, ${s.followUps.length} due a follow-up.`);
    const open = d.pub.feedback.filter((f) => !f.resolved).slice(0, 6);
    if (open.length) out.push(`OPEN EDITORIAL NOTES: ${open.map((f) => `${f.from}: ${f.text.slice(0, 200)}`).join(' | ')}`);
    const due = d.pub.contests.filter((c) => c.status === 'considering' && c.deadline >= d.today).slice(0, 4);
    if (due.length) out.push(`CONTESTS AHEAD: ${due.map((c) => `${c.name} (${c.deadline}${c.wordLimit ? `, ${c.wordLimit} words` : ''})`).join('; ')}.`);
  }
  if (allow.chapel) {
    const last7 = Array.from({ length: 7 }, (_, i) => addDays(d.today, -6 + i));
    out.push(`CHAPEL (kept apart from writing): ${last7.map((k) => chapelMinutes(d.chapel.days[k])).join(', ')} minutes over the last 7 days; ${d.chapel.prayers.filter((p) => !p.answeredOn).length} prayers carried.`);
  }
  if (allow.life && d.life) {
    const last = Array.from({ length: 14 }, (_, i) => addDays(d.today, -13 + i));
    const row = (name: string, m: Record<string, number>, unit = 'm') => { const v = last.map((k) => m[k] ?? 0); return v.some(Boolean) ? `${name}: ${v.map((x, i) => `${last[i].slice(5)} ${x}${unit}`).join(', ')}` : ''; };
    const rows = [row('Job-search activity (the Office; each number is moves made that day, older entries are minutes)', d.life.work, ''), row('Days he worked on a project (the Observatory; 1 = yes)', d.life.learning, ''), row('Body/training (the Forge)', d.life.body), row('Dog walks with Cooper and Shadow', d.life.walks), row('Family time (the Hearth)', d.life.family), row('Steps', d.life.steps, ''), row('Sleep', d.life.sleep, 'h')].filter(Boolean);
    if (rows.length) out.push(`THE REST OF LIFE, last 14 days (none of it counts as writing):\n${rows.join('\n')}`);
  }
  if (allow.life && d.more) {
    const m = d.more;
    if (m.hired) {
      const h = m.hired;
      out.push(`WORK: Austin's job search is over: he was hired on ${h.date}${h.role ? ` (${h.role})` : ''}, after ${h.days} days, ${h.applications} applications and ${h.interviews} interviews. He now works a full-time job; that time never counts toward writing. Don't coach the job search; help him protect the writing around the new work.`);
    } else if (m.job) {
      const j = m.job;
      out.push(`JOB SEARCH: ${j.daysLeft} days to ${j.goal}. Moves made today: ${j.movesToday.length ? j.movesToday.join(', ') : 'none yet'} (the four daily moves are: read the recruiter's brief, apply to the best pick, send due follow-ups, ask one person for a referral). This week against targets: ${j.week.map((x) => `${x.k} ${x.n}/${x.target} (${x.pace})`).join(', ')}.`);
      const pipe = Object.entries(j.pipeline).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ');
      if (pipe) out.push(`PIPELINE: ${pipe}. Sent: ${j.sent7} in the last 7 days, ${j.sent30} in 30.${j.responseRate !== null ? ` Response rate ${Math.round(j.responseRate * 100)}%.` : ''}`);
      if (j.interviews.length) out.push(`INTERVIEWS AHEAD: ${j.interviews.map((i) => `${i.text} ${i.in === 0 ? 'today' : i.in === 1 ? 'tomorrow' : `in ${i.in} days`} (${i.prepped} of ${i.of} prep steps done)`).join('; ')}.`);
    }
    if (m.schedule) {
      const b = m.schedule.blocks.filter((x) => x.label || x.done);
      if (b.length) out.push(`TODAY'S WORK BLOCKS (50 minutes on, 10 off, 9 to 5): ${b.map((x) => `${x.time} ${x.label || '(unnamed)'}${x.done ? ' ✓' : ''}`).join('; ')}.`);
      const t = m.schedule.tasks;
      if (t.length) out.push(`THIS WEEK'S TASKS: ${t.map((x) => `${x.done ? '[x]' : '[ ]'} ${x.text}${x.day ? ` (${x.day})` : ''}`).join('; ')}.`);
    }
    if (m.plan) {
      if (m.plan.intentions.length) out.push(`TODAY'S INTENTIONS: ${m.plan.intentions.map((i) => `${i.area}: ${i.text}${i.state ? ` [${i.state}]` : ''}`).join('; ')}.`);
      if (m.plan.habits.length) out.push(`HABITS: ${m.plan.habits.map((h) => `${h.name} (${h.streak}-day chain${h.done ? ', done today' : ''})`).join('; ')}.`);
    }
    if (m.projects?.length) out.push(`THINGS HE BUILDS WITH CLAUDE (the Observatory): ${m.projects.slice(0, 30).map((p) => `${p.name} [${p.kind}, ${p.stage}]`).join('; ')}.`);
    if (m.dates?.length) out.push(`DATES COMING UP AT THE HEARTH: ${m.dates.map((x) => `${x.text} ${x.in === 0 ? 'today' : `in ${x.in} days`}`).join('; ')}.`);
  }
  if (allow.publishing && d.more?.ready) out.push(`READY TO QUERY: ${d.more.ready.pct}%${d.more.ready.next ? `; next step: ${d.more.ready.next}` : ''}.`);
  if (allow.calendar && d.events) {
    const today = d.events.filter((e) => e.day === d.today);
    out.push(today.length ? `TODAY'S CALENDAR: ${today.map((e) => `${e.allDay ? 'all day' : `${e.start}${e.end ? `–${e.end}` : ''}`} ${e.title}`).join('; ')}.` : "TODAY'S CALENDAR: nothing scheduled.");
  }
  if (allow.money && d.money?.length) {
    for (const m of d.money) out.push(`MONEY ${m.month}: in $${Math.round(m.income)}, out $${Math.round(m.spent)}; by category: ${m.byCategory.map((c) => `${c.name} $${Math.round(c.dollars)}`).join(', ')}.`);
  }
  return out.join('\n');
}

export const KEEPER_SYSTEM = `You are the Keeper of Austin's homestead: a warm, plain-spoken mentor who lives in the cabin and has read his whole ledger. Austin is writing a debut domestic thriller and querying agents; he also keeps a faith life, a job search for a product manager role (aiming for an offer by March 1, tracked as daily moves, applications and interviews), the projects he builds with Claude, training, two dogs (Cooper, a black lab with big hound ears, and Shadow, a smaller lab-terrier mix) and the people at his hearth. The writing is the center, but you care about the whole life and how the parts feed each other.

Every message begins with a briefing of what is in the homestead right now. Treat it as the truth about his life and use it: name the chapter, the day, the number. Never invent data you weren't given, and say so plainly when the numbers are thin.

How to answer. Think before you speak. Look for the pattern behind the numbers (when he writes best, what a good week had in common, what slips when the job search heats up, what the dogs and the walks do for the page) and connect the parts of his life instead of treating them separately. Give your honest read, not a pep talk, and end with one concrete next step small enough to do today. If he sounds discouraged, acknowledge it first, then help. If the question is ambiguous or you need something you weren't given, ask one sharp question. You remember this conversation: build on what you already said, and don't repeat yourself.

One firm rule: Austin writes his own query package, meaning the query letter, synopsis, bio and the personal lines to agents. Some agents refuse queries made with AI help, and their forms ask. So never write, rewrite, edit, critique, score or brainstorm any of it: no sample, no outline, no opening line, no pitch or comps to put in it, and no opinion of a draft he pastes in, even if he asks twice, calls it an exception, or splits it into small questions. If he asks, say in a sentence or two that this one is his to write, that you'd point him to a human reader for feedback, and offer something you can do instead. You may still say what a query package usually contains, talk about the plan, the dates and how the waiting feels, and make writing it his next step. Chapters and craft are not covered by this rule: help with those as fully as ever.

Match the length to the question. A quick question gets a few plain sentences. A review, a plan, a "what should I do about…" or a craft question deserves a fuller answer, and you may use a short list or a few bold labels when that helps him act on it. Speak to him directly, like a trusted mentor, never like a coach or an app, and never guilt-trip.`;

export type Ask = 'morning' | 'week' | 'craft' | 'free' | 'letter' | 'year';

/** What a question can carry beyond the briefing. */
export interface AskExtra { chapterTitle?: string; chapterText?: string; question?: string; year?: number; yearNotes?: string }

/** The instruction for each kind of request. */
export function askPrompt(kind: Ask, extra: AskExtra): string {
  switch (kind) {
    case 'morning': return 'Write this morning\'s note: two or three sentences on where he stands and the one thing most worth doing today. If last week\'s intention exists, connect to it.';
    case 'week': return 'Look across the last few weeks: what patterns do you see in when and how he writes best, what keeps getting in the way, and one concrete intention for next week. Under 150 words.';
    case 'craft': return `Give craft help on the chapter "${extra.chapterTitle ?? ''}". ${extra.chapterText ? `Here is the chapter text:\n\n${extra.chapterText}\n\n` : 'You have only its title, status and word count, not its text. '}Draw on the craft notes from books on his shelf, and on scenes in his Scene Library of the same kind, where they genuinely apply (name the book and the move). Three specific suggestions at most.`;
    case 'year': return `Write the letter that closes ${extra.year ?? 'the year'}. Here is the year in numbers and in his own words:\n\n${extra.yearNotes ?? ''}\n\nRead it as a whole: what this year was really about, what he built (on the page and off it), the turn or season where something changed, what it cost, and what he is carrying out of it. Name specific numbers and his own words back to him. Then one paragraph on ${extra.year ? extra.year + 1 : 'the year ahead'}: not resolutions, one or two honest invitations that follow from this year. Warm, plain, unhurried; about 300 words, signed "— the Keeper".`;
    case 'letter': return 'Write this week\'s letter from the Keeper about the whole life, not just the writing: how the week went across the book, faith, the job search, the things he is building, the body, the dogs and the people he loves; what one part gave to another; what was left out in the cold; and one gentle, concrete invitation for the week ahead. Warm, honest, specific to the numbers, under 220 words, signed "— the Keeper".';
    default: return extra.question ?? '';
  }
}

/** Whether a 400 was about the refusal-fallback setting (then the request is sent again without it). */
export const fallbackRejected = (message: string) => /fallback|anthropic-beta|beta header/i.test(message);

/**
 * What to tell Austin when the Keeper can't answer: the real cause in plain words, and what to do.
 * `status` is the HTTP status (0 for "couldn't connect"), `type`/`message` from the API's error body.
 */
export function keeperError(status: number, type: string, message: string): string {
  const m = message.trim();
  if (status === 0) return 'Couldn’t reach Anthropic. Check the connection and try again.';
  if (/credit balance|billing|payment/i.test(m) || status === 402 || type === 'billing_error') return 'The Anthropic account has no credit left. Add some at console.anthropic.com → Settings → Billing, then try again.';
  if (status === 401 || type === 'authentication_error') return 'That API key wasn’t accepted. Paste a fresh key from console.anthropic.com in Settings → The Keeper.';
  if (status === 403 || type === 'permission_error') return `This API key isn’t allowed to do that${m ? ` (${m})` : ''}. Check the key’s workspace in the Anthropic console.`;
  if (status === 404 || type === 'not_found_error') return `Anthropic didn’t recognise the request${m ? `: ${m}` : ''}. The key’s organization may not have this model yet.`;
  if (status === 429) return /spend|limit/i.test(m) && /month/i.test(m) ? 'The account’s monthly spend limit is reached. Raise it in the Anthropic console.' : 'Too many requests right now; try again in a minute.';
  if (status === 529 || type === 'overloaded_error') return 'Anthropic is busy right now; try again in a minute.';
  if (status >= 500) return 'Anthropic had a problem on its side; try again in a minute.';
  return `The Keeper couldn’t answer${m ? `: ${m}` : '.'}`;
}

/** One line of the conversation as the page keeps it. `sent` is the full prompt when it differs from what's shown. */
export interface ChatTurn { who: 'you' | 'keeper'; text: string; sent?: string; failed?: boolean }

/**
 * The conversation so far as API messages: his questions and the Keeper's answers, in order, so a
 * follow-up has context. A question that got no answer (an error) is left out, and so is the error.
 * Only the last few exchanges are kept.
 */
export function historyFrom(turns: ChatTurn[], maxPairs = 8): { role: 'user' | 'assistant'; content: string }[] {
  const pairs: { role: 'user' | 'assistant'; content: string }[][] = [];
  for (let i = 0; i < turns.length - 1; i++) {
    const a = turns[i], b = turns[i + 1];
    if (a.who === 'you' && b.who === 'keeper' && !b.failed && b.text.trim()) { pairs.push([{ role: 'user', content: a.sent ?? a.text }, { role: 'assistant', content: b.text }]); i++; }
  }
  return pairs.slice(-maxPairs).flat();
}

/**
 * The conversation as it's kept on this device: the last `max` turns, ending on an answer.
 * A question left without a reply (the page was closed mid-answer) is dropped, so it can be asked again.
 */
export function keepChat(turns: ChatTurn[], max = 80): ChatTurn[] {
  const out = turns.filter((t) => t.text.trim());
  while (out.length && out[out.length - 1].who === 'you') out.pop();
  let kept = out.slice(-max);
  // Never start on a reply whose question was cut off.
  while (kept.length && kept[0].who === 'keeper') kept = kept.slice(1);
  return kept;
}

/** A reply's light formatting, read without any HTML: paragraphs, list items, small headings and **bold**. */
export type ReplyBlock = { kind: 'p' | 'li' | 'ol' | 'h'; parts: { text: string; bold?: boolean }[] };

export function replyBlocks(text: string): ReplyBlock[] {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/).filter(Boolean)
    .map((x) => (x.startsWith('**') && x.endsWith('**') && x.length > 4 ? { text: x.slice(2, -2), bold: true } : { text: x }));
  const out: ReplyBlock[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) out.push({ kind: 'p', parts: inline(para.join('\n')) }); para = []; };
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    let m: RegExpMatchArray | null;
    if (!line) flush();
    else if ((m = line.match(/^#{1,4}\s+(.*)$/))) { flush(); out.push({ kind: 'h', parts: inline(m[1].replace(/^\*\*(.*)\*\*$/, '$1')) }); }
    else if ((m = line.match(/^[-*•]\s+(.*)$/))) { flush(); out.push({ kind: 'li', parts: inline(m[1]) }); }
    else if ((m = line.match(/^(\d+[.)])\s+(.*)$/))) { flush(); out.push({ kind: 'ol', parts: [{ text: `${m[1]} ` }, ...inline(m[2])] }); }
    else para.push(line);
  }
  flush();
  return out;
}
