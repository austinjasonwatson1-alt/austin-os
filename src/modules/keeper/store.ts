/**
 * The Keeper: an AI companion that reads the homestead and answers in a mentor's voice.
 * Off until an Anthropic API key is added in Settings. The key and the permissions live only on
 * this device (a `sys:` key, never in backups or sync); requests go straight from this browser to
 * Anthropic, carrying only the areas allowed.
 */
import { create } from 'zustand';
import type SDK from '@anthropic-ai/sdk';
import { todayISO } from '../../core/dates';
import { kvDel, kvGet, kvSet, SYS_PREFIX } from '../../core/storage';
import { useChapel } from '../chapel/store';
import { useLedger } from '../ledger/store';
import { useManuscripts } from '../manuscripts/store';
import { usePub } from '../pub/store';
import { useReview } from '../review/store';
import { useShelf } from '../shelf/store';
import { useRefs } from '../refs/store';
import { askPrompt, briefing, DEFAULT_ALLOW, fallbackRejected, keeperError, KEEPER_SYSTEM, type Allow, type Ask, type AskExtra, type KeeperData, type KeeperMore, type ChatTurn, historyFrom, keepChat } from './logic';
import { useDay } from '../day/store';
import { entryOf, habitChain, habitsFor } from '../day/logic';
import { upcomingDates } from '../areas/logic';
import { useSchedule } from '../schedule/store';
import { blocksFor, clock12, isWorkday, labelOf, liveTasks, planOf } from '../schedule/logic';
import { MOVES, upcomingInterviews, weekScore, jobClock, JOB_GOAL, PREP, hiredOf, searchSummary } from '../areas/jobLogic';
import { APPS_LIST, pipeline } from '../areas/apps';
import { mondayOf } from '../../core/dates';
import { queryReadiness } from '../pub/logic';
import { AREA_STORES } from '../areas/store';
import { areaMinutes } from '../areas/logic';
import { useFeeds } from '../feeds/store';
import { useKennel } from '../kennel/store';
import { kennelWalkMinutes } from '../kennel/logic';
import { useMoney } from '../money/store';
import { moneyBrief } from '../money/logic';

const KEY = SYS_PREFIX + 'keeper';
const NOTE = SYS_PREFIX + 'keeper.note';
/** The conversation, kept on this device only (like the key): it can hold chapter text and private questions. */
const CHAT = SYS_PREFIX + 'keeper.chat';
const MODEL = 'claude-opus-5-5';

interface Saved { apiKey: string; allow: Allow }

interface KeeperState {
  loaded: boolean;
  enabled: boolean;
  allow: Allow;
  note: { date: string; text: string } | null;
  error: string | null;
  load: () => Promise<void>;
  setKey: (apiKey: string) => Promise<void>;
  forget: () => Promise<void>;
  setAllow: (a: Allow) => Promise<void>;
  /** Ask the Keeper something. Resolves to its reply text. */
  ask: (kind: Ask, extra?: AskExtra, history?: { role: 'user' | 'assistant'; content: string }[], onText?: (soFar: string) => void) => Promise<string>;
  /** The conversation on the Keeper's page, and the reply being written (null when quiet). */
  chat: ChatTurn[];
  live: string | null;
  /** Ask in the conversation: adds the question, streams the answer in, keeps both. */
  send: (kind: Ask, you: string, extra?: AskExtra) => Promise<void>;
  /** Start a fresh conversation. */
  newChat: () => Promise<void>;
  /** Today's morning note, written once a day. */
  morning: () => Promise<void>;
}

let apiKey = '';

export const useKeeper = create<KeeperState>((set, get) => ({
  loaded: false,
  enabled: false,
  allow: DEFAULT_ALLOW,
  note: null,
  error: null,
  chat: [],
  live: null,

  async load() {
    if (get().loaded) return;
    const s = await kvGet<Saved>(KEY);
    const note = await kvGet<{ date: string; text: string }>(NOTE);
    const chat = await kvGet<ChatTurn[]>(CHAT);
    if (s?.apiKey) apiKey = s.apiKey;
    set({ loaded: true, enabled: Boolean(s?.apiKey), allow: { ...DEFAULT_ALLOW, ...(s?.allow ?? {}) }, note: note ?? null, chat: Array.isArray(chat) ? chat : [] });
  },

  async setKey(k) {
    apiKey = k.trim();
    await kvSet(KEY, { apiKey, allow: get().allow } satisfies Saved);
    set({ enabled: true, error: null });
  },

  async forget() {
    apiKey = '';
    await kvDel(KEY);
    await kvDel(NOTE);
    await kvDel(CHAT);
    set({ enabled: false, note: null, chat: [] });
  },

  async setAllow(allow) {
    set({ allow });
    if (apiKey) await kvSet(KEY, { apiKey, allow } satisfies Saved);
  },

  async ask(kind, extra = {}, history = [], onText) {
    if (!apiKey) throw new Error('The Keeper is off. Add an Anthropic API key in Settings.');
    await Promise.all([useLedger.getState().load(), useManuscripts.getState().load(), useReview.getState().load(), useShelf.getState().load(), usePub.getState().load(), useChapel.getState().load(), useRefs.getState().load()]);
    const l = useLedger.getState();
    const allow = get().allow;
    const brief = briefing({
      today: todayISO(), days: l.days, manuscripts: useManuscripts.getState().manuscripts, reviews: useReview.getState().reviews,
      books: useShelf.getState().books, pub: usePub.getState(), chapel: useChapel.getState(), scenes: useRefs.getState().scenes,
      ...(await lifeContext(allow)),
      more: await moreContext(allow),
    }, allow);
    // The SDK is only loaded when the Keeper is actually used.
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    // The persona is cached; the briefing is fresh each time, so a follow-up sees today's numbers.
    const system: SDK.TextBlockParam[] = [
      { type: 'text', text: KEEPER_SYSTEM, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: `Here is what's in the homestead right now:\n\n${brief}` },
    ];
    const messages: SDK.MessageParam[] = [...history, { role: 'user', content: askPrompt(kind, { ...extra, chapterText: get().allow.chapterText ? extra.chapterText : undefined }) }];
    const effort = kind === 'morning' ? 'medium' : 'high';
    const textOf = (content: { type: string; text?: string }[]) => content.flatMap((b) => (b.type === 'text' && b.text ? [b.text] : [])).join('\n').trim();
    try {
      let res: { stop_reason: string | null; content: { type: string; text?: string }[] };
      // Streamed, so the words appear as they're written; `onText` gets everything so far.
      let soFar = '';
      const feed = (delta: string) => { soFar += delta; onText?.(soFar); };
      try {
        // With refusal fallbacks on: a declined request is re-run on another model inside the same stream.
        const s = client.beta.messages.stream({
          model: MODEL, max_tokens: 16000, output_config: { effort },
          betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
          system, messages,
        });
        s.on('text', feed);
        res = await s.finalMessage();
      } catch (e) {
        // If this account doesn't take the fallback setting, ask again plainly rather than fail.
        if (!(e instanceof Anthropic.BadRequestError && fallbackRejected(e.message))) throw e;
        soFar = ''; onText?.('');
        const s = client.messages.stream({ model: MODEL, max_tokens: 16000, output_config: { effort }, system, messages });
        s.on('text', feed);
        res = await s.finalMessage();
      }
      if (res.stop_reason === 'refusal') throw new Error('The Keeper couldn’t answer that one.');
      const text = textOf(res.content);
      if (!text) throw new Error('The Keeper went quiet; try asking again.');
      set({ error: null });
      return text;
    } catch (e) {
      const body = e instanceof Anthropic.APIError ? (e.error as { error?: { type?: string; message?: string } } | undefined)?.error : undefined;
      const msg = e instanceof Anthropic.APIConnectionError ? keeperError(0, '', '')
        : e instanceof Anthropic.APIError ? keeperError(e.status ?? 0, body?.type ?? '', body?.message ?? e.message)
          : e instanceof Error ? e.message : String(e);
      console.error('The Keeper:', e);
      set({ error: msg });
      throw new Error(msg);
    }
  },

  async send(kind, you, extra = {}) {
    if (get().live !== null) return;
    const history = historyFrom(get().chat);
    set({ chat: [...get().chat, { who: 'you', text: you, sent: extra.question ?? you }], live: '' });
    let reply: ChatTurn;
    try {
      const text = await get().ask(kind, extra, history, (soFar) => set({ live: soFar }));
      reply = { who: 'keeper', text };
    } catch (e) {
      reply = { who: 'keeper', text: e instanceof Error ? e.message : String(e), failed: true };
    }
    const chat = [...get().chat, reply];
    set({ chat, live: null });
    await kvSet(CHAT, keepChat(chat));
  },

  async newChat() {
    if (get().live !== null) return;
    set({ chat: [] });
    await kvDel(CHAT);
  },

  async morning() {
    const today = todayISO();
    if (!get().enabled || get().note?.date === today) return;
    try {
      const text = await get().ask('morning');
      const note = { date: today, text };
      await kvSet(NOTE, note);
      set({ note });
    } catch { /* error is in state */ }
  },
}));

/** The rest of life for the briefing, loaded only for what the Keeper is allowed to read. */
async function lifeContext(allow: Allow): Promise<Partial<KeeperData>> {
  const out: Partial<KeeperData> = {};
  if (allow.life || allow.calendar) await useFeeds.getState().load();
  if (allow.life) {
    const a = AREA_STORES;
    await Promise.all([a.office.getState().load(), a.observatory.getState().load(), a.forge.getState().load(), a.hearth.getState().load(), useKennel.getState().load()]);
    const per = (days: Record<string, Record<string, number>>) => Object.fromEntries(Object.entries(days).map(([k, v]) => [k, areaMinutes(v)]));
    const k = useKennel.getState(); const f = useFeeds.getState();
    out.life = {
      work: per(a.office.getState().days), learning: per(a.observatory.getState().days), body: per(a.forge.getState().days), family: per(a.hearth.getState().days),
      walks: Object.fromEntries(k.walks.map((w) => [w.date, kennelWalkMinutes(k, w.date)])),
      steps: Object.fromEntries(Object.entries(f.days).filter(([, v]) => v.steps).map(([d, v]) => [d, v.steps!])),
      sleep: Object.fromEntries(Object.entries(f.days).filter(([, v]) => v.sleep).map(([d, v]) => [d, v.sleep!])),
    };
  }
  if (allow.calendar) out.events = useFeeds.getState().events;
  if (allow.money) {
    await useMoney.getState().load();
    const txns = useMoney.getState().txns; const today = todayISO();
    const d = new Date(`${today}T12:00:00`); d.setMonth(d.getMonth() - 1);
    const months = [today.slice(0, 7), `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`];
    out.money = months.map((ym) => moneyBrief(txns, ym));
  }
  return out;
}

/** The deeper picture: job search, the day's blocks, projects, query readiness and words. Gated by what's allowed. */
async function moreContext(allow: Allow): Promise<KeeperMore> {
  const more: KeeperMore = {};
  const today = todayISO();
  if (allow.ledger) {
    const days = useLedger.getState().days;
    const w: Record<string, number> = {};
    for (const [d, e] of Object.entries(days)) if (e.words) w[d] = e.words;
    more.words = w;
  }
  if (allow.publishing) {
    const ms = useManuscripts.getState().manuscripts[0];
    const r = queryReadiness(usePub.getState(), ms);
    more.ready = { pct: Math.round(r.score * 100), next: r.steps.filter((x) => x.got < 1).sort((a, b) => b.got - a.got)[0]?.label };
  }
  if (!allow.life) return more;
  const a = AREA_STORES;
  await Promise.all([a.office.getState().load(), a.observatory.getState().load(), useSchedule.getState().load()]);
  const office = a.office.getState();
  const mon = mondayOf(today);
  const pl = pipeline(office.items, today);
  const todays = office.days[today] ?? {};
  const hired = hiredOf(office.items);
  if (hired) {
    const sum = searchSummary(office.items, office.days, hired.date);
    more.hired = { date: hired.date, role: hired.text, days: sum.days, applications: sum.applications, interviews: sum.interviews };
  } else more.job = {
    daysLeft: jobClock(today).left, goal: JOB_GOAL,
    movesToday: MOVES.map((m) => `${m.label}: ${todays[m.k] ? 'done' : 'not yet'}`),
    week: weekScore(office.days, mon, today).map((x) => ({ k: x.k, n: x.n, target: x.target, pace: x.pace })),
    pipeline: pl.counts, sent7: pl.last7, sent30: pl.last30, responseRate: pl.responseRate,
    interviews: upcomingInterviews(office.items, today).filter((i) => i.in <= 14).map((i) => ({ text: i.text, in: i.in, prepped: i.prepped, of: PREP.length })),
  };
  void APPS_LIST;
  const sch = useSchedule.getState();
  const plan = planOf(sch, today);
  more.schedule = {
    blocks: isWorkday(sch.settings, today) ? blocksFor(sch.settings).map((b) => ({ time: clock12(b.from), label: labelOf(sch, today, b.i).text, done: plan.done.includes(b.i) })) : [],
    tasks: liveTasks(sch.weeks[mon]).map((t) => ({ text: t.text, day: t.day ? ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'][t.day] : undefined, done: Boolean(t.done) })),
  };
  await Promise.all([useDay.getState().load(), a.hearth.getState().load()]);
  const day = useDay.getState();
  const entry = entryOf(day.days, today);
  more.plan = {
    intentions: entry.intentions.map((i) => ({ area: i.area, text: i.text, state: i.state })),
    habits: habitsFor(day.habits, entry, today).map((h) => ({ name: h.name, streak: habitChain(h, day.days, today).current, done: entry.done.includes(h.id) })),
  };
  more.dates = upcomingDates(a.hearth.getState().items, today, 30);
  more.projects = a.observatory.getState().items.filter((i) => i.list === 'projects').map((i) => ({ name: i.text, kind: i.kind ?? 'project', stage: i.stage ?? 'idea' }));
  return more;
}
