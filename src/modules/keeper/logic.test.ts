import { describe, expect, it } from 'vitest';
import { askPrompt, briefing, DEFAULT_ALLOW, fallbackRejected, historyFrom, keepChat, keeperError, KEEPER_SYSTEM, replyBlocks } from './logic';
import { DEFAULT_PUB } from '../pub/types';

const data = {
  today: '2026-11-21',
  days: { '2026-11-20': { writing: 60, note: 'Fixed the party scene' }, '2026-11-21': { reading: 20 } },
  manuscripts: [{ id: 'm', title: 'The Life I Deserve', target: 85000, history: {}, chapters: [{ id: 'c', title: 'The party', words: 3400, status: 'done' as const }] }],
  reviews: { '2026-11-09': { intention: 'Finish ch 7', sealedAt: 'x' } },
  books: [{ id: 'b', title: 'Rebecca', author: 'du Maurier', genre: '', status: 'read' as const, rating: 5, craft: ['Unnamed narrator'], addedAt: '' }],
  pub: DEFAULT_PUB,
  chapel: { days: { '2026-11-21': { prayer: 15 } }, prayers: [{ id: 'p', text: 'private', added: '2026-11-01' }], verses: [] },
};

describe('the Keeper briefing', () => {
  it('includes only what is allowed', () => {
    const b = briefing(data, DEFAULT_ALLOW);
    expect(b).toContain('Streak: 2 days');
    expect(b).toContain('Fixed the party scene');
    expect(b).toContain('1. The party [done, 3400w]');
    expect(b).toContain('intention: Finish ch 7');
    expect(b).toContain('craft notes: Unnamed narrator');
    expect(b).not.toContain('CHAPEL');
    const none = briefing(data, { ledger: false, manuscripts: false, chapterText: false, reviews: false, shelf: false, publishing: false, chapel: false });
    expect(none).toBe('Today is 2026-11-21.');
    expect(briefing(data, { ...DEFAULT_ALLOW, chapel: true })).toContain('1 prayers carried');
  });
  it('only sends chapter text when given it', () => {
    expect(askPrompt('craft', { chapterTitle: 'The party' })).toContain('not its text');
    expect(askPrompt('craft', { chapterTitle: 'The party', chapterText: 'She smiled.' })).toContain('She smiled.');
  });
});

describe('the whole life in the briefing', () => {
  it('reads the rest of life, the calendar and money only when allowed', async () => {
    const { briefing: b, DEFAULT_ALLOW: A } = await import('./logic');
    const d = {
      today: '2026-11-22', days: {}, manuscripts: [], reviews: {}, books: [], pub: { queries: [], contests: [], feedback: [], outreach: [] }, chapel: { days: {}, prayers: [], verses: [] },
      life: { work: { '2026-11-21': 300 }, learning: {}, body: {}, family: { '2026-11-22': 90 }, walks: { '2026-11-22': 40 }, steps: { '2026-11-22': 9000 }, sleep: {} },
      events: [{ day: '2026-11-22', start: '09:00', end: '10:00', title: 'Standup' }],
      money: [{ month: '2026-11', income: 5000, spent: 3200, byCategory: [{ name: 'Groceries', dollars: 600 }] }],
    } as unknown as Parameters<typeof b>[0];
    const on = b(d, A);
    expect(on).toMatch(/Job-search activity \(the Office;.*11-21 300/);
    expect(on).toMatch(/Dog walks with Cooper and Shadow: .*11-22 40m/);
    expect(on).toMatch(/TODAY'S CALENDAR: 09:00–10:00 Standup/);
    expect(on).not.toMatch(/MONEY/);
    expect(b(d, { ...A, money: true })).toMatch(/MONEY 2026-11: in \$5000, out \$3200; by category: Groceries \$600/);
    expect(b(d, { ...A, life: false, calendar: false })).not.toMatch(/REST OF LIFE|CALENDAR/);
  });
});

describe('the Keeper reads the Scene Library', () => {
  it('lists marked scenes with the shelf, so craft help can name the move', () => {
    const b = briefing({ today: '2026-11-23', days: {}, manuscripts: [], reviews: {}, books: [{ id: 'b', title: 'Gone Girl', author: 'Flynn', genre: '', status: 'read', rating: 5, craft: [], addedAt: '' }], pub: { queries: [], contests: [], feedback: [], outreach: [], road: {} }, chapel: { days: {}, prayers: [], verses: [] } as never,
      scenes: [{ kind: 'interrogation', label: 'Silence does the work', source: 'Gone Girl', where: 'p. 212', why: 'he fills the quiet' }] }, DEFAULT_ALLOW);
    expect(b).toContain('SCENE LIBRARY');
    expect(b).toContain('[interrogation] Silence does the work — Gone Girl, p. 212 (why it works: he fills the quiet)');
  });
});

describe('when the Keeper can’t answer', () => {
  it('names the real cause in plain words', () => {
    expect(keeperError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.')).toMatch(/no credit left/);
    expect(keeperError(401, 'authentication_error', 'invalid x-api-key')).toMatch(/wasn’t accepted/);
    expect(keeperError(404, 'not_found_error', 'model: claude-opus-5-5')).toMatch(/model: claude-opus-5-5/);
    expect(keeperError(529, 'overloaded_error', 'Overloaded')).toMatch(/busy/);
    expect(keeperError(0, '', '')).toMatch(/Couldn’t reach/);
    expect(keeperError(400, 'invalid_request_error', 'max_tokens: too large')).toBe('The Keeper couldn’t answer: max_tokens: too large');
  });
  it('spots a rejected fallback setting, so the request can go again without it', () => {
    expect(fallbackRejected('fallbacks: Extra inputs are not permitted')).toBe(true);
    expect(fallbackRejected('Unexpected value(s) `server-side-fallback-2026-07-01` for the `anthropic-beta` header')).toBe(true);
    expect(fallbackRejected('Your credit balance is too low')).toBe(false);
  });
});

describe('the richer briefing', () => {
  const base = { today: '2026-12-06', days: { '2026-12-05': { writing: 95, words: 750 }, '2026-11-30': { writing: 60 }, '2026-10-12': { editing: 40 } }, manuscripts: [], reviews: {}, books: [], pub: { queries: [], contests: [], feedback: [], outreach: [], road: {} }, chapel: { days: {}, prayers: [], verses: [] } as never };
  const more = {
    job: { daysLeft: 85, goal: 'March 1', movesToday: ['read the brief', 'applied ×2'], week: [{ k: 'Applications', n: 6, target: 10, pace: 'ahead' }], pipeline: { applied: 4, interview: 1, closed: 0 }, sent7: 5, sent30: 14, responseRate: 0.25, interviews: [{ text: 'Toast — PM screen', in: 2, prepped: 2, of: 5 }] },
    schedule: { blocks: [{ time: '09:00', label: 'Recruiter brief', done: true }, { time: '10:00', label: '', done: false }], tasks: [{ text: 'Send the synopsis', done: false, day: 'Wed' }] },
    plan: { intentions: [{ area: 'writing', text: 'Finish chapter 7', state: 'partly' }], habits: [{ name: 'Walk Cooper & Shadow', streak: 9, done: true }] },
    projects: [{ name: 'Road to the NFL', kind: 'Game', stage: 'shipped' }], dates: [{ text: 'Mom’s birthday', in: 11 }], ready: { pct: 50, next: 'every chapter revised' },
    words: { '2026-12-05': 750, '2026-11-20': 1200 },
  };
  it('once hired, says the search is over instead of coaching it', () => {
    const b = briefing({ ...base, life: { work: {}, learning: {}, body: {}, family: {}, walks: {}, steps: {}, sleep: {} }, more: { ...more, hired: { date: '2026-12-20', role: 'Product manager', days: 70, applications: 41, interviews: 6 } } }, DEFAULT_ALLOW);
    expect(b).toContain('job search is over: he was hired on 2026-12-20 (Product manager), after 70 days, 41 applications and 6 interviews');
    expect(b).not.toContain('JOB SEARCH:');
  });
  it('shows the long view, words, the job search, the schedule, the day and what is coming', () => {
    const b = briefing({ ...base, life: { work: { '2026-12-05': 3 }, learning: {}, body: {}, family: {}, walks: {}, steps: {}, sleep: {} }, more }, DEFAULT_ALLOW);
    expect(b).toContain('Weekly totals, last 8 weeks');
    expect(b).toContain('2026 so far:');
    expect(b).toContain('WORDS WRITTEN');
    expect(b).toContain('12-05 750');
    expect(b).toContain('JOB SEARCH: 85 days to March 1. Moves made today: read the brief, applied ×2');
    expect(b).toContain('Applications 6/10 (ahead)');
    expect(b).toContain('PIPELINE: applied 4, interview 1. Sent: 5 in the last 7 days, 14 in 30. Response rate 25%.');
    expect(b).toContain('INTERVIEWS AHEAD: Toast — PM screen in 2 days (2 of 5 prep steps done)');
    expect(b).toContain("TODAY'S WORK BLOCKS");
    expect(b).toContain('09:00 Recruiter brief ✓');
    expect(b).toContain("THIS WEEK'S TASKS: [ ] Send the synopsis (Wed)");
    expect(b).toContain('Finish chapter 7 [partly]');
    expect(b).toContain('Walk Cooper & Shadow (9-day chain, done today)');
    expect(b).toContain('Road to the NFL [Game, shipped]');
    expect(b).toContain('Mom’s birthday in 11 days');
    expect(b).toContain('READY TO QUERY: 50%; next step: every chapter revised');
    expect(b).not.toMatch(/Job-search activity.*\d+m,/); // moves are not minutes
  });
  it('shows none of the life parts when that permission is off, and no words when the ledger is off', () => {
    const off = briefing({ ...base, more }, { ...DEFAULT_ALLOW, life: false, ledger: false });
    expect(off).not.toContain('JOB SEARCH');
    expect(off).not.toContain('TODAY\'S INTENTIONS');
    expect(off).not.toContain('WORDS WRITTEN');
    expect(off).not.toContain('Weekly totals');
  });
});

describe('the conversation so far', () => {
  it('turns questions and answers into messages, drops failed exchanges, keeps the latest few', () => {
    const turns = [
      { who: 'you' as const, text: 'Where do I stand?' }, { who: 'keeper' as const, text: 'Steady.' },
      { who: 'you' as const, text: 'Help with “The Interview”.', sent: 'Give craft help on the chapter "The Interview".' }, { who: 'keeper' as const, text: 'The API key wasn’t accepted.', failed: true },
      { who: 'you' as const, text: 'Try again' }, { who: 'keeper' as const, text: 'Here is how.' },
      { who: 'you' as const, text: 'And one more?' },
    ];
    expect(historyFrom(turns)).toEqual([
      { role: 'user', content: 'Where do I stand?' }, { role: 'assistant', content: 'Steady.' },
      { role: 'user', content: 'Try again' }, { role: 'assistant', content: 'Here is how.' },
    ]);
    const many = Array.from({ length: 30 }, (_, i) => [{ who: 'you' as const, text: `q${i}` }, { who: 'keeper' as const, text: `a${i}` }]).flat();
    expect(historyFrom(many, 3).map((m) => m.content)).toEqual(['q27', 'a27', 'q28', 'a28', 'q29', 'a29']);
  });
});

describe('keeping the conversation', () => {
  it('drops an unanswered question and never starts on a reply', () => {
    const t = [
      { who: 'you' as const, text: 'One' }, { who: 'keeper' as const, text: 'A' },
      { who: 'you' as const, text: 'Two' }, { who: 'keeper' as const, text: 'B' },
      { who: 'you' as const, text: 'Three, left hanging' },
    ];
    expect(keepChat(t).map((x) => x.text)).toEqual(['One', 'A', 'Two', 'B']);
    expect(keepChat(t, 3).map((x) => x.text)).toEqual(['Two', 'B']);
    expect(keepChat([{ who: 'keeper', text: '  ' }])).toEqual([]);
  });
});

describe('reading a reply', () => {
  it('turns light markdown into blocks, never HTML', () => {
    const b = replyBlocks('## The week\n\nYou wrote **five** days.\nGood.\n\n- First <b>thing</b>\n* Second\n1. Do this');
    expect(b.map((x) => x.kind)).toEqual(['h', 'p', 'li', 'li', 'ol']);
    expect(b[1].parts).toEqual([{ text: 'You wrote ' }, { text: 'five', bold: true }, { text: ' days.\nGood.' }]);
    expect(b[2].parts[0].text).toBe('First <b>thing</b>');
    expect(b[4].parts[0].text).toBe('1. ');
  });
});

describe('the year letter', () => {
  it('carries the year and his own words', () => {
    const p = askPrompt('year', { year: 2026, yearNotes: 'Hours: 410. The best of it: finishing act one.' });
    expect(p).toContain('closes 2026');
    expect(p).toContain('finishing act one');
    expect(p).toContain('2027');
  });
});

describe('the query package is Austin’s own', () => {
  it('is a standing rule for every question, and leaves chapters alone', () => {
    expect(KEEPER_SYSTEM).toMatch(/the query letter, synopsis, bio and the personal lines/);
    expect(KEEPER_SYSTEM).toMatch(/never write, rewrite, edit, critique/);
    expect(KEEPER_SYSTEM).toMatch(/Chapters and craft are not covered/);
  });
});
