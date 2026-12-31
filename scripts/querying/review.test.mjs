import { describe, expect, it } from 'vitest';
import { outcome, reading, review, reviewText, tally, LETTER, PAGES } from './review.mjs';

// Invented rows only: this repo is public.
const row = (status, note = '', more = {}) => ({ date_sent: '2027-01-01', agent_id: 'a', letter_version: 'v1', pages_version: '', reply_by: '', status, note, ...more });
const many = (n, ...r) => Array.from({ length: n }, () => row(...r));
const AGENTS = [{ id: 'a', tier: 'A' }, { id: 'b', tier: 'B', respDays: 30, respKind: 'pass' }];

describe('one query', () => {
  it('still counts a request after a later pass', () => {
    expect(outcome(row('pass', '[2027-01-09 full] [2027-02-01 pass]'))).toMatchObject({ state: 'resolved', requested: true, full: true, fullDecided: true });
  });
  it('never calls waiting, or a nudge, an answer', () => {
    expect(outcome(row('sent', '[2027-02-01 nudge]'))).toMatchObject({ state: 'pending', requested: false });
    expect(outcome(row('withdrawn')).state).toBe('withdrawn');
    expect(outcome(row('withdrawn', '[2027-01-09 partial] [2027-01-20 withdrawn]'))).toMatchObject({ state: 'resolved', requested: true });
  });
  it('knows a full being read from one that’s been answered', () => {
    expect(outcome(row('full', '[2027-01-09 full]'))).toMatchObject({ fullOut: true, fullDecided: false });
    expect(outcome(row('offer', '[2027-01-09 full] [2027-02-09 offer]'))).toMatchObject({ fullOut: false, fullDecided: true, offer: true });
  });
});

describe('the rate', () => {
  it('leaves pending out of the bottom number', () => {
    expect(tally([...many(3, 'pass'), row('full'), ...many(9, 'sent')])).toMatchObject({ sent: 13, resolved: 4, pending: 9, requests: 1, rate: 0.25 });
    expect(tally(many(2, 'sent')).rate).toBeNull();
  });
  it('groups by letter, pages and fit, and flags silence not logged yet', () => {
    const r = review([row('full'), row('pass', '', { letter_version: 'V2', pages_version: 'v1', agent_id: 'b' }), row('sent', '', { letter_version: 'v2', agent_id: 'b', reply_by: '2027-01-31' })], AGENTS, '2027-03-01');
    expect(r.letters.map((g) => [g.name, g.requests, g.resolved, g.pending])).toEqual([['Letter v1', 1, 1, 0], ['Letter v2', 0, 1, 1]]);
    expect(r.pages.map((g) => [g.name, g.resolved])).toEqual([[LETTER, 1], [PAGES, 1]]);
    expect(r.fit.map((g) => [g.name, g.resolved])).toEqual([['Fit A', 1], ['Fit B', 1]]);
    expect(r.unlogged).toBe(1);
    expect(reviewText(r)).toMatch(/LOG FIRST: 1 pending query/);
  });
  it('says so when nothing has gone out', () => expect(reviewText(review([], AGENTS, '2027-03-01'))).toMatch(/Nothing has been sent/));
});

describe('what it says', () => {
  const say = (rows) => review(rows, AGENTS, '2027-03-01').reading.join(' ');
  const paged = (rows) => rows.map((r) => ({ ...r, pages_version: 'v1' }));
  it('concludes nothing under 20 resolved, however many are out', () => {
    expect(say([...many(19, 'pass'), ...many(40, 'sent')])).toBe('19 resolved. Under 20, the numbers are too small to conclude much.');
    expect(say(many(20, 'pass'))).toMatch(/Look at the letter or the premise first/);
  });
  it('won’t blame the letter when pages went too', () => {
    expect(say(paged(many(20, 'pass')))).toMatch(/could be the letter and premise, or the pages/);
  });
  it('reads a small group only as small', () => expect(say([...many(18, 'pass'), ...paged(many(5, 'pass'))])).toBe('Letter-only queries: 18 resolved, too few to read on their own. Queries with pages: 5 resolved, too few to read on their own.'));
  it('points at the manuscript only once fulls have been answered', () => {
    expect(say([...many(18, 'pass'), ...many(2, 'full')])).toMatch(/none answered yet/);
    expect(say([...many(18, 'pass'), row('pass', '[2027-01-09 full]'), row('full')])).toMatch(/1 answered, no offers. Look at the manuscript. 1 still being read/);
    expect(say([...many(18, 'pass'), row('pass', '[2027-01-09 full]'), row('offer', '[2027-01-09 full]')])).not.toMatch(/manuscript/);
  });
  it('treats exactly one in ten as not few', () => expect(reading(tally([...many(18, 'pass'), ...many(2, 'partial')]), [{ name: LETTER, ...tally([...many(18, 'pass'), ...many(2, 'partial')]) }])[0]).toMatch(/aren’t few \(2 of 20, 10%\)/));
});
