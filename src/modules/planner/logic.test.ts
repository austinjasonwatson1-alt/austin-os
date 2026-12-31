import { describe, expect, it } from 'vitest';
import { answerLine, approve, askHoursAgain, bookMinutes, candidates, clearPriority, cutToFit, datesAhead, dayRoom, draftWeek, fitCheck, guessSlot, isLight, mergePlanner, nextQuestion, pastWeeks, planText, setPriority, subtract, toggleSession, weekRoom, weekToPlan, type Sources } from './logic';
import { DEFAULT_PLANNER, SLOTS, type WeekPlan, type WeekShape } from './types';

const desk = { start: '09:00', end: '17:00', days: [1, 2, 3, 4, 5] };
const M = '2027-02-01'; // a Monday, well clear of any job start
const SUN = '2027-01-31';
const none: Sources = { inbox: [], thisWeek: [], lastWeek: [], milestones: [], deadlines: [], contests: [], interviews: [], family: [], goals: [], chapter: null, projects: [], recentWriting: [] };
const shape: WeekShape = {
  work: { start: '09:00', end: '17:00', days: [1, 2, 3, 4, 5] },
  writeWeekday: { start: '06:00', end: '07:00' }, writeWeekend: { start: '08:00', end: '10:00' },
  family: [{ id: 'f', name: 'Dinner', days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '19:30' }],
  screensOff: '21:30', builds: 1, answered: {},
};
const inbox = (...ts: string[]) => ts.map((text, i) => ({ id: `n${i}`, text, added: SUN }));
const draft = (src: Partial<Sources>, s: WeekShape = shape, monday = M, today = SUN) => draftWeek({ src: { ...none, ...src }, shape: s, desk, today, monday });
const full = { chapter: { id: 'c7', text: 'Revise chapter 7' }, milestones: [{ id: 'a', title: 'Set the budget', area: 'money' }, { id: 'b', title: 'Plan the trip with family', area: 'family' }] };
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

describe('free time', () => {
  it('takes busy time out of a stretch', () => {
    expect(subtract([[0, 100]], [[20, 30], [90, 120], [200, 210]])).toEqual([[0, 20], [30, 90]]);
    expect(subtract([[10, 20]], [[0, 50]])).toEqual([]);
  });

  it('counts a weekday after work, less family, to screens off; mornings and writing time never count', () => {
    const d = dayRoom(shape, desk, M);
    expect(d.windows).toEqual([[1020, 1080], [1170, 1290]]);
    expect(d.free).toBe(180);
    expect(d.cap).toBe(108); // 60%
    expect(d.writing).toEqual([[360, 420]]);
  });

  it('counts a weekend from 9, less writing and family', () => {
    expect(dayRoom(shape, desk, '2027-02-06').windows).toEqual([[600, 1080], [1170, 1290]]);
  });

  it('gives way to family where the writing time overlaps it', () => {
    const s = { ...shape, writeWeekday: { start: '19:00', end: '20:30' } };
    expect(dayRoom(s, desk, M).writing).toEqual([[1170, 1230]]);
  });

  it('uses the schedule’s working day until the job’s hours are set or it starts', () => {
    expect(dayRoom({ answered: {} }, desk, M).work).toEqual([540, 1020]);
    const s = { ...shape, jobStart: '2027-02-03', work: { start: '08:00', end: '18:00', days: [1, 2, 3, 4, 5] } };
    expect(dayRoom(s, desk, '2027-02-02').work).toEqual([540, 1020]);
    expect(dayRoom(s, desk, '2027-02-04').work).toEqual([480, 1080]);
  });

  it('understands screens off at midnight', () => {
    expect(dayRoom({ answered: {}, screensOff: '00:00' }, desk, M).free).toBe(420);
  });
});

describe('the draft', () => {
  it('fills three slots, gives each a time that fits, and leaves an evening and a weekend day open', () => {
    const p = draft(full);
    expect(SLOTS.map((s) => p.priorities[s]?.text)).toEqual(['Revise chapter 7', 'Set the budget', 'Plan the trip with family']);
    expect(SLOTS.every((s) => p.priorities[s]!.sessions.length > 0 && p.priorities[s]!.sessions.every((x) => x.at))).toBe(true);
    expect(p.priorities.book!.sessions.every((x) => x.writing && x.at === '06:00')).toBe(true);
    const f = fitCheck(p, shape, desk);
    expect(f).toMatchObject({ ok: true, problems: [] });
    expect(f.days.some((d) => d.planned === 0 && d.date <= '2027-02-05')).toBe(true);
    expect(f.days.find((d) => d.date === '2027-02-07')!.planned).toBe(0);
    expect(p.asked).toEqual([]);
  });

  it('leaves one evening truly empty even when the writing time is in the evening', () => {
    const s = { ...shape, writeWeekday: { start: '19:30', end: '20:30' } };
    const p = draft(full, s);
    expect(p.priorities.book!.sessions.map((x) => x.date)).not.toContain('2027-02-05');
    expect(fitCheck(p, s, desk).days.find((d) => d.date === '2027-02-05')!.busy).toBe(false);
    const every = toggleSession(p, 'book', '2027-02-05', s, desk, []);
    expect(fitCheck(every, s, desk).problems).toEqual(['Every evening has something on it. One should stay empty.']);
    expect(cutToFit(every, s, desk).priorities.book!.sessions).toEqual(p.priorities.book!.sessions);
  });

  it('takes the earliest gap rather than the last hour of the night', () => {
    expect(draft(full).priorities.work!.sessions[0].at).toBe('17:00');
  });

  it('overloaded week: fifteen inbox tasks still make three priorities, and the rest are parked', () => {
    const p = draft({ inbox: inbox('Revise chapter 3', 'Edit chapter 4', 'Query two agents', 'Pay the bills', 'Update the budget', 'File taxes', 'Fix the garage door', 'Clean the yard', 'Call mom', 'Book the vet', 'Renew the insurance', 'Buy a lamp', 'Sort old photos', 'Try the new cafe', 'Learn the banjo') });
    expect(Object.keys(p.priorities)).toHaveLength(3);
    expect(p.parked).toHaveLength(12);
    expect(fitCheck(p, shape, desk).ok).toBe(true);
    expect(words(planText(p))).toBeLessThan(250);
  });

  it('stays under 250 words even when every line is long', () => {
    const long = Array.from({ length: 40 }, (_, i) => `Task number ${i} about chapter work home and a great many other words that go on and on well past where anyone would stop reading`);
    const p = draft({ inbox: inbox(...long), deadlines: Array.from({ length: 12 }, (_, i) => ({ n: `A very long deadline name that keeps on going number ${i}`, d: '2027-02-10' })) });
    const q = setPriority({ ...p, floor: long.join(' ') }, 'home', { text: long[0] }, { shape, desk, recent: [] });
    expect(words(planText(q))).toBeLessThan(250);
  });

  it('no free time: keeps only the smallest good week', () => {
    const packed: WeekShape = { answered: {}, family: [{ id: 'f', name: 'All of it', days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }], screensOff: '21:00' };
    const p = draft(full, packed);
    expect(Object.keys(p.priorities)).toEqual(['book']);
    expect(p.priorities.book!.sessions).toEqual([]);
    expect(p.floor).toBe('One sitting with the book.');
    expect(p.parked.map((k) => k.text)).toEqual(expect.arrayContaining(['Set the budget', 'Plan the trip with family']));
    expect(p.asked).toEqual([]);
  });

  it('writing time but nothing else free: the book stays, the rest wait', () => {
    const s: WeekShape = { ...shape, writeWeekday: { start: '06:00', end: '07:00' }, screensOff: '17:00', family: [{ id: 'f', name: 'Weekend', days: [0, 6], start: '08:00', end: '22:00' }] };
    const p = draft(full, s);
    expect(Object.keys(p.priorities)).toEqual(['book']);
    expect(p.asked).toEqual([]);
  });

  it('empty: asks two questions at most and invents nothing', () => {
    const p = draft({});
    expect(p.priorities).toEqual({});
    expect(p.asked).toEqual(['book', 'work']);
    expect(p.parked).toEqual([]);
    expect(p.floor).toBe('Rest, and the people at home.');
  });

  it('puts what is due first, and only plans it up to its day', () => {
    const p = draft({ ...full, interviews: [{ id: 'i', text: 'the Acme call', when: '2027-02-04' }] });
    expect(p.priorities.work).toMatchObject({ text: 'Prepare for the Acme call', why: 'On Feb 4', by: '2027-02-03' });
    expect(p.priorities.work!.sessions.every((s) => s.date <= '2027-02-03')).toBe(true);
    expect(p.parked[0].text).toBe('Set the budget');
  });

  it('keeps builds to the evenings open for them', () => {
    const src = { projects: [{ id: 'g', text: 'The game' }] };
    expect(draft(src).priorities.work!.sessions.length).toBe(1);
    const closed = draft(src, { ...shape, builds: 0 });
    expect(closed.priorities.work).toBeUndefined();
    expect(closed.parked.map((k) => k.text)).toEqual(['The game']);
  });

  it('begins today when the week is already under way', () => {
    const p = draft(full, shape, M, '2027-02-03');
    expect(p.from).toBe('2027-02-03');
    expect(SLOTS.flatMap((s) => p.priorities[s]?.sessions ?? []).every((x) => x.date >= '2027-02-03')).toBe(true);
  });
});

describe('a new job’s first week', () => {
  const s = { ...shape, jobStart: '2027-01-11' };
  const week = (monday: string, today: string) => draft(full, s, monday, today);
  it('is planned lightly, with the first day kept clear', () => {
    const p = week('2027-01-11', '2027-01-10');
    const usual = draft(full);
    const f = fitCheck(p, s, desk);
    expect(isLight(s, '2027-01-11')).toBe(true);
    expect(f.ok).toBe(true);
    expect(f.planned).toBeLessThan(fitCheck(usual, shape, desk).planned);
    expect(f.days[0]).toMatchObject({ cap: 0, planned: 0, writing: 0 });
    expect(f.days[1].cap).toBe(Math.floor(f.days[1].free * 0.3));
  });
  it('keeps the day before clear too', () => {
    const r = weekRoom(s, desk, '2027-01-04');
    expect(r[6]).toMatchObject({ date: '2027-01-10', cap: 0 });
    expect(r[5].cap).toBeGreaterThan(0);
  });
  it('asks about the hours again after the first full week, once', () => {
    const a = { ...s, answered: { work: '2027-01-03' } };
    expect(askHoursAgain(a, '2027-01-15')).toBe(false);
    expect(askHoursAgain(a, '2027-01-16')).toBe(true);
    expect(askHoursAgain({ ...a, answered: { work: '2027-01-16' } }, '2027-01-20')).toBe(false);
    expect(askHoursAgain({ ...a, jobStart: '2027-01-13' }, '2027-01-17')).toBe(false); // started midweek
  });
});

describe('the fit check', () => {
  const p = draft(full);
  it('says which day is over, and cutting brings it back without shrinking anything', () => {
    const over: WeekPlan = { ...p, priorities: { ...p.priorities, work: { text: 'Set the budget', sessions: [{ date: M, minutes: 60 }, { date: M, minutes: 60 }] } } };
    const f = fitCheck(over, shape, desk);
    expect(f.ok).toBe(false);
    expect(f.problems[0]).toBe('Monday has 120 minutes planned; 108 is the most it should hold.');
    const cut = cutToFit(over, shape, desk);
    expect(fitCheck(cut, shape, desk).ok).toBe(true);
    expect(cut.priorities.work!.sessions).toHaveLength(1);
    expect(cut.priorities.book!.sessions).toHaveLength(5);
  });
  it('wants one empty evening and one mostly empty weekend day', () => {
    let q: WeekPlan = { ...p, priorities: { work: { text: 'x', sessions: [1, 2, 3, 4, 5].map((d) => ({ date: `2027-02-0${d}`, minutes: 30 })) } } };
    expect(fitCheck(q, shape, desk).problems).toEqual(['Every evening has something on it. One should stay empty.']);
    q = { ...p, priorities: { home: { text: 'x', sessions: [6, 7].map((d) => ({ date: `2027-02-0${d}`, minutes: 240 })) } } };
    expect(fitCheck(q, shape, desk).problems).toEqual(['Both weekend days are filling up. One should stay mostly empty.']);
    expect(fitCheck(cutToFit(q, shape, desk), shape, desk).ok).toBe(true);
  });
});

describe('changing the draft', () => {
  const ctx = { shape, desk, recent: [] };
  const p = draft({ ...full, inbox: inbox('File taxes') });
  it('swaps, never adds: what was there is parked', () => {
    const q = setPriority(p, 'work', p.parked[0], ctx);
    expect(q.priorities.work!.text).toBe('File taxes');
    expect(q.parked.map((k) => k.text)).toEqual(['Set the budget']);
    expect(Object.keys(q.priorities)).toHaveLength(3);
  });
  it('keeps a floor Austin wrote, and updates a suggested one', () => {
    expect(clearPriority(p, 'book').floor).toBe('One sitting on this: Set the budget');
    expect(clearPriority({ ...p, floor: 'Mine' }, 'book').floor).toBe('Mine');
  });
  it('turns days on and off, using the writing time for the book', () => {
    const off = toggleSession(p, 'book', M, shape, desk, []);
    expect(off.priorities.book!.sessions.map((s) => s.date)).not.toContain(M);
    expect(toggleSession(off, 'book', M, shape, desk, []).priorities.book!.sessions[0]).toEqual({ date: M, minutes: 60, writing: true, at: '06:00' });
  });
});

describe('approving', () => {
  it('moves the draft in, clears it, and takes its inbox items out of the inbox', () => {
    const d = { ...DEFAULT_PLANNER, inbox: inbox('Pay the bills', 'File taxes') };
    const p = draft({ inbox: d.inbox });
    expect(p.approvedAt).toBeUndefined(); // a draft never approves itself
    const out = approve({ ...d, draft: p }, '2027-01-31T20:00:00Z');
    expect(out.draft).toBeNull();
    expect(out.plans[M].approvedAt).toBe('2027-01-31T20:00:00Z');
    expect(out.inbox.map((i) => i.planned)).toEqual([M, undefined]);
    expect(pastWeeks(out.plans, M)).toEqual([]);
    expect(pastWeeks(out.plans, '2027-02-08').map((x) => x.monday)).toEqual([M]);
  });
  it('plans the coming week from Thursday on, this one before that', () => {
    expect(weekToPlan(SUN, {})).toBe(M);
    expect(weekToPlan('2027-02-02', {})).toBe(M);
    expect(weekToPlan('2027-02-04', {})).toBe('2027-02-08');
  });
});

describe('the small things', () => {
  it('sorts lines of text into slots, or leaves them', () => {
    expect(guessSlot('Revise chapter 7')).toBe('book');
    expect(guessSlot('Pay the electric bill')).toBe('work');
    expect(guessSlot('Walk the dogs')).toBe('home');
    expect(guessSlot('Learn the banjo')).toBeUndefined();
  });
  it('drops repeats, keeping the better reason', () => {
    const c = candidates({ ...none, inbox: inbox('Set the budget.'), milestones: [full.milestones[0]] }, M);
    expect(c.map((x) => x.ref)).toEqual(['milestone:a']);
  });
  it('looks 21 days ahead and no further, and never back', () => {
    const d = datesAhead({ ...none, deadlines: [{ n: 'Gone', d: '2027-01-31' }, { n: 'In', d: '2027-02-21' }, { n: 'Out', d: '2027-02-22' }] }, { answered: {}, jobStart: '2027-02-08' }, M);
    expect(d).toEqual([{ date: '2027-02-08', text: 'First day at the new job' }, { date: '2027-02-21', text: 'In' }]);
  });
  it('sizes a book sitting from recent days', () => {
    expect(bookMinutes([])).toBe(45);
    expect(bookMinutes([10, 62, 200])).toBe(60);
    expect(bookMinutes([300])).toBe(90);
  });
  it('walks the interview in order and reads answers back', () => {
    expect(nextQuestion({ answered: {} })).toBe('work');
    expect(nextQuestion({ answered: { work: SUN, writing: SUN } })).toBe('family');
    expect(answerLine({ answered: {} }, 'work')).toBe('not set');
    expect(answerLine(shape, 'work')).toBe('Mon–Fri, 9 am–5 pm');
    expect(answerLine(shape, 'writing')).toBe('Weekdays 6 am–7 am · weekends 8 am–10 am');
    expect(answerLine({ answered: {}, builds: 0 }, 'builds')).toBe('None');
  });
  it('merges two devices: newest week, newest draft or its clearing, inbox by id', () => {
    const p = draft(full);
    const l = { ...DEFAULT_PLANNER, draft: p, draftAt: '1', plans: { a: { ...p, floor: 'old', edited: '1' } }, inbox: inbox('One') };
    const r = { ...DEFAULT_PLANNER, draft: null, draftAt: '2', plans: { a: { ...p, floor: 'new', edited: '2' }, b: p }, inbox: [{ id: 'z', text: 'Two', added: SUN }] };
    const m = mergePlanner(l, r);
    expect(m.draft).toBeNull();
    expect(m.plans.a.floor).toBe('new');
    expect(Object.keys(m.plans)).toEqual(['a', 'b']);
    expect(m.inbox.map((i) => i.text).sort()).toEqual(['One', 'Two']);
  });
});
