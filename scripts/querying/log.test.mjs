import { describe, expect, it } from 'vitest';
import { addDays, batchOf, due, fix, history, nextBatch, readiness, readLog, replan, reply, sent, timing, writeLog } from './log.mjs';

// Invented agents only: this repo is public.
const U = 'https://example.com/x';
const yes = { value: 'Yes.', says: 'yes', url: U };
const check = (date, more = {}) => ({ date, status: 'open', fee: null, aiRule: 'none', limits: {}, why: [], facts: { open: yes, send: yes, materials: yes }, ...more });
const agent = (id, more = {}) => ({ id, name: `Agent ${id.toUpperCase()}`, agency: `Agency ${id}`, tier: 'B', avail: 'open', batch: 1, checked: '2026-01-01', ...more });
const T = '2027-03-01';
const AGENTS = [
  agent('a', { recheck: check('2027-02-27', { timing: { days: 84, silence: 'pass' } }) }),
  agent('b', { recheck: check('2027-02-27', { timing: { days: 180, silence: 'answers', nudgeDays: 90 } }) }),
  agent('c', { agency: 'Agency a', batch: 2 }),
  agent('d', { batch: 2, respDays: 28, respKind: 'nudge' }),
];
const by = (id) => AGENTS.find((x) => x.id === id);
const send = (rows, id, date, o = {}) => sent(rows, by(id), AGENTS, { letter: 'v1', method: 'email', date, ...o }, T).rows;
const files = { letter: { file: 'letter-v1.md', text: 'Dear' } };
const ctx = (more = {}) => ({ agents: AGENTS, log: [], use: [], files, today: T, ...more });

describe('the log file', () => {
  it('survives a round trip, commas, quotes and line breaks included', () => {
    const rows = send([], 'a', '2027-02-28', { note: 'said "soon",\nI think' });
    const back = readLog(writeLog(rows), AGENTS);
    expect(back[0].note).toBe('said "soon", I think');
    expect(readLog('', AGENTS)).toEqual([]);
  });
  it('refuses a file a spreadsheet has changed, and says where', () => {
    const text = writeLog(send([], 'a', '2027-02-28')).replace('2027-02-28', '2/28/27').replace(',sent,', ',snet,');
    expect(() => readLog(text, AGENTS)).toThrow(/line 2: date_sent “2\/28\/27”[\s\S]*status “snet”/);
    expect(() => readLog('date,agent\n', AGENTS)).toThrow(/different columns/);
    expect(() => readLog(writeLog(send([], 'a', '2027-02-28')), [])).toThrow(/agent_id/);
  });
});

describe('sent', () => {
  it('sets the reply-by date from the agent’s own time', () => {
    expect(send([], 'a', '2027-02-28').at(-1)).toMatchObject({ reply_by: '2027-05-23', batch: 1, status: 'sent', agency: 'Agency a' });
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01');
  });
  it('records it even when a colleague has it, and says so', () => {
    const r = sent(send([], 'a', '2027-02-01'), by('c'), AGENTS, { letter: 'v1', method: 'email' }, T);
    expect(r.rows).toHaveLength(2);
    expect(r.know.join()).toMatch(/Agent A at the same agency.*without a recheck/);
  });
  it('counts only a recheck made before it went', () => {
    const know = (date) => sent([], by('a'), AGENTS, { letter: 'v1', method: 'email', date }, T).know.join();
    expect(know('2027-02-28')).toBe('');
    expect(know('2027-02-20')).toMatch(/without a recheck/);
  });
  it('refuses a double entry, a future date, or a missing letter version', () => {
    expect(() => send(send([], 'a', '2027-02-01'), 'a', '2027-02-02')).toThrow(/already has a query/);
    expect(() => send([], 'a', '2027-03-02')).toThrow(/today or earlier/);
    expect(() => send([], 'a', '2027-02-30')).toThrow(/real date/);
    expect(() => send([], 'a', '2027-02-01', { letter: undefined })).toThrow(/letter version/);
  });
});

describe('reply', () => {
  const rows = send([], 'a', '2027-01-01');
  const say = (r, what, date) => reply(r, by('a'), what, { date }, T).rows;
  it('keeps the request on record after a later pass', () => {
    const end = say(say(rows, 'full', '2027-01-20'), 'pass', '2027-02-20')[0];
    expect(end).toMatchObject({ status: 'pass', date_replied: '2027-02-20' });
    expect(history(end).map((h) => h.what)).toEqual(['full', 'pass']);
  });
  it('takes a late reply after silence, but not after a pass', () => {
    const shut = say(rows, 'closed', '2027-02-20');
    expect(shut[0].date_replied).toBe('');
    expect(reply(shut, by('a'), 'full', {}, T).know.join()).toMatch(/reopens/);
    expect(() => say(say(rows, 'pass', '2027-02-01'), 'full', '2027-02-02')).toThrow(/already recorded as pass/);
  });
  it('refuses unknown agents, words and impossible dates', () => {
    expect(() => reply([], by('a'), 'pass', {}, T)).toThrow(/no query in the log/);
    expect(() => say(rows, 'maybe')).toThrow(/isn’t a reply/);
    expect(() => say(rows, 'pass', '2026-12-31')).toThrow(/between/);
  });
  it('corrects a mistake, and the reply-by date follows', () => {
    expect(fix(rows, by('a'), { date_sent: '2027-01-03' }, T).row.reply_by).toBe('2027-03-28');
    expect(() => fix(rows, by('a'), { status: 'nope' }, T)).toThrow(/status/);
    expect(() => fix(rows, by('a'), { agency: 'x' }, T)).toThrow(/can’t be corrected/);
    expect(() => fix(rows, by('a'), { date_sent: '2028-01-01' }, T)).toThrow(/future/);
  });
});

describe('a correction', () => {
  const rows = reply(send([], 'a', '2027-01-01'), by('a'), 'partial', { date: '2027-01-10', note: 'first 50' }, T).rows;
  const full = reply(rows, by('a'), 'full', { date: '2027-01-20' }, T).rows;
  const fixed = (r, c) => { const x = fix(r, by('a'), c, T).row; return [x.status, x.date_replied, x.note]; };
  it('takes a wrong step out of the history, so it isn’t counted', () => {
    expect(fixed(full, { status: 'pass' })).toEqual(['pass', '2027-01-20', '[2027-01-10 partial] first 50 [2027-01-20 pass]']);
    expect(fixed(full, { status: 'partial' })).toEqual(['partial', '2027-01-10', '[2027-01-10 partial] first 50']);
    expect(fixed(full, { status: 'sent' })).toEqual(['sent', '', 'first 50']);
    expect(fixed(full, { status: 'closed' })).toEqual(['closed', '2027-01-10', '[2027-01-10 partial] first 50 [2027-01-20 closed]']);
  });
  it('moves the reply date in both places, and keeps the tags when the note changes', () => {
    expect(fixed(full, { date_replied: '2027-01-22' })).toEqual(['full', '2027-01-22', '[2027-01-10 partial] first 50 [2027-01-22 full]']);
    expect(fixed(full, { note: 'by email' })).toEqual(['full', '2027-01-20', '[2027-01-10 partial] [2027-01-20 full] by email']);
    expect(() => fixed(send([], 'a', '2027-01-01'), { date_replied: '2027-01-22' })).toThrow(/No reply is recorded/);
  });
});

describe('due', () => {
  const on = (rows, d) => { const x = due(rows, AGENTS, d); return [x.close.length, x.nudge.length, x.quiet.length]; };
  it('closes by silence only after the last day, and only where the agent says so', () => {
    const rows = send([], 'a', '2027-01-01');
    expect(on(rows, '2027-03-26')).toEqual([0, 0, 0]);
    expect(on(rows, '2027-03-27')).toEqual([1, 0, 0]);
  });
  it('offers a nudge once, from the day it’s allowed', () => {
    const rows = send([], 'b', '2026-12-01');
    expect(on(rows, '2027-02-28')).toEqual([0, 0, 0]);
    expect(on(rows, T)).toEqual([0, 1, 0]);
    expect(on(reply(rows, by('b'), 'nudge', {}, T).rows, '2027-03-02')).toEqual([0, 0, 0]);
    expect(on(reply(rows, by('b'), 'nudge', {}, T).rows, '2027-08-01')).toEqual([0, 0, 1]);
  });
  it('leaves a requested book alone', () => expect(on(reply(send([], 'a', '2026-06-01'), by('a'), 'full', {}, T).rows, T)).toEqual([0, 0, 0]));
  it('uses the desk’s times only until there’s a recheck', () => {
    expect(timing(by('d'))).toEqual({ days: 28, silence: null, nudgeDays: 28 });
    expect(timing({ ...by('d'), recheck: check(T) })).toEqual({ days: null, silence: null, nudgeDays: null });
  });
});

describe('the next batch', () => {
  const state = (b) => Object.fromEntries(b.members.map((m) => [m.agent.id, m.state]));
  it('says who is ready, and who needs a recheck', () => {
    expect(state(nextBatch(ctx()))).toEqual({ a: 'ready', b: 'ready' });
    expect(readiness(by('a'), ctx({ today: '2027-03-06' })).state).toBe('ready');
    expect(readiness(by('a'), ctx({ today: '2027-03-07' })).state).toBe('recheck');
    expect(readiness(by('a'), ctx({ files: {} })).notes).toEqual(['Missing: letter.']);
    const opt = (optional) => readiness({ ...by('a'), recheck: check(T, { limits: { bio: true }, optional }) }, ctx()).state;
    expect([opt([]), opt(['bio'])]).toEqual(['todo', 'ready']);
    const ai = { ...by('a'), recheck: check(T, { aiRule: 'asks' }) };
    expect(readiness(ai, ctx()).notes.join()).toMatch(/isn’t filled in/);
  });
  it('stops a closed agent and offers a fill, never from an agency in the batch or in play', () => {
    const agents = [by('a'), { ...by('b'), recheck: check(T, { status: 'closed' }) }, by('c'), by('d')];
    const b = nextBatch(ctx({ agents }));
    expect(state(b)).toEqual({ a: 'ready', b: 'stop' });
    expect(b.fill.map((a) => a.id)).toEqual(['d']);
    const after = nextBatch(ctx({ agents: replan(agents, ['b'], null, 'closed', T) }));
    expect(state(after)).toEqual({ a: 'ready' });
    expect(after.fill.map((a) => a.id)).toEqual(['d']);
  });
  it('fills with the same fit letter before the next in line', () => {
    const agents = [agent('a', { tier: 'A', recheck: check(T, { status: 'closed' }) }), ...'bcdefgh'.split('').map((x) => agent(x)), agent('x', { batch: 2, tier: 'C' }), agent('y', { batch: 3, tier: 'A' }), agent('z', { batch: null, tier: 'A', avail: 'closed' })];
    expect(nextBatch(ctx({ agents })).fill.map((a) => a.id)).toEqual(['y']);
  });
  it('holds the second batch while the first is still out', () => {
    const rows = send(send([], 'a', '2027-02-28'), 'b', '2027-02-28');
    expect(nextBatch(ctx({ log: rows }))).toMatchObject({ n: 2, waiting: [{ agent_id: 'a' }, { agent_id: 'b' }] });
    expect(state(nextBatch(ctx({ log: rows })))).toEqual({ c: 'stop', d: 'recheck' });
    const passed = reply(reply(rows, by('a'), 'pass', {}, T).rows, by('b'), 'full', {}, T).rows;
    expect(nextBatch(ctx({ log: passed })).waiting).toEqual([]);
  });
  it('keeps the desk’s batch when the plan changes', () => {
    const [a] = replan(AGENTS, ['a'], null, 'closed', T);
    expect([a.batch, batchOf(a)]).toEqual([1, null]);
  });
});
