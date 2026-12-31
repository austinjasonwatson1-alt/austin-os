import { describe, expect, it } from 'vitest';
import { batchSizes, differences, gaps, materials, readDesk, requirementsReport, sample, sharedAgencies, toAgentsFile } from './desk.mjs';

// Invented agents only: this repo is public.
const agent = (id, more = {}) => ({ id, name: `Agent ${id}`, agency: `Agency ${id}`, tier: 'B', avail: 'open', wants: 'x', track: 'agency', trackNote: '', src: [['Page', 'https://example.com']], tags: [], batch: 1, ...more });
const DESK = {
  verified: '2026-01-02', batchCount: 2,
  agents: [
    agent('a', { sample: 'p10', syn: 'yes', extras: ['bio'], how: 'Email', addr: 'a@example.com', response: '12 weeks', respDays: 84, ai: 'None allowed.' }),
    agent('b', { agency: 'Shared', avail: 'check' }),
    agent('c', { agency: 'Shared', batch: 2, how: 'QueryManager', response: 'Not stated.', extras: ['comps'] }),
    agent('d', { batch: null, sample: 'p20', syn: 'request' }),
  ],
};
const page = (json) => `<p>hi</p><script id="desk-data" type="application/json">${json}</script><script>1</script>`;
const file = () => structuredClone(toAgentsFile(DESK, {}));

describe('reading the desk', () => {
  it('finds the one data block', () => expect(readDesk(page(JSON.stringify(DESK)))).toEqual(DESK));
  it('stops when the block is missing, doubled or empty', () => {
    expect(() => readDesk('<p>no</p>')).toThrow(/found 0/);
    expect(() => readDesk(page('{}') + page('{}'))).toThrow(/found 2/);
    expect(() => readDesk(page('{"agents":[]}'))).toThrow(/no agents/);
  });
});

describe('import', () => {
  it('matches the desk and dates every agent', () => {
    expect(differences(DESK, file())).toEqual([]);
    expect(file().agents.every((a) => a.checked === '2026-01-02')).toBe(true);
  });
  it('notices a changed, dropped, added or repeated agent', () => {
    const changed = file(); changed.agents[0].sample = 'p5'; delete changed.agents[1].avail;
    expect(differences(DESK, changed)).toEqual(['a: "sample" differs', 'b: "avail" differs']);
    const dropped = file(); dropped.agents.pop();
    expect(differences(DESK, dropped)).toContain('d: missing from agents.json');
    const added = file(); added.agents.push(agent('z'));
    expect(differences(DESK, added)).toContain('z: not on the desk');
    const twice = file(); twice.agents[3] = twice.agents[0];
    expect(differences(DESK, twice)).toContain('agents.json repeats an agent id');
  });
});

describe('requirements', () => {
  const [a, b, c, d] = DESK.agents;
  it('says what to send, and what only goes on request', () => {
    expect(materials(a)).toBe('letter + first 10 pages + synopsis + bio');
    expect(materials(b)).toBeNull();
    expect(materials(d)).toBe('letter only (on request: first 20 pages + synopsis)');
  });
  it('lists only the facts that are missing', () => {
    expect(gaps(a)).toEqual([]);
    expect(gaps(b)).toEqual(['materials', 'how to send', 'reply time', 'AI policy', 'open or closed']);
    expect(gaps(c)).toEqual(['sample pages', 'address or form link', 'reply time', 'AI policy']);
  });
  it('counts them in the report', () => expect(requirementsReport(file())).toContain('3 of 4 agents have materials listed; 1 don’t.'));
});

describe('batches', () => {
  it('counts each batch, unbatched last', () => expect(batchSizes(file())).toEqual([[1, 2], [2, 1], [null, 1]]));
  it('flags two agents of one agency only when they share a batch', () => {
    expect(sharedAgencies(file())).toMatchObject([{ agency: 'Shared', sameBatch: false }]);
    const f = file(); f.agents[2].batch = 1;
    expect(sharedAgencies(f)[0].sameBatch).toBe(true);
  });
});

it('samples without repeats', () => {
  expect(sample([1, 2, 3], 5, () => 0)).toEqual([1, 2, 3]);
  expect(sample([1, 2, 3], 2, (m) => m - 1)).toEqual([3, 2]);
});
