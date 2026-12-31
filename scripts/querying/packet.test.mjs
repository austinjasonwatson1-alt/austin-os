import { describe, expect, it } from 'vitest';
import { aiVerdict, countChapters, countWords, findAgent, fit, newest, packet, parseAiUse, parseCsv, problems, warnings } from './packet.mjs';

// Invented agents only: this repo is public.
const URL_ = 'https://example.com/submit';
const yes = (value) => ({ value, says: value, url: URL_ });
const FACTS = {
  agent: 'ann', date: '2026-01-02', status: 'open', fee: null, aiRule: 'none',
  limits: { pages: { pages: 10 }, synopsis: true },
  facts: {
    open: yes('Open.'), wants: yes('Thrillers.'), send: yes('Email.'), materials: yes('Letter, 10 pages, synopsis.'),
    reply: { silent: URL_ }, silence: { silent: URL_ }, ai: { silent: URL_ }, fees: { silent: URL_ }, colleagues: { unconfirmed: 'The page failed to load.', look: URL_ },
  },
  why: [{ fact: 'She sold “My Own Book” in 2025.', url: URL_ }],
};
const make = (more = {}) => ({ ...structuredClone(FACTS), ...more });
const bad = (f) => problems(f, '2026-01-02').join(' | ');
const AGENTS = [{ id: 'ann', name: 'Ann Lee', agency: 'One', tier: 'A', batch: 1 }, { id: 'bo', name: 'Bo Leeds', agency: 'One', tier: 'B', batch: 2 }];
const row = (agent_id, status) => ({ agent_id, agency: 'One', date_sent: '2025-12-01', status });
const words = (n) => Array(n).fill('word').join(' ');

describe('facts', () => {
  it('accepts a complete set', () => expect(problems(FACTS, '2026-01-02')).toEqual([]));
  it('needs today’s date and every topic', () => {
    expect(problems(FACTS, '2026-01-09').join()).toMatch(/date must be today/);
    const f = make(); delete f.facts.reply;
    expect(bad(f)).toMatch(/reply: needs exactly one/);
  });
  it('needs a link and the page’s words for anything called confirmed', () => {
    const f = make(); f.facts.wants = { value: 'Thrillers.' };
    expect(bad(f)).toMatch(/wants: a confirmed fact needs/);
  });
  it('won’t let a summary claim more than the facts do', () => {
    const f = make({ fee: false, aiRule: 'text' }); f.facts.open = { unconfirmed: 'No.' }; f.facts.materials = { silent: URL_ };
    expect(bad(f)).toMatch(/status says open.*fee is set.*aiRule names a policy.*limits are set/);
    const g = make(); g.facts.ai = { unconfirmed: 'No.' };
    expect(bad(g)).toMatch(/aiRule none needs/);
  });
  it('refuses a line written for the letter, but not a quoted title', () => {
    expect(bad(make({ why: [{ fact: 'I loved your interview.', url: URL_ }] }))).toMatch(/facts? only/);
    expect(bad(make({ why: [{ fact: 'x', url: 'http://nope' }] }))).toMatch(/source link/);
  });
});

it('finds one agent, and asks when a name fits two', () => {
  expect(findAgent(AGENTS, 'Leeds').id).toBe('bo');
  expect(findAgent(AGENTS, 'ann').id).toBe('ann');
  expect(() => findAgent(AGENTS, 'lee')).toThrow(/Say which/);
  expect(() => findAgent(AGENTS, 'zed')).toThrow(/No agent/);
});

it('reads the log, quotes and all', () => {
  expect(parseCsv('a,note\r\n1,"said ""yes"", twice"\n2,\n')).toEqual([{ a: '1', note: 'said "yes", twice' }, { a: '2', note: '' }]);
  expect(parseCsv('')).toEqual([]);
});

describe('materials', () => {
  it('counts what a reader would count', () => {
    expect(countWords('# Chapter One\n\nShe left — *finally*. Mother-in-law didn’t.\n\n- - -')).toBe(7);
    expect(countChapters('# One\n\ntext\n\n## Two\n')).toBe(2);
  });
  it('takes the newest version, by number', () => {
    expect(newest(['letter-v9.md', 'letter-v10.md', 'notes.md', 'bio-v1.txt'])).toEqual({ letter: { file: 'letter-v10.md', version: 10 }, bio: { file: 'bio-v1.txt', version: 1 } });
  });
  it('says missing, short, too long or ready', () => {
    const f = (n) => ({ file: 'x-v1.md', text: words(n) });
    expect(fit('letter', true, undefined).state).toBe('missing');
    expect(fit('pages', { pages: 10 }, f(2000)).state).toBe('short');
    expect(fit('pages', { pages: 10 }, f(2400)).state).toBe('ready');
    expect(fit('pages', { pages: 10 }, f(9000)).note).toMatch(/Send only the first 10 pages/);
    expect(fit('pages', { chapters: 3 }, { file: 'p', text: '# 1\na\n# 2\nb' }).state).toBe('short');
    expect(fit('synopsis', { words: 500 }, f(501)).note).toMatch(/1 over/);
    expect(fit('letter', { words: 350 }, f(350)).state).toBe('ready');
  });
});

describe('AI use', () => {
  const md = (t, h) => `| id | group | q | a | d |\n|---|---|---|---|---|\n| book-text | text | Wrote any? | ${t} | |\n| book-notes | help | Feedback? | ${h} | |\n| spelling | tool | Spelling? | yes | |\n`;
  it('rules out only what the policy covers', () => {
    expect(aiVerdict('text', parseAiUse(md('no', 'yes'))).state).toBe('ok');
    expect(aiVerdict('help', parseAiUse(md('no', 'yes'))).state).toBe('out');
    expect(aiVerdict('text', parseAiUse(md('Yes', 'no'))).state).toBe('out');
  });
  it('leaves borrowed ideas to him when only AI writing is barred', () => {
    const idea = (a) => parseAiUse(`${md('no', 'no')}| book-ideas | idea | Ideas? | ${a} | |\n`);
    expect(aiVerdict('text', idea('yes')).state).toBe('judge');
    expect(aiVerdict('text', idea('no')).state).toBe('ok');
    expect(aiVerdict('help', idea('yes')).state).toBe('out');
  });
  it('never treats a blank as a no', () => {
    expect(aiVerdict('text', parseAiUse(md('', 'no'))).state).toBe('unanswered');
    expect(aiVerdict('asks', parseAiUse(md('', '')))).toMatchObject({ state: 'unanswered' });
    expect(aiVerdict('text', []).state).toBe('unanswered');
    expect(aiVerdict('asks', parseAiUse(md('no', 'no'))).state).toBe('ask');
  });
});

describe('warnings', () => {
  const warn = (f, log = []) => warnings({ agent: AGENTS[0], facts: make(f), log, use: [], agents: AGENTS });
  it('stops for closed, a fee, a colleague or a repeat', () => {
    expect(warn({ status: 'closed', fee: true }).stop).toHaveLength(2);
    expect(warn({}, [row('bo', 'full')]).stop[0]).toMatch(/Bo Leeds at the same agency/);
    expect(warn({}, [row('ann', 'pass')]).stop[0]).toMatch(/Already queried/);
  });
  it('lets a colleague’s pass go by, but not a status it doesn’t know', () => {
    expect(warn({}, [row('bo', 'pass')]).stop).toEqual([]);
    expect(warn({}, [row('bo', 'pased')]).stop).toHaveLength(1);
  });
});

it('writes every requirement with its link, or says it isn’t confirmed', () => {
  const md = packet({ agent: AGENTS[0], facts: FACTS, log: [], use: [], agents: AGENTS, files: { letter: { file: 'letter-v1.md', text: words(300) } } });
  expect(md.match(/^- \[ \] \*\*/gm)).toHaveLength(9);
  expect(md).toContain('**Reply time:** not stated on [example.com](https://example.com/submit)');
  expect(md).toContain('NOT CONFIRMED. The page failed to load.');
  expect(md).toContain('**letter**: ready. letter-v1.md: 300 words');
  expect(md).toContain('**synopsis**: missing');
});
