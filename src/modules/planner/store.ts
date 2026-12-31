import { create } from 'zustand';
import { useAutoBackup } from '../../core/autoBackup';
import { todayISO } from '../../core/dates';
import { kvGet, markDeleted, saveWithSnapshot, snapshotNow } from '../../core/storage';
import { approve } from './logic';
import { DEFAULT_PLANNER, type InboxItem, type PlannerData, type QuestionId, type Slot, type WeekPlan, type WeekShape } from './types';

export const KEY = 'planner.v1';

interface PlannerState extends PlannerData {
  loaded: boolean;
  load: (force?: boolean) => Promise<void>;
  /** Save an answer ("not set" is an answer too: pass an empty patch). */
  answer: (q: QuestionId, patch: Partial<WeekShape>) => void;
  setDraft: (d: WeekPlan | null) => void;
  /** Austin's yes. Nothing else ever approves a week. */
  approveDraft: () => void;
  togglePriority: (monday: string, slot: Slot) => void;
  addInbox: (text: string, slot?: Slot) => void;
  patchInbox: (id: string, p: Partial<InboxItem>) => void;
  removeInbox: (id: string) => void;
}

const stamp = () => new Date().toISOString();
const newId = () => `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const usePlanner = create<PlannerState>((set, get) => {
  const data = (): PlannerData => { const { shape, plans, draft, draftAt, inbox } = get(); return { shape, plans, draft, draftAt, inbox }; };
  // Never write before the saved copy has been read: that would replace real data with defaults.
  const put = (p: Partial<PlannerData>) => { if (!get().loaded) return; set(p); void saveWithSnapshot(KEY, data()); };
  return {
    ...DEFAULT_PLANNER,
    loaded: false,
    async load(force = false) {
      if (get().loaded && !force) return;
      const s = await kvGet<Partial<PlannerData>>(KEY);
      set({ ...DEFAULT_PLANNER, draftAt: undefined, ...(s ?? {}), shape: { ...(s?.shape ?? {}), answered: s?.shape?.answered ?? {} }, loaded: true });
    },
    answer(q, patch) { const shape = get().shape; put({ shape: { ...shape, ...patch, answered: { ...shape.answered, [q]: todayISO() }, edited: stamp() } }); },
    setDraft(d) {
      // Setting a draft aside on purpose makes the data smaller; the backup shouldn't read that as a loss.
      if (!d && get().draft) useAutoBackup.getState().expectShrink();
      put({ draft: d && { ...d, edited: stamp() }, draftAt: stamp() });
    },
    approveDraft() {
      const d = get().draft;
      if (!d || !get().loaded) return;
      // Replacing a week already agreed: keep a named way back.
      if (get().plans[d.monday]) void snapshotNow(KEY, data(), `Before replacing the week of ${d.monday}`);
      put(approve(data(), stamp()));
    },
    togglePriority(monday, slot) {
      const p = get().plans[monday], x = p?.priorities[slot];
      if (!p || !x) return;
      put({ plans: { ...get().plans, [monday]: { ...p, priorities: { ...p.priorities, [slot]: { ...x, done: !x.done } }, edited: stamp() } } });
    },
    addInbox(text, slot) { if (text.trim()) put({ inbox: [{ id: newId(), text: text.trim(), slot, added: todayISO(), edited: stamp() }, ...get().inbox] }); },
    patchInbox(id, p) { put({ inbox: get().inbox.map((i) => (i.id === id ? { ...i, ...p, edited: stamp() } : i)) }); },
    removeInbox(id) { void markDeleted(KEY, id); put({ inbox: get().inbox.filter((i) => i.id !== id) }); },
  };
});
