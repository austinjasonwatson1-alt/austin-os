/** The week: free time, the 60% fit check, and the draft. Pure. The planner succeeds when it leaves things out. */
import { addDays, daysUntil, mondayOf, parseISO } from '../../core/dates';
import type { Describer } from '../../core/restoreLogic';
import type { ScheduleSettings } from '../schedule/types';
import { SLOT_INFO, SLOTS, type DateNote, type InboxItem, type Parked, type PlannerData, type Priority, type QuestionId, type Session, type Slot, type Span, type WeekPlan, type WeekShape } from './types';

/* ---------------- times ---------------- */

/** Minutes after midnight, as [from, to). */
export type Range = [number, number];
export const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export const hhmm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const clock = (t: string) => { const n = toMin(t), h = Math.floor(n / 60), m = n % 60; return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h >= 12 ? 'pm' : 'am'}`; };
export const validSpan = (s: Partial<Span> | undefined): s is Span => Boolean(s?.start && s.end && toMin(s.end) > toMin(s.start));
const dow = (date: string) => parseISO(date).getDay();
export const isWeekend = (date: string) => dow(date) === 0 || dow(date) === 6;
const shortDay = (date: string) => parseISO(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayName = (date: string) => parseISO(date).toLocaleDateString('en-US', { weekday: 'long' });

const length = (rs: Range[]) => rs.reduce((n, [a, b]) => n + (b - a), 0);
/** `from` with everything in `cut` taken out. */
export function subtract(from: Range[], cut: Range[]): Range[] {
  let out = from.filter(([a, b]) => b > a);
  for (const [c, d] of cut) {
    if (d <= c) continue;
    out = out.flatMap(([a, b]): Range[] => (d <= a || c >= b ? [[a, b]] : ([[a, c], [d, b]] as Range[]).filter(([x, y]) => y > x)));
  }
  return out;
}

/* ---------------- a day's free time ---------------- */

/** Used until Austin sets his own. */
export const SCREENS_DEFAULT = '21:00';
/** Weekend days are counted from here; weekday mornings are taken, so weekdays are counted after work. */
export const WEEKEND_FROM = toMin('09:00');
const DAY_OFF_FROM = toMin('12:00');

/** No more than this share of the free time gets planned; less in the first week of a new job. */
export const FIT = 0.6;
export const FIT_LIGHT = 0.3;

type Desk = Pick<ScheduleSettings, 'start' | 'end' | 'days'>;

/** Work that day: the job's hours once it has started, the schedule's working day before that or until they're set. */
export function workOn(shape: WeekShape, desk: Desk, date: string): Range | null {
  const own = shape.work && (!shape.jobStart || date >= shape.jobStart) ? shape.work : null;
  const w = own ?? desk;
  return w.days.includes(dow(date)) ? [toMin(w.start), toMin(w.end)] : null;
}

/** The week a new job starts, planned lightly. */
export const isLight = (shape: WeekShape, monday: string) => Boolean(shape.jobStart && mondayOf(shape.jobStart) === monday);
/** The first day of a new job and the day before it hold nothing extra. */
export const isKeptClear = (shape: WeekShape, date: string) => Boolean(shape.jobStart && (date === shape.jobStart || date === addDays(shape.jobStart, -1)));

export interface DayRoom { date: string; free: number; windows: Range[]; /** Protected writing time that day. */ writing: Range[]; /** The most that may be planned. */ cap: number; work: Range | null }

export function dayRoom(shape: WeekShape, desk: Desk, date: string): DayRoom {
  const on = (f: { days: number[] }) => f.days.includes(dow(date));
  const work = workOn(shape, desk, date);
  const family = (shape.family ?? []).filter(on).map((f): Range => [toMin(f.start), toMin(f.end)]);
  // Meetings belong to the job: they don't count before it starts.
  const meetings = !shape.jobStart || date >= shape.jobStart ? (shape.meetings ?? []).filter(on).map((f): Range => [toMin(f.start), toMin(f.end)]) : [];
  const busy: Range[] = [...(work ? [work] : []), ...meetings, ...family];
  const slot = isWeekend(date) ? shape.writeWeekend : shape.writeWeekday;
  // Family time and work come first if the writing time overlaps them.
  const writing = validSpan(slot) ? subtract([[toMin(slot.start), toMin(slot.end)]], busy) : [];
  let off = toMin(shape.screensOff ?? SCREENS_DEFAULT);
  if (off <= 4 * 60) off += 24 * 60;
  const from = isWeekend(date) ? WEEKEND_FROM : work ? work[1] : DAY_OFF_FROM;
  const windows = subtract([[from, off]], [...busy, ...writing]);
  const free = length(windows);
  const share = isKeptClear(shape, date) ? 0 : isLight(shape, mondayOf(date)) ? FIT_LIGHT : FIT;
  return { date, free, windows, writing, cap: Math.floor(free * share), work };
}

export const weekDates = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));
export const weekRoom = (shape: WeekShape, desk: Desk, monday: string, from = monday): DayRoom[] => weekDates(monday).filter((d) => d >= from).map((d) => dayRoom(shape, desk, d));

/* ---------------- placing sittings, and the fit check ---------------- */

const place = (windows: Range[], minutes: number): Range | null => {
  // The earliest gap that holds it, with a little air first when there's room.
  for (const [a, b] of windows) for (const air of [30, 0]) if (a + air + minutes <= b) return [a + air, a + air + minutes];
  return null;
};

/** Give every sitting a start time, in order. One that can't fit anywhere that day is left without a time. */
export function settle(p: WeekPlan, rooms: DayRoom[]): WeekPlan {
  const free = new Map(rooms.map((r) => [r.date, r.windows]));
  const writing = new Map(rooms.map((r) => [r.date, r.writing]));
  const priorities: WeekPlan['priorities'] = {};
  for (const slot of SLOTS) {
    const x = p.priorities[slot];
    if (!x) continue;
    priorities[slot] = {
      ...x,
      sessions: [...x.sessions].sort((a, b) => a.date.localeCompare(b.date)).map((s): Session => {
        const pool = s.writing ? writing : free;
        const w = pool.get(s.date) ?? [];
        const at = s.writing ? w.filter(([a, b]) => b - a >= s.minutes).map(([a]): Range => [a, a + s.minutes])[0] : place(w, s.minutes);
        if (!at) return { date: s.date, minutes: s.minutes, writing: s.writing };
        pool.set(s.date, subtract(w, [at]));
        return { date: s.date, minutes: s.minutes, writing: s.writing, at: hhmm(at[0]) };
      }),
    };
  }
  return { ...p, priorities };
}

/** From here on it's the evening. Writing time in the evening means that evening isn't an empty one. */
const EVENING = toMin('17:00');
export interface DayFit { date: string; free: number; cap: number; planned: number; writing: number; ok: boolean; /** Something is on, other than daytime writing. */ busy: boolean }
export interface Fit { days: DayFit[]; ok: boolean; /** Plain sentences on what doesn't fit. */ problems: string[]; free: number; planned: number }

/** A weekend day with at most a quarter of its free time planned counts as mostly empty. */
export const LIGHT_DAY = 0.25;
const sessionsOf = (p: WeekPlan) => SLOTS.flatMap((slot) => (p.priorities[slot]?.sessions ?? []).map((s) => ({ slot, build: Boolean(p.priorities[slot]?.build), ...s })));

/** Add up each day's planned minutes against its free time, and check that an evening and a weekend day stay open. */
export function fitCheck(p: WeekPlan, shape: WeekShape, desk: Desk): Fit {
  const rooms = weekRoom(shape, desk, p.monday, p.from);
  const all = sessionsOf(settle(p, rooms));
  const days = rooms.map((r): DayFit => {
    const mine = all.filter((s) => s.date === r.date);
    const planned = mine.filter((s) => !s.writing).reduce((n, s) => n + s.minutes, 0);
    const writing = mine.filter((s) => s.writing).reduce((n, s) => n + s.minutes, 0);
    return { date: r.date, free: r.free, cap: r.cap, planned, writing, ok: planned <= r.cap && mine.every((s) => s.at), busy: mine.some((s) => !s.writing || toMin(s.at ?? '00:00') >= EVENING) };
  });
  const problems = days.filter((d) => !d.ok).map((d) => (d.planned > d.cap
    ? `${dayName(d.date)} has ${d.planned} minutes planned; ${d.cap} is the most it should hold.`
    : `There isn’t an unbroken stretch long enough on ${dayName(d.date)}.`));
  const evenings = days.filter((d) => !isWeekend(d.date) && (d.free > 0 || d.busy));
  if (evenings.length && evenings.every((d) => d.busy)) problems.push('Every evening has something on it. One should stay empty.');
  const weekend = days.filter((d) => isWeekend(d.date) && d.free > 0);
  if (weekend.length && weekend.every((d) => d.planned > d.free * LIGHT_DAY)) problems.push('Both weekend days are filling up. One should stay mostly empty.');
  const built = new Set(all.filter((s) => s.build && !isWeekend(s.date)).map((s) => s.date)).size;
  const open = shape.builds ?? 1;
  if (built > open) problems.push(open === 0 ? 'No evenings are open for builds.' : `Builds are on ${built} evenings; ${open} ${open === 1 ? 'is' : 'are'} open for them.`);
  return { days, ok: problems.length === 0, problems, free: days.reduce((n, d) => n + d.free, 0), planned: days.reduce((n, d) => n + d.planned, 0) };
}

/** Take sittings out, from the last priority back, until the week fits. Never touches the free time itself. */
export function cutToFit(p: WeekPlan, shape: WeekShape, desk: Desk): WeekPlan {
  const rooms = weekRoom(shape, desk, p.monday, p.from);
  let cur = settle(p, rooms);
  for (let guard = 0; guard < 60; guard++) {
    const before = fitCheck(cur, shape, desk);
    if (before.ok) return cur;
    const all = [...SLOTS].reverse().flatMap((slot) => (cur.priorities[slot]?.sessions ?? []).map((s, i) => ({ slot, i, s })).reverse());
    const without = (slot: Slot, i: number): WeekPlan => settle({ ...cur, priorities: { ...cur.priorities, [slot]: { ...cur.priorities[slot]!, sessions: cur.priorities[slot]!.sessions.filter((_, k) => k !== i) } } }, rooms);
    // First a sitting whose removal settles something; else (several needed) one on a day that's over; else a free-time one.
    const bad = new Set(before.days.filter((d) => !d.ok).map((d) => d.date));
    const pick = all.find((x) => fitCheck(without(x.slot, x.i), shape, desk).problems.length < before.problems.length)
      ?? all.find((x) => bad.has(x.s.date) && (!x.s.writing || !x.s.at)) ?? all.find((x) => !x.s.writing);
    if (!pick) return cur;
    cur = without(pick.slot, pick.i);
  }
  return cur;
}

/* ---------------- what could go on the week ---------------- */

export interface Candidate {
  ref: string; text: string; from: string; slot?: Slot; why?: string;
  /** Lower comes first. */
  rank: number;
  date?: string;
  build?: boolean;
  /** Part of the standing work (the next chapter), so leaving it out isn't "parking" it. */
  standing?: boolean;
}

export interface Sources {
  inbox: InboxItem[];
  /** Weekly tasks already written down for this week, and those still open from the week before. */
  thisWeek: { id: string; text: string }[];
  lastWeek: { id: string; text: string }[];
  /** Milestones still open this quarter. */
  milestones: { id: string; title: string; area: string }[];
  deadlines: { n: string; d: string }[];
  contests: { id: string; name: string; deadline: string }[];
  interviews: { id: string; text: string; when: string }[];
  /** Birthdays and anniversaries, as their next date. */
  family: { id: string; text: string; when: string }[];
  goals: { id: string; title: string; by: string }[];
  /** The next thing on the manuscript, from its chapter board. */
  chapter?: { id: string; text: string } | null;
  projects: { id: string; text: string }[];
  /** Writing minutes on recent days with any, for a book sitting's length until writing time is set. */
  recentWriting: number[];
}

const WORDS: Record<Slot, RegExp> = {
  book: /\b(chapters?|drafts?|revis\w*|edit\w*|writ(e|ing)|manuscript|query|queries|agents?|synopsis|contests?|story|stories|novel|book|scenes?|beta|critique|pages?)\b/gi,
  work: /\b(work|jobs?|interviews?|resume|appl(y|ication)\w*|recruit\w*|invoice|bills?|budget|tax(es)?|banks?|pay|insurance|onboard\w*|manager|client|linkedin|benefits|401k|payroll|deposit)\b/gi,
  home: /\b(home|house|mom|dad|wife|husband|family|kids?|dogs?|cooper|shadow|vet|clean\w*|laundry|grocer\w*|birthday|dinner|church|doctor|dentist|yard|garage|fix|repair|parents|brother|sister|walk)\b/gi,
};
/** Which of the three a line of text sounds like, or none if it's unclear. */
export function guessSlot(text: string): Slot | undefined {
  const n = SLOTS.map((s) => ({ s, n: (text.match(WORDS[s]) ?? []).length })).sort((a, b) => b.n - a.n);
  return n[0].n > 0 && n[0].n > n[1].n ? n[0].s : undefined;
}
const AREA_SLOT: Record<string, Slot> = { writing: 'book', work: 'work', money: 'work', learning: 'work', faith: 'home', body: 'home', family: 'home' };
const norm = (s: string) => s.trim().toLowerCase().replace(/[\s.!]+/g, ' ').trim();

/** Everything in the running for the week of `monday`, best first. Dates further out only show under Dates. */
export function candidates(src: Sources, monday: string, from = monday): Candidate[] {
  const end = addDays(monday, 6);
  const due = (d: string) => d >= from && d <= addDays(end, 1);
  const out: Candidate[] = [
    ...src.interviews.filter((i) => due(i.when)).map((i): Candidate => ({ ref: `interview:${i.id}`, text: `Prepare for ${i.text}`, from: 'Interviews', slot: 'work', why: `On ${shortDay(i.when)}`, rank: 0, date: i.when })),
    ...src.deadlines.filter((d) => due(d.d)).map((d): Candidate => ({ ref: `deadline:${d.n}`, text: d.n, from: 'Deadlines', slot: 'book', why: `Due ${shortDay(d.d)}`, rank: 0, date: d.d })),
    ...src.contests.filter((c) => due(c.deadline)).map((c): Candidate => ({ ref: `contest:${c.id}`, text: `Enter ${c.name}`, from: 'Contests', slot: 'book', why: `Closes ${shortDay(c.deadline)}`, rank: 0, date: c.deadline })),
    ...src.family.filter((d) => due(d.when)).map((d): Candidate => ({ ref: `family:${d.id}`, text: d.text, from: 'The Hearth', slot: 'home', why: shortDay(d.when), rank: 0, date: d.when })),
    ...src.thisWeek.map((t): Candidate => ({ ref: `task:${t.id}`, text: t.text, from: 'Weekly tasks', slot: guessSlot(t.text), why: 'Already on this week', rank: 1 })),
    ...src.milestones.map((m): Candidate => ({ ref: `milestone:${m.id}`, text: m.title, from: 'Seasons', slot: AREA_SLOT[m.area], why: 'A milestone for this quarter', rank: 2 })),
    ...(src.chapter ? [{ ref: `chapter:${src.chapter.id}`, text: src.chapter.text, from: 'Manuscripts', slot: 'book', why: 'Next on the manuscript', rank: 3, standing: true } satisfies Candidate] : []),
    ...src.inbox.filter((i) => !i.planned).map((i): Candidate => ({ ref: `inbox:${i.id}`, text: i.text, from: 'Inbox', slot: i.slot ?? guessSlot(i.text), why: 'From the inbox', rank: 4 })),
    ...src.lastWeek.map((t): Candidate => ({ ref: `task:${t.id}`, text: t.text, from: 'Weekly tasks', slot: guessSlot(t.text), why: 'Still open on the weekly tasks', rank: 5 })),
    ...src.projects.map((p): Candidate => ({ ref: `project:${p.id}`, text: p.text, from: 'Projects', slot: 'work', why: 'In the works', rank: 6, build: true })),
  ];
  const seen = new Set<string>();
  return out.map((c, i) => ({ c, i })).sort((a, b) => a.c.rank - b.c.rank || (a.c.date ?? '9').localeCompare(b.c.date ?? '9') || a.i - b.i).map((x) => x.c)
    .filter((c) => { const k = norm(c.text); if (!k || seen.has(k)) return false; seen.add(k); return true; });
}

/** What's coming in the 21 days from the start of the week, soonest first. */
export function datesAhead(src: Pick<Sources, 'interviews' | 'deadlines' | 'contests' | 'family' | 'goals'>, shape: WeekShape, from: string): DateNote[] {
  const all: DateNote[] = [
    ...(shape.jobStart ? [{ date: shape.jobStart, text: 'First day at the new job' }] : []),
    ...src.interviews.map((i) => ({ date: i.when, text: i.text })),
    ...src.deadlines.map((d) => ({ date: d.d, text: d.n })),
    ...src.contests.map((c) => ({ date: c.deadline, text: `${c.name} closes` })),
    ...src.family.map((d) => ({ date: d.when, text: d.text })),
    ...src.goals.map((g) => ({ date: g.by, text: g.title })),
  ];
  return all.filter((d) => { const n = daysUntil(d.date, from); return n >= 0 && n < 21; }).sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------------- the draft ---------------- */

/** The week a plan made today is for: from Thursday on, the coming one; earlier, this one if it has no plan yet. */
export function weekToPlan(today: string, plans: Record<string, WeekPlan>): string {
  const monday = mondayOf(today), next = addDays(monday, 7);
  const late = (dow(today) + 6) % 7 >= 3;
  return late || plans[monday] ? next : monday;
}

/** Until writing time is set, a book sitting is as long as a usual recent one (30–90 minutes). */
export function bookMinutes(recent: number[]): number {
  const xs = recent.filter((n) => n > 0).sort((a, b) => a - b);
  if (!xs.length) return 45;
  return Math.max(30, Math.min(90, Math.round(xs[Math.floor((xs.length - 1) / 2)] / 15) * 15));
}

/** Where a priority's sittings would go: the book in its own writing time, the rest in open evenings and one weekend day. */
export function suggestSessions(slot: Slot, x: { build?: boolean; by?: string }, p: WeekPlan, shape: WeekShape, desk: Desk, recent: number[]): Session[] {
  const { build, by } = x;
  const rooms = weekRoom(shape, desk, p.monday, p.from);
  const inTime = (date: string) => !by || date <= by;
  const light = isLight(shape, p.monday);
  if (slot === 'book') {
    const own = rooms.filter((r) => r.writing.length && inTime(r.date) && !isKeptClear(shape, r.date)).map((r): Session => ({ date: r.date, minutes: Math.max(...r.writing.map(([a, b]) => b - a)), writing: true }));
    // An evening writer still gets one evening off.
    const weekdays = rooms.filter((r) => !isWeekend(r.date));
    const late = own.length > 0 && weekdays.length > 0 && weekdays.every((r) => r.writing.some(([a]) => a >= EVENING));
    const last = weekdays[weekdays.length - 1]?.date;
    const mine = own.filter((s) => !(late && s.date === last));
    if (mine.length) return mine.slice(0, light ? 3 : 5);
  }
  // One sitting is enough to start with; adding a day is a tap, and a longer plan is a worse one.
  const minutes = slot === 'book' ? bookMinutes(recent) : light ? 45 : slot === 'work' ? 60 : 90;
  const want = build ? Math.min(1, shape.builds ?? 1) : slot === 'book' && !light ? 3 : 1;
  const evenings = rooms.filter((r) => !isWeekend(r.date) && r.cap > 0);
  // The last evening of the working week stays empty, and so does Sunday.
  const open = evenings.slice(0, -1).map((r) => r.date);
  const saturday = rooms.filter((r) => dow(r.date) === 6).map((r) => r.date);
  const order = slot === 'home' ? [...saturday, ...open.slice().reverse()] : slot === 'book' ? [...open.filter((_, i) => i % 2 === 0), ...open.filter((_, i) => i % 2 === 1), ...saturday] : [...open.filter((_, i) => i % 2 === 1), ...open.filter((_, i) => i % 2 === 0), ...(build ? [] : saturday)];
  const got: Session[] = [];
  for (const m of minutes > 45 ? [minutes, 45, 30] : [minutes, 30]) {
    for (const date of order) {
      if (got.length >= want) break;
      if (!inTime(date) || got.some((s) => s.date === date)) continue;
      const before = fitCheck(p, shape, desk).problems.length;
      const trial: WeekPlan = { ...p, priorities: { ...p.priorities, [slot]: { text: 'x', build, sessions: [...got, { date, minutes: m }] } } };
      if (fitCheck(trial, shape, desk).problems.length <= before) got.push({ date, minutes: m });
    }
    if (got.length) break;
  }
  return got.sort((a, b) => a.date.localeCompare(b.date));
}

export const hasRoom = (rooms: DayRoom[]) => rooms.some((r) => r.cap >= 30 || r.writing.length > 0);

/** The one thing that still counts as a good week: small, and only ever about something already on it. */
export function floorFor(p: Pick<WeekPlan, 'priorities'>): string {
  const b = p.priorities.book;
  if (b) return 'One sitting with the book.';
  const x = p.priorities.work ?? p.priorities.home;
  return x ? `One sitting on this: ${x.text}` : 'Rest, and the people at home.';
}

/** An interview is prepared for before the day; anything else is good up to its date. */
const lastDay = (c: Candidate) => (c.date ? (c.ref.startsWith('interview:') ? addDays(c.date, -1) : c.date) : undefined);
const toParked = (c: Candidate): Parked => ({ ref: c.ref, text: c.text, from: c.from, slot: c.slot, build: c.build, by: lastDay(c) });

/** Propose a week: the best candidate for each slot, times that fit, and everything else parked. Blanks are asked about, never filled in. */
export function draftWeek(x: { src: Sources; shape: WeekShape; desk: Desk; today: string; monday: string }): WeekPlan {
  const { src, shape, desk, today, monday } = x;
  const from = today > monday ? today : monday;
  const all = candidates(src, monday, from);
  const room = hasRoom(weekRoom(shape, desk, monday, from));
  let p: WeekPlan = { monday, from, priorities: {}, asked: [], floor: '', parked: [], dates: datesAhead(src, shape, from) };
  const used = new Set<string>();
  for (const slot of SLOTS) {
    const c = all.find((k) => k.slot === slot && !(k.build && shape.builds === 0));
    if (!c) continue;
    used.add(c.ref);
    p = { ...p, priorities: { ...p.priorities, [slot]: { text: c.text, why: c.why, ref: c.ref, build: c.build, by: lastDay(c), sessions: [] } } };
    p.priorities[slot]!.sessions = suggestSessions(slot, { build: c.build, by: lastDay(c) }, p, shape, desk, src.recentWriting);
  }
  p = cutToFit(p, shape, desk);
  // Only ask where an answer would change the week: a blank slot that something could actually fit in.
  p.asked = SLOTS.filter((s) => !p.priorities[s] && suggestSessions(s, {}, p, shape, desk, src.recentWriting).length > 0).slice(0, 2);
  p.parked = all.filter((c) => !used.has(c.ref) && !c.standing).map(toParked);
  p.floor = floorFor(p);
  if (!room) return smallestWeek(p);
  // No time for it and no date on it: it waits, so the plan never holds more than fits.
  for (const slot of SLOTS) if (p.priorities[slot] && !p.priorities[slot]!.sessions.length && !p.priorities[slot]!.by) p = clearPriority(p, slot);
  return p;
}

/** No free time: keep only the smallest good week, and park the rest. */
export function smallestWeek(p: WeekPlan): WeekPlan {
  const keep = SLOTS.find((s) => p.priorities[s]);
  let out = p;
  for (const s of SLOTS) if (s !== keep) out = clearPriority(out, s);
  if (keep) out = { ...out, priorities: { [keep]: { ...out.priorities[keep]!, sessions: out.priorities[keep]!.sessions.slice(0, 1) } } };
  return { ...out, asked: [], floor: floorFor(out) };
}

/** Take a priority off; it goes to Parked rather than vanishing. */
export function clearPriority(p: WeekPlan, slot: Slot): WeekPlan {
  const old = p.priorities[slot];
  if (!old) return p;
  const { [slot]: _gone, ...rest } = p.priorities;
  const ref = old.ref ?? `own:${slot}:${norm(old.text)}`;
  const parked: Parked[] = p.parked.some((k) => k.ref === ref) || !old.text.trim() ? p.parked
    : [{ ref, text: old.text, from: 'Set aside', slot, build: old.build, by: old.by }, ...p.parked];
  return refloor({ ...p, priorities: rest, parked }, p);
}

/** Put something in a slot. What was there is parked: there are only ever three. */
export function setPriority(p: WeekPlan, slot: Slot, next: { text: string; ref?: string; why?: string; build?: boolean; by?: string }, ctx: { shape: WeekShape; desk: Desk; recent: number[] }): WeekPlan {
  const cleared = clearPriority(p, slot);
  const parked = cleared.parked.filter((k) => k.ref !== next.ref);
  const item: Priority = { text: next.text.trim(), ref: next.ref, why: next.why, build: next.build, by: next.by, sessions: [] };
  const base: WeekPlan = { ...cleared, parked, priorities: { ...cleared.priorities, [slot]: item } };
  const sessions = suggestSessions(slot, item, base, ctx.shape, ctx.desk, ctx.recent);
  return refloor(settle({ ...base, priorities: { ...base.priorities, [slot]: { ...item, sessions } } }, weekRoom(ctx.shape, ctx.desk, p.monday, p.from)), p);
}
/** Keep the suggested floor in step with the priorities, but never overwrite one Austin wrote. */
const refloor = (p: WeekPlan, was: WeekPlan): WeekPlan => (was.floor === floorFor(was) ? { ...p, floor: floorFor(p) } : p);

/** Turn a day on or off for a priority. The book uses its writing time that day if it has any. */
export function toggleSession(p: WeekPlan, slot: Slot, date: string, shape: WeekShape, desk: Desk, recent: number[]): WeekPlan {
  const x = p.priorities[slot];
  if (!x) return p;
  const rooms = weekRoom(shape, desk, p.monday, p.from);
  const own = slot === 'book' ? rooms.find((r) => r.date === date)?.writing ?? [] : [];
  const usual = x.sessions.find((s) => !s.writing)?.minutes ?? (slot === 'book' ? bookMinutes(recent) : 60);
  const add: Session = own.length ? { date, minutes: Math.max(...own.map(([a, b]) => b - a)), writing: true } : { date, minutes: usual };
  const sessions = x.sessions.some((s) => s.date === date) ? x.sessions.filter((s) => s.date !== date) : [...x.sessions, add];
  return settle({ ...p, priorities: { ...p.priorities, [slot]: { ...x, sessions } } }, rooms);
}

/** Change how long the free-time sittings of a priority are (its writing time stays whole). */
export function setMinutes(p: WeekPlan, slot: Slot, minutes: number, shape: WeekShape, desk: Desk): WeekPlan {
  const x = p.priorities[slot];
  if (!x) return p;
  return settle({ ...p, priorities: { ...p.priorities, [slot]: { ...x, sessions: x.sessions.map((s) => (s.writing ? s : { ...s, minutes })) } } }, weekRoom(shape, desk, p.monday, p.from));
}

/* ---------------- approving ---------------- */

/** Austin said yes: the draft becomes the week's plan, and inbox items it took on leave the inbox. */
export function approve(d: PlannerData, now: string): PlannerData {
  if (!d.draft) return d;
  const plan: WeekPlan = { ...d.draft, approvedAt: now, edited: now };
  const refs = new Set(SLOTS.map((s) => plan.priorities[s]?.ref));
  return {
    ...d,
    plans: { ...d.plans, [plan.monday]: plan }, draft: null, draftAt: now,
    inbox: d.inbox.map((i) => (refs.has(`inbox:${i.id}`) ? { ...i, planned: plan.monday, edited: now } : i.planned === plan.monday ? { ...i, planned: undefined, edited: now } : i)),
  };
}
export const openInbox = (items: InboxItem[]) => items.filter((i) => !i.planned);
export const pastWeeks = (plans: Record<string, WeekPlan>, today: string) => Object.values(plans).filter((p) => p.monday < mondayOf(today)).sort((a, b) => b.monday.localeCompare(a.monday));

/* ---------------- the interview ---------------- */

export const QUESTIONS: { id: QuestionId; short: string }[] = [
  { id: 'work', short: 'Work hours' }, { id: 'writing', short: 'Writing time' }, { id: 'family', short: 'Family time' },
  { id: 'screens', short: 'Screens off' }, { id: 'builds', short: 'Evenings for builds' }, { id: 'when', short: 'Planning time' },
];
export const nextQuestion = (s: WeekShape): QuestionId | null => QUESTIONS.find((q) => !s.answered[q.id])?.id ?? null;

/** After the first full week at a new job, ask about the hours once more. */
export function askHoursAgain(s: WeekShape, today: string): boolean {
  if (!s.jobStart || !s.answered.work) return false;
  const m = mondayOf(s.jobStart);
  const fullWeek = m === s.jobStart ? m : addDays(m, 7);
  const after = addDays(fullWeek, 5);
  return today >= after && s.answered.work < after;
}

const NOT_SET = 'not set';
const DAY2 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function daysLabel(days: number[]): string {
  const k = [...days].sort().join('');
  if (k === '12345') return 'Mon–Fri';
  if (k === '0123456') return 'Every day';
  if (k === '06') return 'Weekends';
  return [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY2[d]).join(', ');
}
const spanLabel = (s: Span) => `${clock(s.start)}–${clock(s.end)}`;
/** One answer in a line. */
export function answerLine(s: WeekShape, q: QuestionId): string {
  switch (q) {
    case 'work': {
      const m = (s.meetings ?? []).map((f) => `${f.name || 'Meeting'}: ${daysLabel(f.days)}, ${spanLabel(f)}`);
      return [s.work ? `${daysLabel(s.work.days)}, ${spanLabel(s.work)}` : NOT_SET, s.jobStart ? `from ${shortDay(s.jobStart)}` : '', ...m].filter(Boolean).join(' · ');
    }
    case 'writing': return !s.writeWeekday && !s.writeWeekend ? NOT_SET : `Weekdays ${s.writeWeekday ? spanLabel(s.writeWeekday) : NOT_SET} · weekends ${s.writeWeekend ? spanLabel(s.writeWeekend) : NOT_SET}`;
    case 'family': return s.family?.length ? s.family.map((f) => `${f.name || 'Family'}: ${daysLabel(f.days).replace('Every', 'every')}, ${spanLabel(f)}`).join(' · ') : NOT_SET;
    case 'screens': return s.screensOff ? clock(s.screensOff) : NOT_SET;
    case 'builds': return s.builds === undefined ? NOT_SET : s.builds === 0 ? 'None' : `${s.builds} a week`;
    case 'when': return s.planAt ? `Sunday, ${clock(s.planAt)}` : NOT_SET;
  }
}

/* ---------------- as text ---------------- */

const SHORT_DAY = (d: string) => DAY2[dow(d)];
/** Each day in a line: what's on it, or open. */
export function dayLines(p: WeekPlan): { date: string; items: { slot: Slot; at?: string; minutes: number; writing?: boolean }[] }[] {
  const all = sessionsOf(p);
  return weekDates(p.monday).filter((d) => d >= p.from).map((date) => ({ date, items: all.filter((s) => s.date === date).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '')).map(({ slot, at, minutes, writing }) => ({ slot, at, minutes, writing })) }));
}
const clip = (s: string, words: number) => { const w = s.trim().split(/\s+/); return w.length > words ? `${w.slice(0, words).join(' ')}…` : w.join(' '); };
export const PARKED_SHOWN = 6;

/** The plan as a page of Markdown, always under 250 words. */
export function planText(p: WeekPlan): string {
  const more = p.parked.length - PARKED_SHOWN, moreDates = p.dates.length - 5;
  return [
    `# Week of ${p.monday}`, '', '## Three priorities',
    ...SLOTS.map((s, i) => `${i + 1}. ${SLOT_INFO[s].name}: ${clip(p.priorities[s]?.text ?? 'left open', 16)}`),
    '', '## When',
    ...dayLines(p).map((d) => `${SHORT_DAY(d.date)}: ${d.items.length ? d.items.map((i) => `${SLOT_INFO[i.slot].name.split(' ')[0]}${i.at ? ` ${clock(i.at).replace(' ', '')}` : ''}`).join(', ') : 'open'}`),
    '', '## If the week falls apart', clip(p.floor, 20),
    '', '## Parked', ...(p.parked.length ? p.parked.slice(0, PARKED_SHOWN).map((k) => `- ${clip(k.text, 8)}`) : ['Nothing.']), ...(more > 0 ? [`- and ${more} more`] : []),
    '', '## Dates in the next 21 days', ...(p.dates.length ? p.dates.slice(0, 5).map((d) => `- ${shortDay(d.date)}: ${clip(d.text, 6)}`) : ['None.']), ...(moreDates > 0 ? [`- and ${moreDates} more`] : []),
  ].join('\n') + '\n';
}

/** The interview's answers as a page. */
export const shapeText = (s: WeekShape) => `# The shape of the week\n\n${QUESTIONS.map((q) => `- **${q.short}:** ${answerLine(s, q.id)}`).join('\n')}\n`;

/* ---------------- sync and restore ---------------- */

const newest = <T extends { edited?: string }>(a: T | undefined, b: T | undefined): T | undefined => (!a ? b : !b ? a : String(b.edited ?? '') > String(a.edited ?? '') ? b : a);

/** Two devices: the newest shape, the newest version of each week, the newest draft (or its clearing), the inbox by id. */
export function mergePlanner(l: Partial<PlannerData>, r: Partial<PlannerData>): PlannerData {
  const plans: Record<string, WeekPlan> = {};
  for (const m of new Set([...Object.keys(l.plans ?? {}), ...Object.keys(r.plans ?? {})])) plans[m] = newest(l.plans?.[m], r.plans?.[m])!;
  const remoteDraft = String(r.draftAt ?? '') > String(l.draftAt ?? '');
  const inbox = new Map((r.inbox ?? []).map((i) => [i.id, i]));
  for (const i of l.inbox ?? []) inbox.set(i.id, newest(i, inbox.get(i.id))!);
  return {
    shape: newest(l.shape, r.shape) ?? { answered: {} }, plans,
    draft: (remoteDraft ? r.draft : l.draft) ?? null, draftAt: remoteDraft ? r.draftAt : l.draftAt,
    inbox: [...inbox.values()],
  };
}

export const describePlanner: Describer = {
  name: 'The week',
  size: (v) => { const d = v as Partial<PlannerData>; return Object.keys(d.plans ?? {}).length + (d.inbox?.length ?? 0) + Object.keys(d.shape?.answered ?? {}).length; },
  detail: (v) => {
    const d = v as Partial<PlannerData>;
    const n = Object.keys(d.plans ?? {}).length, i = openInbox(d.inbox ?? []).length;
    return `${n} ${n === 1 ? 'week' : 'weeks'} planned · ${i} in the inbox`;
  },
};
