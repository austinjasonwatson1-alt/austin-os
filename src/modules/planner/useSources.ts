import { useEffect, useMemo } from 'react';
import { addDays } from '../../core/dates';
import { hiredOf } from '../areas/jobLogic';
import { nextOccurrence } from '../areas/logic';
import { AREA_STORES } from '../areas/store';
import { isOpen, quarterOf } from '../goals/logic';
import { useGoals } from '../goals/store';
import { useLedger } from '../ledger/store';
import { chapterNo } from '../manuscripts/logic';
import { useManuscripts } from '../manuscripts/store';
import type { Manuscript } from '../manuscripts/types';
import { usePub } from '../pub/store';
import { liveTasks } from '../schedule/logic';
import { useSchedule } from '../schedule/store';
import type { Sources } from './logic';
import { usePlanner } from './store';

/** The next chapter to work on: one being revised, else drafted, else not started. */
function nextChapter(m: Manuscript | undefined): Sources['chapter'] {
  if (!m) return null;
  for (const [status, verb] of [['revise', 'Revise'], ['draft', 'Draft'], ['idea', 'Start']] as const) {
    const c = m.chapters.find((x) => x.status === status);
    if (c) return { id: c.id, text: `${verb} chapter ${chapterNo(m.chapters, c.id)}${c.title.trim() ? `, ${c.title.trim()}` : ''}` };
  }
  return null;
}

/** Everything the draft reads, from the rooms it already lives in. Nothing here is written back. */
export function useSources(today: string): { ready: boolean; sourcesFor: (monday: string) => Sources } {
  const planner = usePlanner(), goals = useGoals(), ledger = useLedger(), pub = usePub(), ms = useManuscripts(), sched = useSchedule();
  const office = AREA_STORES.office(), hearth = AREA_STORES.hearth(), obs = AREA_STORES.observatory();
  useEffect(() => { for (const s of [planner, goals, ledger, pub, ms, sched, office, hearth, obs]) void s.load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = [planner, goals, ledger, pub, ms, sched, office, hearth, obs].every((s) => s.loaded);
  return useMemo(() => ({
    ready,
    sourcesFor: (monday) => {
      const from = today > monday ? today : monday;
      return {
        inbox: planner.inbox,
        thisWeek: liveTasks(sched.weeks[monday]).filter((t) => !t.done),
        lastWeek: liveTasks(sched.weeks[addDays(monday, -7)]).filter((t) => !t.done),
        milestones: goals.milestones.filter((m) => isOpen(m) && m.quarter === quarterOf(monday)).map((m) => ({ id: m.id, title: m.title, area: goals.goals.find((g) => g.id === m.goal)?.area ?? '' })),
        deadlines: ledger.deadlines,
        contests: pub.contests.filter((c) => c.status === 'considering' && c.deadline),
        // Once he's hired the search is over, and its interviews with it.
        interviews: hiredOf(office.items) ? [] : office.items.filter((i) => i.list === 'interviews' && i.when).map((i) => ({ id: i.id, text: i.text, when: i.when! })),
        family: hearth.items.filter((i) => i.list === 'dates' && i.when).map((i) => ({ id: i.id, text: i.text, when: nextOccurrence(i.when!, from, true) })),
        goals: goals.goals.filter((g) => !g.done && g.by),
        chapter: nextChapter(ms.manuscripts.find((m) => m.id === ms.active) ?? ms.manuscripts[0]),
        projects: obs.items.filter((i) => i.list === 'projects' && i.stage === 'building'),
        recentWriting: Array.from({ length: 14 }, (_, i) => ledger.days[addDays(today, -i)]).map((e) => (e?.writing ?? 0) + (e?.editing ?? 0)),
      };
    },
  }), [ready, today, planner.inbox, goals, ledger, pub, ms, sched, office, hearth, obs]);
}
