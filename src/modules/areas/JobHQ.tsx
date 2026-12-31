import { useState, type CSSProperties, type ReactNode } from 'react';
import { addDays, mondayOf, todayISO } from '../../core/dates';
import { embers } from '../../shell/fx';
import { rise } from '../../shell/lamp';
import { AREA_STORES } from './store';
import { COUNTED_LABEL, hiredOf, jobClock, MOVES, searchSummary, PREP, upcomingInterviews, weekMoves, weekScore, WEEK_TARGETS, type Counted } from './jobLogic';
import type { AreaItem } from './types';
import { AppsPipeline } from './AppsPipeline';
import { askConfirm } from '../../shell/Confirm';

/** Job Search HQ, the Office's hero side: how many days are left to the March 1 goal. */
export function JobCountdown() {
  const a = AREA_STORES.office();
  const c = jobClock(todayISO());
  const hired = hiredOf(a.items);
  if (hired) {
    return (
      <div className="jq-clock hired">
        <span className="big">Hired.</span>
        <span className="mono">{hired.text || 'The search is over'}</span>
        <span className="mono faint">since {longDate(hired.date)}</span>
      </div>
    );
  }
  return (
    <div className={c.left <= 30 ? 'jq-clock urgent' : 'jq-clock'} style={{ '--used': c.used } as CSSProperties}>
      <span className="big">{Math.max(0, c.left)}</span>
      <span className="mono">{c.left > 0 ? 'days to March 1' : c.left === 0 ? 'goal day' : 'past the goal'}</span>
      <span className="jq-bar" aria-hidden><i /></span>
      <span className="mono faint">{Math.round(c.used * 100)}% of the runway used · since Oct 12</span>
    </div>
  );
}

const TABS = [['today', 'Today'], ['pipeline', 'Pipeline'], ['interviews', 'Interviews'], ['notes', 'Notes']] as const;
type Tab = (typeof TABS)[number][0];
const TAB_KEY = 'austin.officeTab';

/**
 * Job Search HQ: the doors to the Application Ledger and Recruiter Desk, then one tab at a time:
 * Today (the four moves and the week's scoreboard), Pipeline, Interviews and Notes. The last tab opened is remembered on this device.
 */
export function JobHQ({ notes }: { notes: ReactNode }) {
  const a = AREA_STORES.office();
  const hired = hiredOf(a.items);
  if (hired) return <HiredDesk hired={hired} notes={notes} />;
  return <Search notes={notes} />;
}

const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

/** After the offer: the search sealed as a win, then a quiet desk for wins and notes. The search itself stays, read-only. */
function HiredDesk({ hired, notes }: { hired: { date: string; text: string }; notes: ReactNode }) {
  const a = AREA_STORES.office();
  const [tab, setTab] = useState<'notes' | 'search'>('notes');
  const sum = searchSummary(a.items, a.days, hired.date);
  const undo = async () => {
    if (!(await askConfirm('Reopen the job search?\n\nThe countdown and the four daily moves come back. Nothing from the search was deleted.', { yes: 'Reopen it' }))) return;
    for (const i of a.items.filter((x) => x.list === 'hired')) a.removeItem(i.id);
  };
  const n = (k: number, one: string, many: string): [number, string] => [k, k === 1 ? one : many];
  const stats = [n(sum.days, 'day searching', 'days searching'), n(sum.applications, 'application', 'applications'), n(sum.interviews, 'interview', 'interviews'), n(sum.followups, 'follow-up', 'follow-ups'), n(sum.referrals, 'referral ask', 'referral asks')];
  return (
    <div className="jq-wrap rise" style={rise(1)}>
      <section className="panel jq-hired">
        <div className="jq-seal" aria-hidden><span>✓</span></div>
        <div className="jq-hired-copy">
          <p className="panel-t">The search, won</p>
          <h2 className="jq-hired-t">{hired.text || 'You got the job.'}</h2>
          <p className="dim">Said yes on {longDate(hired.date)}. Every application, follow-up and interview is kept below. The Office is a quiet desk now: wins and notes from the work, and none of it counts as writing time.</p>
          <div className="jq-hired-stats">
            {stats.filter(([n]) => n > 0).map(([n, l]) => <span key={l}><b>{n.toLocaleString('en-US')}</b><span className="mono">{l}</span></span>)}
          </div>
        </div>
      </section>
      <div className="jq-tabs" role="tablist" aria-label="The Office">
        <button role="tab" aria-selected={tab === 'notes'} className={tab === 'notes' ? 'jq-tab on' : 'jq-tab'} onClick={() => setTab('notes')}>Wins &amp; notes</button>
        <button role="tab" aria-selected={tab === 'search'} className={tab === 'search' ? 'jq-tab on' : 'jq-tab'} onClick={() => setTab('search')}>The search, kept</button>
      </div>
      {tab === 'notes' && notes}
      {tab === 'search' && (
        <>
          {/* Read-only: the record of how it was won, not a to-do list. */}
          <fieldset className="jq-kept" disabled>
            <AppsPipeline />
            <section className="panel jq"><Interviews items={a.items} today={hired.date} /></section>
          </fieldset>
          <button className="linkish jq-reopen" onClick={() => void undo()}>Reopen the job search</button>
        </>
      )}
    </div>
  );
}

/** While searching: one tap seals it when the offer comes. */
function GotTheJob() {
  const a = AREA_STORES.office();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('');
  const [date, setDate] = useState(todayISO());
  if (!open) return <button className="btn jq-gotit" onClick={() => setOpen(true)}><span aria-hidden>✦</span> I got the job</button>;
  return (
    <form className="jq-gotit-form" onSubmit={(e) => { e.preventDefault(); embers(e.currentTarget, 30); a.addItem('hired', role.trim(), { date }); }}>
      <label className="field"><span>The job (optional)</span><input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Product manager" maxLength={80} /></label>
      <label className="field"><span>The day you said yes</span><input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value || todayISO())} /></label>
      <div className="jq-gotit-acts"><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Not yet</button><button className="btn primary">Seal the search</button></div>
    </form>
  );
}

function Search({ notes }: { notes: ReactNode }) {
  const a = AREA_STORES.office();
  const today = todayISO();
  const [tab, setTab] = useState<Tab>(() => { try { const v = localStorage.getItem(TAB_KEY); return TABS.some((t) => t[0] === v) ? (v as Tab) : 'today'; } catch { return 'today'; } });
  const pick = (t: Tab) => { setTab(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* a per-device nicety */ } };
  const doors = a.items.filter((i) => i.list === 'doors');
  const ledger = doors.find((d) => d.kind === 'ledger');
  const desk = doors.find((d) => d.kind === 'desk');
  const ahead = upcomingInterviews(a.items, today);
  const counts: Partial<Record<Tab, number>> = {
    pipeline: a.items.filter((i) => i.list === 'apps').length,
    interviews: ahead.length,
    notes: a.items.filter((i) => i.list === 'wins' || i.list === 'notes').length,
  };
  const linked = Boolean(ledger?.link && desk?.link);

  return (
    <div className="jq-wrap rise" style={rise(1)}>
      <div className={linked ? 'jq-doors slim' : 'jq-doors'}>
        <Door kind="ledger" label="Application Ledger" sub="Every application, follow-up and referral" glyph="▤" door={ledger} slim={linked} />
        <Door kind="desk" label="Recruiter Desk" sub="Today's shortlist, follow-ups and interview prep, from your recruiter at 6:47 each weekday" glyph="✉" door={desk} slim={linked} />
      </div>
      <div className="jq-tabs" role="tablist" aria-label="Job search">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'jq-tab on' : 'jq-tab'} onClick={() => pick(k)}>
            {label}{counts[k] ? <b className="mono">{counts[k]}</b> : null}
          </button>
        ))}
      </div>
      {tab === 'today' && <TodayTab today={today} next={ahead[0] ? { text: ahead[0].text, in: ahead[0].in, prepped: ahead[0].prepped } : null} go={() => pick('interviews')} />}
      {tab === 'today' && <GotTheJob />}
      {tab === 'pipeline' && <AppsPipeline />}
      {tab === 'interviews' && <section className="panel jq"><Interviews items={a.items} today={today} /></section>}
      {tab === 'notes' && notes}
    </div>
  );
}

/** The four moves for today, the week at a glance, and the scoreboard against the weekly targets. */
function TodayTab({ today, next, go }: { today: string; next: { text: string; in: number; prepped: number } | null; go: () => void }) {
  const a = AREA_STORES.office();
  const day = a.days[today] ?? {};
  const week = weekMoves(a.days, mondayOf(today), today);
  const toggle = (k: string, el: HTMLElement) => { const on = !day[k]; if (on) embers(el, 10); a.setMinutes(today, k, on ? 1 : 0); };
  const bump = (k: string, by: number) => a.setMinutes(today, k, Math.max(0, (day[k] ?? 0) + by));
  const score = weekScore(a.days, mondayOf(today), today);
  return (
    <section className="panel jq-today">
      {next && next.in <= 7 && (
        <button className="jq-next" onClick={go}>
          <b>{next.in === 0 ? 'Today' : next.in === 1 ? 'Tomorrow' : `In ${next.in} days`}</b><span>{next.text}</span><span className="mono">{next.prepped} of {PREP.length} prepped →</span>
        </button>
      )}
      <div className="jq-moves">
        <div className="panel-h"><p className="panel-t">Today's four moves</p><span className="mono faint">{MOVES.filter((m) => day[m.k]).length} of 4</span></div>
        <ul>
          {MOVES.map((m) => (
            <li key={m.k} className="jq-moverow">
              <button className={day[m.k] ? 'jq-move on' : 'jq-move'} aria-pressed={Boolean(day[m.k])} onClick={(e) => toggle(m.k, e.currentTarget)}>
                <span className="jq-tick" aria-hidden>{day[m.k] ? '✓' : ''}</span>
                <span><b>{m.label}</b><span className="dim">{m.hint}</span></span>
              </button>
              {m.k in WEEK_TARGETS && (day[m.k] ?? 0) > 0 && (
                <span className="jq-count" aria-label={`${day[m.k]} today`}>
                  <button aria-label={`One fewer ${m.k}`} onClick={() => bump(m.k, -1)}>−</button>
                  <b className="mono">×{day[m.k]}</b>
                  <button aria-label={`One more ${m.k}`} onClick={(e) => { embers(e.currentTarget, 6); bump(m.k, 1); }}>+</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="jq-weekcol">
        <div className="jq-week">
          {week.days.map((d) => (
            <span key={d.date} className={`jq-d${d.date === today ? ' today' : ''}${d.date > today ? ' future' : ''}`} title={`${d.date}: ${d.n} of 4`}>
              <i style={{ height: `${(d.n / 4) * 100}%` }} /><span className="mono">{'MTWTFSS'[week.days.indexOf(d)]}</span>
            </span>
          ))}
        </div>
        <div className="jq-score" aria-label="This week's scoreboard">
          {score.map((x) => (
            <div key={x.k} className={`jq-sc p-${x.pace}`}>
              <span className="mono jq-sc-k">{COUNTED_LABEL[x.k as Counted]}</span>
              <span className="jq-sc-n"><b>{x.n}</b><span className="mono faint">/ {x.target}</span></span>
              <span className="jq-sc-bar" aria-hidden><i style={{ width: `${Math.min(1, x.n / x.target) * 100}%` }} /></span>
              <span className="mono jq-sc-p">{x.pace === 'ahead' ? 'Ahead' : x.pace === 'on' ? 'On pace' : 'Behind'}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Interviews ahead: the next one counts down with its prep checklist; the rest wait in line. */
function Interviews({ items, today }: { items: AreaItem[]; today: string }) {
  const a = AREA_STORES.office();
  const ahead = upcomingInterviews(items, today);
  const [adding, setAdding] = useState(false);
  const [what, setWhat] = useState('');
  const [when, setWhen] = useState(addDays(today, 3));
  const next = ahead[0] ? items.find((i) => i.id === ahead[0].id)! : null;
  const toggle = (it: AreaItem, k: string) => { const has = it.checks?.includes(k); a.patchItem(it.id, { checks: has ? (it.checks ?? []).filter((x) => x !== k) : [...(it.checks ?? []), k] }); };
  const add = () => { if (!what.trim() || !when) return; a.addItem('interviews', what.trim(), { when, date: today, checks: [] }); setWhat(''); setAdding(false); };
  return (
    <div className="jq-iv">
      <div className="panel-h"><p className="panel-t">Interviews</p><button className="btn sm" onClick={() => setAdding((v) => !v)}>{adding ? 'Cancel' : '+ An interview'}</button></div>
      {adding && (
        <form className="jq-iv-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Toast — PM recruiter screen" aria-label="Who and what" autoFocus />
          <input type="date" value={when} min={today} onChange={(e) => setWhen(e.target.value)} aria-label="Date" />
          <button className="btn primary sm" disabled={!what.trim()}>Add</button>
        </form>
      )}
      {!next ? (
        !adding && <p className="dim jq-iv-empty">None booked yet. When a screen lands, add it here: it counts down on the Office and The Day, with a prep list.</p>
      ) : (
        <div className="jq-iv-next">
          <div className="jq-iv-when">
            <b>{ahead[0].in === 0 ? 'Today' : ahead[0].in}</b>
            <span className="mono">{ahead[0].in === 0 ? '' : ahead[0].in === 1 ? 'day to go' : 'days to go'}</span>
          </div>
          <div className="jq-iv-body">
            <p className="jq-iv-t">{next.text}<button className="linkish" onClick={() => a.removeItem(next.id)} aria-label={`Remove ${next.text}`}>remove</button></p>
            <ul className="jq-prep">
              {PREP.map((p) => {
                const on = Boolean(next.checks?.includes(p.k));
                return <li key={p.k}><button className={on ? 'on' : ''} aria-pressed={on} onClick={() => toggle(next, p.k)}><span aria-hidden>{on ? '✓' : ''}</span>{p.label}</button></li>;
              })}
            </ul>
          </div>
        </div>
      )}
      {ahead.length > 1 && (
        <ul className="jq-iv-later">
          {ahead.slice(1).map((x) => <li key={x.id}><span>{x.text}</span><span className="mono faint">in {x.in} days · {x.prepped}/{PREP.length} prepped</span></li>)}
        </ul>
      )}
    </div>
  );
}

function Door({ kind, label, sub, glyph, door, slim }: { kind: 'ledger' | 'desk'; label: string; sub: string; glyph: string; door?: { id: string; link?: string }; slim?: boolean }) {
  const a = AREA_STORES.office();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(door?.link ?? '');
  const ok = /^https:\/\/\S+$/.test(v.trim());
  const save = () => {
    if (!ok) return;
    if (door) a.patchItem(door.id, { link: v.trim() }); else a.addItem('doors', label, { link: v.trim(), kind, date: addDays(todayISO(), 0) });
    setEdit(false);
  };
  if (!door?.link || edit) {
    return (
      <form className="jq-door setup" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <span className="jq-glyph" aria-hidden>{glyph}</span>
        <span className="jq-dt"><b>{label}</b><span className="dim">Paste its link once (open it in Claude, copy the address). It stays in your data, nowhere else.</span></span>
        <span className="jq-paste"><input value={v} onChange={(e) => setV(e.target.value)} placeholder="https://claude.ai/artifact/…" aria-label={`${label} link`} /><button className="btn primary sm" disabled={!ok}>Save</button></span>
      </form>
    );
  }
  return (
    <div className={slim ? 'jq-door slim' : 'jq-door'}>
      <a className="jq-open" href={door.link} target="_blank" rel="noopener noreferrer">
        <span className="jq-glyph" aria-hidden>{glyph}</span>
        <span className="jq-dt"><b>{label}</b><span className="dim">{sub}</span></span>
        <span className="jq-go" aria-hidden>↗</span>
      </a>
      <button className="linkish jq-change" onClick={() => setEdit(true)}>Change link</button>
    </div>
  );
}
