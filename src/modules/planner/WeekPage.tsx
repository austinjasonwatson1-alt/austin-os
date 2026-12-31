import { useEffect, useState, type CSSProperties } from 'react';
import { mondayOf, parseISO } from '../../core/dates';
import { askConfirm } from '../../shell/Confirm';
import { rise } from '../../shell/lamp';
import { Lantern, useNow } from '../day/parts';
import { fmtMins } from '../ledger/logic';
import { useSchedule } from '../schedule/store';
import { answerLine, askHoursAgain, clearPriority, clock, cutToFit, dayLines, draftWeek, fitCheck, guessSlot, hasRoom, isLight, nextQuestion, openInbox, PARKED_SHOWN, pastWeeks, setMinutes, setPriority, toggleSession, weekDates, weekRoom, weekToPlan, type Fit } from './logic';
import { Interview, ShapePanel } from './Interview';
import { usePlanner } from './store';
import { SLOT_INFO, SLOTS, type InboxItem, type Parked, type QuestionId, type Slot, type WeekPlan } from './types';
import { useSources } from './useSources';
import '../../styles/cabin.css';
import '../../styles/shelf.css';
import '../../styles/planner.css';

const md = (d: string) => parseISO(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const wd = (d: string, long = false) => parseISO(d).toLocaleDateString(undefined, { weekday: long ? 'long' : 'short' });
const tint = (s: Slot) => ({ '--sc': SLOT_INFO[s].color } as CSSProperties);

export default function WeekPage() {
  const s = usePlanner();
  const desk = useSchedule((x) => x.settings);
  const { today } = useNow();
  const { ready, sourcesFor } = useSources(today);
  const [editing, setEditing] = useState<QuestionId | null>(null);
  // Bring the question into view when it's opened from the list further down.
  useEffect(() => { if (editing) window.scrollTo({ top: 0, behavior: 'instant' }); }, [editing]);

  const q = nextQuestion(s.shape);
  const monday = mondayOf(today);
  const target = weekToPlan(today, s.plans);
  const current = s.plans[monday];
  const shown = s.draft ?? s.plans[target] ?? current;
  const make = () => s.setDraft(draftWeek({ src: sourcesFor(target), shape: s.shape, desk, today, monday: target }));
  const again = async () => { if (await askConfirm('Draft this week again?\n\nThe changes you made to the draft are replaced. Your inbox and lists stay as they are.', { yes: 'Draft it again' })) make(); };

  return (
    <div className="home pw">
      <section className="hero pw-hero rise" style={rise(0)}>
        <div className="hero-copy">
          <div className="page-eyebrow">The Homestead · The week</div>
          <h1 className="hero-title">Three things,{' '}<br /><em>and room.</em></h1>
          <p className="hero-line">One for the book, one for work, one for home. The rest can wait.</p>
        </div>
        <div className="pw-lamps" aria-hidden>
          {SLOTS.map((x) => <span key={x} style={tint(x)}><Lantern lit={Boolean(shown?.priorities[x])} color={SLOT_INFO[x].color} size={46} /></span>)}
        </div>
      </section>

      {!ready ? null : editing ? <Interview key={editing} q={editing} single onDone={() => setEditing(null)} />
        : q ? <Interview key={q} q={q} onDone={() => undefined} /> : <>
          {askHoursAgain(s.shape, today) && (
            <section className="panel pw-again rise" style={rise(1)}>
              <p>You’ve had a full week at the new job. Are these still your hours?<br /><b>{answerLine(s.shape, 'work')}</b></p>
              <div className="pw-acts"><button className="btn primary sm" onClick={() => s.answer('work', {})}>Still right</button><button className="btn sm" onClick={() => setEditing('work')}>Change them</button></div>
            </section>
          )}
          {s.draft ? <Draft draft={s.draft} recent={sourcesFor(s.draft.monday).recentWriting} onAgain={() => void again()} />
            : !s.plans[target] && (
              <section className="panel pw-start rise" style={rise(1)}>
                <h2 className="pw-q">The week of {md(target)}</h2>
                <p className="dim">A short plan, made from what’s already in your rooms. Nothing is settled until you say yes.</p>
                <button className="btn primary" onClick={make}>Draft the week</button>
              </section>
            )}
          {[...new Set([monday, target])].map((m) => s.plans[m] && s.draft?.monday !== m && <Plan key={m} plan={s.plans[m]} now={m === monday} today={today} />)}
        </>}

      <div className="pw-grid">
        <Inbox items={openInbox(s.inbox)} />
        {!q && !editing && ready && <ShapePanel onEdit={setEditing} />}
      </div>
      <Past plans={pastWeeks(s.plans, today)} />
    </div>
  );
}

/* ---------------- the draft ---------------- */

function Draft({ draft: p, recent, onAgain }: { draft: WeekPlan; recent: number[]; onAgain: () => void }) {
  const { shape, setDraft, approveDraft, plans } = usePlanner();
  const desk = useSchedule((x) => x.settings);
  const ctx = { shape, desk, recent };
  const fit = fitCheck(p, shape, desk);
  const room = hasRoom(weekRoom(shape, desk, p.monday, p.from));
  const put = (slot: Slot, k: { text: string; ref?: string; why?: string; build?: boolean; by?: string }) => setDraft(setPriority(p, slot, k, ctx));
  const loose = p.parked.filter((k) => !k.slot);
  return (
    <section className="pw-draft" aria-label={`Draft for the week of ${md(p.monday)}`}>
      <div className="pw-head rise" style={rise(1)}>
        <h2 className="pw-q">The week of {md(p.monday)}</h2><span className="pw-tag mono">Draft</span>
      </div>
      {!room && <p className="pw-say rise" style={rise(1)}>There’s no free time to plan in this week. Here is the smallest version that still counts as a good one.</p>}
      {room && isLight(shape, p.monday) && <p className="pw-say rise" style={rise(1)}>The new job starts this week, so this is a light one.</p>}
      <div className="pw-three">
        {SLOTS.map((slot, i) => (
          <article key={slot} className={p.priorities[slot] ? 'pw-card rise' : 'pw-card open rise'} style={{ ...tint(slot), ...rise(i + 2) }}>
            <header><span className="pw-n" aria-hidden>{i + 1}</span><span className="mono">{SLOT_INFO[slot].name}</span></header>
            {p.priorities[slot] ? <Chosen slot={slot} p={p} ctx={ctx} fit={fit} />
              : <Blank slot={slot} asked={p.asked.includes(slot)} loose={p.asked.includes(slot) ? loose.slice(0, 3) : []} onPick={(k) => put(slot, k)} />}
          </article>
        ))}
      </div>
      <When p={p} fit={fit} />
      <div className={fit.ok ? 'pw-fit' : 'pw-fit over'} role="status">
        {fit.ok ? <p>{fit.planned === 0 ? 'Nothing planned in your free time.' : `${fmtMins(fit.planned)} planned of ${fmtMins(fit.free)} free. It fits.`}</p>
          : <><div>{fit.problems.map((x) => <p key={x}>{x}</p>)}</div><button className="btn sm" onClick={() => setDraft(cutToFit(p, shape, desk))}>Cut it to fit</button></>}
      </div>
      <div className="pw-grid">
        <section className="panel pw-floor">
          <p className="panel-t">If the week falls apart</p>
          <FloorField key={p.floor} value={p.floor} onSave={(floor) => setDraft({ ...p, floor })} />
          <p className="faint pw-small">Do this one thing and it was still a good week.</p>
          <Dates p={p} />
        </section>
        <ParkedPanel p={p} onUse={put} />
      </div>
      <div className="pw-acts pw-final">
        <button className="btn primary" disabled={!fit.ok || !SLOTS.some((x) => p.priorities[x])} onClick={approveDraft}>Yes, this is the week</button>
        <button className="btn" onClick={onAgain}>Draft it again</button>
        <button className="btn ghost" onClick={() => setDraft(null)}>{plans[p.monday] ? 'Keep the plan I had' : 'Not now'}</button>
      </div>
    </section>
  );
}

function FloorField({ value, onSave }: { value: string; onSave: (s: string) => void }) {
  const [v, setV] = useState(value);
  return <textarea className="pw-text" rows={2} maxLength={120} value={v} aria-label="The one thing that still counts as a good week" onChange={(e) => setV(e.target.value.replace(/\n/g, ' '))} onBlur={() => { if (v.trim() && v.trim() !== value) onSave(v.trim()); else setV(value); }} />;
}

function Chosen({ slot, p, ctx, fit }: { slot: Slot; p: WeekPlan; ctx: { shape: ReturnType<typeof usePlanner.getState>['shape']; desk: ReturnType<typeof useSchedule.getState>['settings']; recent: number[] }; fit: Fit }) {
  const setDraft = usePlanner((s) => s.setDraft);
  const x = p.priorities[slot]!;
  const [v, setV] = useState(x.text);
  useEffect(() => setV(x.text), [x.text]);
  const loose = x.sessions.filter((s) => !s.writing);
  const save = () => { const t = v.trim(); if (!t) setV(x.text); else if (t !== x.text) setDraft({ ...p, priorities: { ...p.priorities, [slot]: { ...x, text: t } } }); };
  return (
    <>
      <textarea className="pw-text big" rows={2} maxLength={90} value={v} aria-label={SLOT_INFO[slot].name} onChange={(e) => setV(e.target.value.replace(/\n/g, ' '))} onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
      {x.why && <p className="pw-why">{x.why}</p>}
      <div className="pw-pick" role="group" aria-label={`Days for ${SLOT_INFO[slot].name}`}>
        {weekDates(p.monday).filter((d) => d >= p.from).map((d) => {
          const on = x.sessions.some((s) => s.date === d);
          return <button key={d} className={`${on ? 'on' : ''}${on && !fit.days.find((f) => f.date === d)?.ok ? ' over' : ''}`} aria-pressed={on} aria-label={wd(d, true)} onClick={() => setDraft(toggleSession(p, slot, d, ctx.shape, ctx.desk, ctx.recent))}>{wd(d).slice(0, 2)}</button>;
        })}
      </div>
      {loose.length > 0 ? (
        <div className="pw-len" role="radiogroup" aria-label="How long each time">
          {[...new Set([30, 45, 60, 90, loose[0].minutes])].sort((a, b) => a - b).map((n) => <button key={n} role="radio" aria-checked={loose[0].minutes === n} className={loose[0].minutes === n ? 'on' : ''} onClick={() => setDraft(setMinutes(p, slot, n, ctx.shape, ctx.desk))}>{n}m</button>)}
        </div>
      ) : <p className="pw-why">{x.sessions.length ? 'In your writing time.' : 'No set time.'}</p>}
      <button className="linkish pw-park" onClick={() => setDraft(clearPriority(p, slot))}>Park it</button>
    </>
  );
}

function Blank({ slot, asked, loose, onPick }: { slot: Slot; asked: boolean; loose: Parked[]; onPick: (k: { text: string; ref?: string; build?: boolean; by?: string }) => void }) {
  const [open, setOpen] = useState(asked);
  const [v, setV] = useState('');
  if (!open) return <div className="pw-left"><p>Left open. That’s fine.</p><button className="linkish" onClick={() => setOpen(true)}>Add one</button></div>;
  return (
    <form className="pw-blank" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onPick({ text: v }); }}>
      <label htmlFor={`pw-${slot}`}>{SLOT_INFO[slot].ask}</label>
      <input id={`pw-${slot}`} value={v} maxLength={90} placeholder={SLOT_INFO[slot].hint} onChange={(e) => setV(e.target.value)} />
      {loose.length > 0 && <div className="pw-loose">{loose.map((k) => <button key={k.ref} type="button" className="gchip" onClick={() => onPick(k)}>{k.text}</button>)}</div>}
      <div className="pw-acts"><button className="btn sm" disabled={!v.trim()}>Use this</button><button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>Leave it open</button></div>
    </form>
  );
}

/** A line per day: what's on it, and how much of its free time that takes. */
function When({ p, fit }: { p: WeekPlan; fit?: Fit }) {
  return (
    <ol className="pw-when" aria-label="When">
      {dayLines(p).map((d) => {
        const f = fit?.days.find((x) => x.date === d.date);
        return (
          <li key={d.date} className={`${d.items.length ? '' : 'open'}${f && !f.ok ? ' over' : ''}`}>
            <span className="pw-d"><i className="mono">{wd(d.date)}</i><b>{parseISO(d.date).getDate()}</b></span>
            <span className="pw-its">
              {d.items.length ? d.items.map((x, i) => <span key={i} className="pw-it" style={tint(x.slot)}><b>{SLOT_INFO[x.slot].name.split(' ')[0]}</b> {x.at ? clock(x.at) : 'no gap'}<i> · {x.minutes}m</i></span>) : <span className="pw-open"><span aria-hidden>☾ </span>Open</span>}
            </span>
            {f && <span className="pw-bar" role="img" aria-label={`${f.planned} of ${f.free} free minutes planned, ${f.cap} at most`}><span style={{ width: `${f.free ? Math.min(100, (f.planned / f.free) * 100) : 0}%` }} /><i style={{ left: `${f.free ? (f.cap / f.free) * 100 : 0}%` }} /></span>}
          </li>
        );
      })}
    </ol>
  );
}

function ParkedPanel({ p, onUse }: { p: WeekPlan; onUse: (slot: Slot, k: Parked) => void }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = all ? p.parked : p.parked.slice(0, PARKED_SHOWN);
  return (
    <section className="panel">
      <div className="panel-h"><p className="panel-t">Parked</p>{p.parked.length > 0 && <span className="mono faint">{p.parked.length}</span>}</div>
      {p.parked.length === 0 ? <p className="dim pw-small">Nothing left out.</p> : <p className="faint pw-small">Left out on purpose. Tap one to swap it in.</p>}
      <ul className="pw-parked">
        {list.map((k) => (
          <li key={k.ref} style={k.slot ? tint(k.slot) : undefined}>
            <button className="pw-pk" aria-expanded={open === k.ref} onClick={() => setOpen(open === k.ref ? null : k.ref)}><i aria-hidden /><span>{k.text}</span><em className="mono">{k.from}</em></button>
            {open === k.ref && <div className="pw-swap"><span>Use it for</span>{SLOTS.map((x) => <button key={x} className="gchip" onClick={() => { setOpen(null); onUse(x, k); }}>{SLOT_INFO[x].name}</button>)}</div>}
          </li>
        ))}
      </ul>
      {p.parked.length > PARKED_SHOWN && <button className="linkish" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${p.parked.length - PARKED_SHOWN} more`}</button>}
    </section>
  );
}

function Dates({ p }: { p: WeekPlan }) {
  if (!p.dates.length) return null;
  return (
    <div className="pw-dates">
      <p className="panel-t">Dates in the next 21 days</p>
      <ul>{p.dates.map((d) => <li key={`${d.date}${d.text}`}><span className="mono">{md(d.date)}</span>{d.text}</li>)}</ul>
    </div>
  );
}

/* ---------------- an agreed week ---------------- */

function Plan({ plan: p, now, today }: { plan: WeekPlan; now: boolean; today: string }) {
  const { togglePriority, setDraft } = usePlanner();
  return (
    <section className="pw-plan rise" style={rise(2)} aria-label={`The week of ${md(p.monday)}`}>
      <div className="pw-head">
        <h2 className="pw-q">{now ? 'This week' : `The week of ${md(p.monday)}`}</h2>
        <button className="btn ghost sm" onClick={() => setDraft({ ...p, approvedAt: undefined })}>Change it</button>
      </div>
      <div className="pw-three">
        {SLOTS.map((slot, i) => {
          const x = p.priorities[slot];
          return (
            <article key={slot} className={`pw-card${x ? '' : ' open'}${x?.done ? ' done' : ''}`} style={tint(slot)}>
              <header><span className="pw-n" aria-hidden>{i + 1}</span><span className="mono">{SLOT_INFO[slot].name}</span></header>
              {x ? <button className="pw-tick" aria-pressed={Boolean(x.done)} disabled={p.monday > today} onClick={() => togglePriority(p.monday, slot)}><Lantern lit={Boolean(x.done)} color={SLOT_INFO[slot].color} size={26} /><span>{x.text}</span></button> : <p className="pw-left">Left open.</p>}
            </article>
          );
        })}
      </div>
      <When p={p} />
      <div className="pw-grid">
        <section className="panel pw-floor"><p className="panel-t">If the week falls apart</p><p className="pw-floor-t">{p.floor}</p></section>
        {p.dates.length > 0 && <section className="panel"><Dates p={p} /></section>}
      </div>
    </section>
  );
}

/* ---------------- the inbox, and past weeks ---------------- */

const INBOX_SHOWN = 6;
const NEXT_SLOT: (Slot | undefined)[] = ['book', 'work', 'home', undefined];

function Inbox({ items }: { items: InboxItem[] }) {
  const { addInbox, patchInbox, removeInbox } = usePlanner();
  const [v, setV] = useState('');
  const [all, setAll] = useState(false);
  return (
    <section className="panel pw-inbox">
      <div className="panel-h"><p className="panel-t">Inbox</p>{items.length > 0 && <span className="mono faint">{items.length}</span>}</div>
      <form className="pw-add" onSubmit={(e) => { e.preventDefault(); addInbox(v, guessSlot(v)); setV(''); }}>
        <input value={v} maxLength={140} onChange={(e) => setV(e.target.value)} placeholder="Something for later" aria-label="Add to the inbox" />
        <button className="btn sm" disabled={!v.trim()}>Keep it</button>
      </form>
      {items.length === 0 ? <p className="dim pw-small">Put things here as they come up. Sunday decides.</p> : (
        <ul className="pw-in">
          {(all ? items : items.slice(0, INBOX_SHOWN)).map((i) => (
            <li key={i.id} style={i.slot ? tint(i.slot) : undefined}>
              <span>{i.text}</span>
              <button className="pw-sl" aria-label={`${i.text}: ${i.slot ? SLOT_INFO[i.slot].name : 'unsorted'}. Change`} onClick={() => patchInbox(i.id, { slot: NEXT_SLOT[(NEXT_SLOT.indexOf(i.slot) + 1) % NEXT_SLOT.length] })}>{i.slot ? SLOT_INFO[i.slot].name.split(' ')[0] : 'Unsorted'}</button>
              <button className="pw-x" aria-label={`Remove ${i.text}`} onClick={() => removeInbox(i.id)}>×</button>
            </li>
          ))}
        </ul>
      )}
      {items.length > INBOX_SHOWN && <button className="linkish" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${items.length - INBOX_SHOWN} more`}</button>}
    </section>
  );
}

function Past({ plans }: { plans: WeekPlan[] }) {
  if (!plans.length) return null;
  return (
    <details className="pw-past">
      <summary>Past weeks</summary>
      <ul>{plans.map((p) => (
        <li key={p.monday}><span className="mono">{md(p.monday)}</span><span>{SLOTS.filter((x) => p.priorities[x]).map((x) => <span key={x} className="pw-pp" style={tint(x)}><i aria-hidden>{p.priorities[x]!.done ? '●' : '○'}</i>{p.priorities[x]!.text}</span>)}</span></li>
      ))}</ul>
    </details>
  );
}
