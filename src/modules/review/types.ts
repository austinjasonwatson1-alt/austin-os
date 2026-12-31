/** One week's reflection, keyed by its Monday. */
export interface Review {
  worked?: string;
  didnt?: string;
  intention?: string;
  /** Did last week's intention happen? */
  keptLast?: boolean;
  sealedAt?: string;
  /** The Keeper's letter about this week, kept with it. */
  letter?: { text: string; at: string };
}

/** Closing a year: three questions, a word for the next one, the Keeper's year letter, and the seal. */
export interface YearClose {
  best?: string;
  hard?: string;
  grateful?: string;
  /** One word to carry into the next year. */
  word?: string;
  letter?: { text: string; at: string };
  closedAt?: string;
  /** What rolled into the next year: `h:<habit id>` / `g:<goal id>` → keep, change or drop. */
  carry?: Record<string, 'keep' | 'change' | 'drop'>;
  /** Last changed (ISO time), so sync keeps the newest version. */
  edited?: string;
}

export interface ReviewData {
  reviews: Record<string, Review>;
  /** Keyed by the year closed, e.g. "2026". */
  years?: Record<string, YearClose>;
}

export const DEFAULT_REVIEW: ReviewData = { reviews: {} };
