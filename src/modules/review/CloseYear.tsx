import { useEffect, useState } from 'react';
import { go } from '../../shell/router';
import { useGoals } from '../goals/store';
import { LIFE_AREAS, type LifeArea } from '../goals/types';
import { Reply } from '../keeper/Reply';
import { useKeeper } from '../keeper/store';
import { useShelf } from '../shelf/store';
import { carryItems, closeSteps, goalsFor, yearNotes, type CarryItem, type Verdict, type YearReview } from './logic';
import { useDay } from '../day/store';
import { useReview } from './store';
import type { YearClose } from './types';
import { askConfirm } from '../../shell/Confirm';

const LOOKED = (y: number) => `austin.looked.${y}`;
const looked = (y: number) => { try { return localStorage.getItem(LOOKED(y)) === '1'; } catch { return false; } };

/** Closing the year: look back, three questions and a word, the Keeper's letter, set up the next year, then seal it. */
export default function CloseYear({ year, y }: { year: number; y: YearReview }) {
  const rv = useReview();
  const shelf = useShelf();
  const goals = useGoals();
  const keeper = useKeeper();
  const day = useDay();
  useEffect(() => { void goals.load(); void keeper.load(); void day.load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const next = year + 1;
  const c: YearClose = rv.years?.[year] ?? {};
  const nextGoals = goalsFor(goals.goals, next);
  const readingGoal = shelf.goals?.[String(next)];
  const [saw, setSaw] = useState(() => looked(year));
  const carry = carryItems(day.habits, goals.goals, year, c.carry);
  const { steps, done } = closeSteps(c, { readingGoal, goals: nextGoals.length, carryLeft: carry.filter((i) => !i.verdict).length }, saw);
  const [open, setOpen] = useState(false);
  const sealed = Boolean(c.closedAt) && !open;

  const lookAt = (path: string) => { try { localStorage.setItem(LOOKED(year), '1'); } catch { /* private mode */ } setSaw(true); go(path); };

  if (sealed) {
    return (
      <section className="panel close-year sealed rise">
        <div className="cy-seal" aria-hidden><span>{String(year).slice(2)}</span></div>
        <div className="cy-sealed-copy">
          <div className="page-eyebrow">{year} · closed</div>
          <h2 className="cy-title">{c.word?.trim() ? <>Into {next}, <em>{c.word.trim()}.</em></> : <>{year} is <em>sealed.</em></>}</h2>
          {c.best?.trim() && <p className="cy-quote">“{c.best.trim()}”</p>}
          <div className="cy-row">
            {c.letter?.text && <details className="cy-letter-d"><summary>Read the Keeper’s letter</summary><div className="cy-letter"><Reply text={c.letter.text} /></div></details>}
            <button className="btn ghost sm" onClick={() => setOpen(true)}>Open it again</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="panel close-year rise">
      <header className="cy-head">
        <div>
          <div className="page-eyebrow">The turn of the year</div>
          <h2 className="cy-title">Close <em>{year}.</em></h2>
          <p className="dim">Look back once, say what it was, and set the table for {next}. It keeps here, in your backups, and on every device.</p>
        </div>
        <ol className="cy-lamps" aria-label={`${done} of ${steps.length} steps done`}>
          {steps.map((s) => <li key={s.k} className={s.done ? 'lit' : ''}><i aria-hidden /><span className="mono">{s.label}</span></li>)}
        </ol>
      </header>

      <div className="cy-step">
        <p className="cy-n mono">I · Look back</p>
        <p className="dim">The numbers are below. Then watch it as a film, and walk the Hall of Records.</p>
        <div className="cy-row">
          <button className="btn sm" onClick={() => lookAt('/film')}>▶ Watch {year} as a film</button>
          <button className="btn sm" onClick={() => lookAt('/records')}>♛ The Hall of Records</button>
        </div>
      </div>

      <div className="cy-step">
        <p className="cy-n mono">II · Three questions</p>
        <Answer label={`What was the best of ${year}?`} value={c.best} onSave={(v) => rv.patchYear(year, { best: v })} />
        <Answer label="What got in the way, or what did it cost?" value={c.hard} onSave={(v) => rv.patchYear(year, { hard: v })} />
        <Answer label="What are you grateful for?" value={c.grateful} onSave={(v) => rv.patchYear(year, { grateful: v })} />
        <Answer label={`One word to carry into ${next}`} value={c.word} onSave={(v) => rv.patchYear(year, { word: v })} short />
      </div>

      <YearLetter year={year} c={c} notes={yearNotes(y, c)} />

      <div className="cy-step">
        <p className="cy-n mono">IV · Set the table for {next}</p>
        <ReadingGoal year={next} value={readingGoal} onSave={(n) => shelf.setGoal(next, n)} />
        <NextGoals year={next} goals={nextGoals} add={(area, title) => goals.saveGoal({ area, title, horizon: '1y', by: `${next}-12-31` })} />
      </div>

      <CarryOver year={year} items={carry} />

      <div className="cy-step cy-last">
        <p className="cy-n mono">VI · Seal it</p>
        <p className="dim">{done >= steps.length - 1 ? `Everything’s in. Seal ${year} and start ${next} clean.` : `${steps.length - 1 - steps.slice(0, -1).filter((s) => s.done).length} step${steps.length - 1 - steps.slice(0, -1).filter((s) => s.done).length === 1 ? '' : 's'} left, but you can seal it whenever you’re ready, and open it again later.`}</p>
        <button className="btn primary" onClick={() => { rv.patchYear(year, { closedAt: new Date().toISOString() }); setOpen(false); }}>Seal {year}</button>
      </div>
    </section>
  );
}

const VERDICT: Record<Verdict, string> = { keep: 'Keep', change: 'Changed', drop: 'Let go' };

/** V · Keep or let go: every running habit and every goal not reached, decided one at a time. Nothing is deleted. */
function CarryOver({ year, items }: { year: number; items: CarryItem[] }) {
  const rv = useReview(); const day = useDay(); const goals = useGoals();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const next = year + 1;
  const verdicts = rv.years?.[year]?.carry ?? {};
  const mark = (key: string, v: Verdict | undefined) => {
    const out = { ...verdicts };
    if (v) out[key] = v; else delete out[key];
    rv.patchYear(year, { carry: out });
  };
  const decide = (i: CarryItem, v: Verdict) => {
    if (i.kind === 'habit') {
      day.setArchived(i.id, v === 'drop');
    } else {
      const g = goals.goals.find((x) => x.id === i.id);
      // Keep and change carry the goal into the new year; letting go leaves it in the old one, unreached and on record.
      if (g) goals.saveGoal({ ...g, by: v === 'drop' ? `${year}-12-31` : `${next}-12-31` });
    }
    mark(i.key, v);
  };
  const rename = (i: CarryItem) => {
    const t = name.trim();
    if (t) {
      if (i.kind === 'habit') { const h = day.habits.find((x) => x.id === i.id); if (h) day.saveHabit({ ...h, name: t, archived: undefined }); }
      else { const g = goals.goals.find((x) => x.id === i.id); if (g) goals.saveGoal({ ...g, title: t, by: `${next}-12-31` }); }
      mark(i.key, 'change');
    }
    setEditing(null);
  };
  const undo = (i: CarryItem) => {
    if (i.kind === 'habit' && i.verdict === 'drop') day.setArchived(i.id, false);
    if (i.kind === 'goal' && i.verdict !== 'drop') { const g = goals.goals.find((x) => x.id === i.id); if (g) goals.saveGoal({ ...g, by: `${year}-12-31` }); }
    mark(i.key, undefined);
  };
  const left = items.filter((i) => !i.verdict).length;
  return (
    <div className="cy-step">
      <p className="cy-n mono">V · Keep, change or let go</p>
      {!items.length ? <p className="dim">No habits running and no goals left open. A clean slate for {next}.</p> : (
        <>
          <p className="dim">{left ? `${left} still to decide. ` : 'All decided. '}Kept goals move to {next}; habits let go are put away, not deleted, and come back from The Day any time.</p>
          <ul className="cy-carry">
            {items.map((i) => (
              <li key={i.key} className={i.verdict ? `on v-${i.verdict}` : ''}>
                <span className="mono cy-carry-k">{i.kind === 'habit' ? 'Habit' : 'Goal'}</span>
                {editing === i.key ? (
                  <form className="cy-carry-edit" onSubmit={(e) => { e.preventDefault(); rename(i); }}>
                    <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label={`New wording for ${i.title}`} />
                    <button className="btn sm primary">Save</button>
                    <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <span className="cy-carry-t">{i.title}</span>
                    {i.verdict ? (
                      <span className="cy-carry-acts"><b className="mono">{VERDICT[i.verdict]}</b><button className="linkish" onClick={() => undo(i)}>undo</button></span>
                    ) : (
                      <span className="cy-carry-acts">
                        <button className="btn sm" onClick={() => decide(i, 'keep')}>Keep</button>
                        <button className="btn sm ghost" onClick={() => { setName(i.title); setEditing(i.key); }}>Change</button>
                        <button className="btn sm ghost" onClick={() => decide(i, 'drop')}>Let go</button>
                      </span>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** One answer, saved when you leave the box (not on every keystroke). */
function Answer({ label, value, onSave, short }: { label: string; value?: string; onSave: (v: string) => void; short?: boolean }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => { setV(value ?? ''); }, [value]);
  const save = () => { if (v !== (value ?? '')) onSave(v); };
  return (
    <label className={`field cy-q${short ? ' short' : ''}`}>
      <span>{label}</span>
      {short
        ? <input value={v} maxLength={40} onChange={(e) => setV(e.target.value)} onBlur={save} placeholder="Steady" />
        : <textarea className="ruled" rows={3} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} />}
    </label>
  );
}

function YearLetter({ year, c, notes }: { year: number; c: YearClose; notes: string }) {
  const keeper = useKeeper();
  const rv = useReview();
  const [live, setLive] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const write = async () => {
    setErr(''); setLive('');
    try {
      const text = await keeper.ask('year', { year, yearNotes: notes }, [], (soFar) => setLive(soFar));
      rv.patchYear(year, { letter: { text, at: new Date().toISOString() } });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setLive(null); }
  };
  return (
    <div className="cy-step">
      <p className="cy-n mono">III · The Keeper’s letter</p>
      {live !== null ? (
        live ? <div className="cy-letter writing"><Reply text={live} /></div> : <p className="dim">The Keeper is reading the whole year…</p>
      ) : c.letter?.text ? (
        <>
          <div className="cy-letter"><Reply text={c.letter.text} /></div>
          {keeper.enabled && <button className="btn ghost sm" onClick={async () => { if (await askConfirm('Write a new letter?\n\nThis one will be replaced.', { yes: 'Write it again' })) void write(); }}>Write it again</button>}
        </>
      ) : keeper.enabled ? (
        <>
          <p className="dim">The Keeper reads the year’s numbers and your answers above, and writes back. Answer the questions first for a better letter.</p>
          <button className="btn sm" onClick={() => void write()}>✉ Ask for the year’s letter</button>
        </>
      ) : (
        <p className="dim">The Keeper is off. <button className="cy-link" onClick={() => go('/settings')}>Turn it on in Settings</button> for a letter that closes the year.</p>
      )}
      {err && <p className="cy-err">{err}</p>}
    </div>
  );
}

function ReadingGoal({ year, value, onSave }: { year: number; value?: number; onSave: (n: number) => void }) {
  const [v, setV] = useState(value ? String(value) : '');
  useEffect(() => { setV(value ? String(value) : ''); }, [value]);
  const n = Math.round(Number(v));
  return (
    <div className="cy-goal">
      <label className="field cy-q short"><span>Books to read in {year}</span>
        <input inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => { if (n > 0 && n !== value) onSave(n); }} placeholder="24" />
      </label>
      {value ? <span className="mono faint">set · {value} books</span> : null}
    </div>
  );
}

function NextGoals({ year, goals, add }: { year: number; goals: { id: string; area: LifeArea; title: string }[]; add: (area: LifeArea, title: string) => void }) {
  const [area, setArea] = useState<LifeArea>('writing');
  const [title, setTitle] = useState('');
  const info = (a: LifeArea) => LIFE_AREAS.find((x) => x.id === a)!;
  return (
    <div className="cy-goals">
      <p className="cy-sub">Up to three goals for {year}. They go on the Seasons road, where you can break them into quarters.</p>
      {goals.length > 0 && (
        <ul>
          {goals.map((g) => <li key={g.id}><span style={{ color: info(g.area).color }} aria-hidden>{info(g.area).glyph}</span><b>{g.title}</b><span className="mono faint">{info(g.area).name}</span></li>)}
        </ul>
      )}
      {goals.length < 3 ? (
        <form className="cy-add" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { add(area, title.trim()); setTitle(''); } }}>
          <select value={area} onChange={(e) => setArea(e.target.value as LifeArea)} aria-label="Part of life">
            {LIFE_AREAS.map((a) => <option key={a.id} value={a.id}>{a.glyph} {a.name}</option>)}
          </select>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={area === 'writing' ? 'Send the first fifty queries' : 'A goal for the year'} aria-label="Goal" />
          <button className="btn sm" disabled={!title.trim()}>Add</button>
        </form>
      ) : (
        <button className="cy-link" onClick={() => go('/goals')}>Open the Seasons road →</button>
      )}
    </div>
  );
}
