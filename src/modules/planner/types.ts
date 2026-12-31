/** The week: three priorities, a time for each, and everything else parked. */

export interface Span { start: string; end: string }
/** Something fixed on certain weekdays (0 = Sunday … 6 = Saturday): a meeting, or family time nothing may touch. */
export interface Fixed extends Span { id: string; name: string; days: number[] }

export type QuestionId = 'work' | 'writing' | 'family' | 'screens' | 'builds' | 'when';

/** The shape of a normal week, from the interview. Anything missing is "not set". */
export interface WeekShape {
  /** First day at a new job. Before it, the schedule's working day is used instead of `work`. */
  jobStart?: string;
  work?: Span & { days: number[] };
  meetings?: Fixed[];
  writeWeekday?: Span;
  writeWeekend?: Span;
  family?: Fixed[];
  /** 'HH:MM' when screens go off. */
  screensOff?: string;
  /** Evenings a week open for building things (0–7). */
  builds?: number;
  /** When on Sunday the week gets planned. */
  planAt?: string;
  /** The day each question was last answered, "not set" included. */
  answered: Partial<Record<QuestionId, string>>;
  edited?: string;
}

/** The three slots. There is no fourth. */
export type Slot = 'book' | 'work' | 'home';
export const SLOTS: Slot[] = ['book', 'work', 'home'];
export const SLOT_INFO: Record<Slot, { name: string; color: string; ask: string; hint: string }> = {
  book: { name: 'Book', color: '#E8A84B', ask: 'What is the one thing to move on the book this week?', hint: 'Revise chapter 7' },
  work: { name: 'Work or money', color: '#6FB3F2', ask: 'What is the one thing for work or money this week?', hint: 'Set up the new direct deposit' },
  home: { name: 'Home or family', color: '#D97BA4', ask: 'What would matter most at home this week?', hint: 'A long walk together on Saturday' },
};

/** A sitting: a day, how long, and (once it fits) when it starts. */
export interface Session { date: string; minutes: number; at?: string; /** In the protected writing time, so it costs no free time. */ writing?: boolean }

export interface Priority {
  text: string;
  /** Why it was put forward ("Due Jan 9"). */
  why?: string;
  /** Where it came from, so it can go back to Parked and an inbox item can leave the inbox. */
  ref?: string;
  /** Building something: limited to the evenings open for builds. */
  build?: boolean;
  /** The last day a sitting is any use (it's due, or it's a birthday). */
  by?: string;
  sessions: Session[];
  done?: boolean;
}

export interface Parked { ref: string; text: string; from: string; slot?: Slot; build?: boolean; by?: string }
export interface DateNote { date: string; text: string }

export interface WeekPlan {
  monday: string;
  /** The first day planned (later than Monday when the week has already begun). */
  from: string;
  priorities: Partial<Record<Slot, Priority>>;
  /** Slots nothing was found for, asked about when the draft was made (two at most). */
  asked: Slot[];
  floor: string;
  parked: Parked[];
  dates: DateNote[];
  approvedAt?: string;
  edited?: string;
}

/** Caught midweek; Sunday decides. */
export interface InboxItem { id: string; text: string; slot?: Slot; added: string; /** The Monday of the week that took it on. */ planned?: string; edited?: string }

export interface PlannerData {
  shape: WeekShape;
  /** Approved weeks, by Monday. Weeks gone by are the past weeks. */
  plans: Record<string, WeekPlan>;
  draft: WeekPlan | null;
  /** When the draft was last changed or cleared, so sync knows which device is ahead. */
  draftAt?: string;
  inbox: InboxItem[];
}

export const DEFAULT_PLANNER: PlannerData = { shape: { answered: {} }, plans: {}, draft: null, inbox: [] };
