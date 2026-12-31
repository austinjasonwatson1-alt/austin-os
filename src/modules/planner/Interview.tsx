import { useState } from 'react';
import { answerLine, QUESTIONS, validSpan } from './logic';
import { usePlanner } from './store';
import type { Fixed, QuestionId, Span, WeekShape } from './types';

const DAYS: [number, string][] = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const ASK: Record<QuestionId, { q: string; note: string }> = {
  work: { q: 'What are your work hours at the new job?', note: 'And any meetings that never move. Before the first day, the hours in The schedule are used.' },
  writing: { q: 'When is your writing time?', note: 'The planner protects it, and puts the book there first. Weekday mornings already count as taken, so nothing else goes in them.' },
  family: { q: 'What family time can nothing touch?', note: 'Dinner, date night, church, a Sunday afternoon. Nothing gets planned over it.' },
  screens: { q: 'When do screens go off at night?', note: 'The day ends there. Nothing is planned after it.' },
  builds: { q: 'How many evenings a week are open for builds?', note: 'Games, tools, this homestead. None is a fine answer.' },
  when: { q: 'When on Sunday do you want to plan?', note: 'Ten quiet minutes is plenty.' },
};
const EMPTY: Span = { start: '', end: '' };
const started = (s: Span) => Boolean(s.start || s.end);

function DayChips({ value, onChange, label }: { value: number[]; onChange: (d: number[]) => void; label: string }) {
  return (
    <div className="pw-days" role="group" aria-label={label}>
      {DAYS.map(([d, n]) => <button key={d} type="button" className={value.includes(d) ? 'gchip on' : 'gchip'} aria-pressed={value.includes(d)} onClick={() => onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d])}>{n}</button>)}
    </div>
  );
}
function SpanFields({ value, onChange, name }: { value: Span; onChange: (s: Span) => void; name: string }) {
  return (
    <div className="field-row two">
      <label className="field"><span>From</span><input type="time" value={value.start} aria-label={`${name}, from`} onChange={(e) => onChange({ ...value, start: e.target.value })} /></label>
      <label className="field"><span>To</span><input type="time" value={value.end} aria-label={`${name}, to`} onChange={(e) => onChange({ ...value, end: e.target.value })} /></label>
    </div>
  );
}
function FixedList({ value, onChange, add, placeholder }: { value: Fixed[]; onChange: (f: Fixed[]) => void; add: string; placeholder: string }) {
  const patch = (id: string, p: Partial<Fixed>) => onChange(value.map((f) => (f.id === id ? { ...f, ...p } : f)));
  return (
    <div className="pw-fixed">
      {value.map((f) => (
        <div key={f.id} className="pw-fix">
          <div className="pw-fix-h">
            <label className="field grow"><span>What</span><input value={f.name} maxLength={40} placeholder={placeholder} onChange={(e) => patch(f.id, { name: e.target.value })} /></label>
            <button type="button" className="btn ghost sm" onClick={() => onChange(value.filter((x) => x.id !== f.id))} aria-label={`Remove ${f.name || 'this one'}`}>Remove</button>
          </div>
          <DayChips value={f.days} onChange={(days) => patch(f.id, { days })} label={`Days for ${f.name || 'this'}`} />
          <SpanFields value={f} onChange={(s) => patch(f.id, s)} name={f.name || 'This'} />
        </div>
      ))}
      <button type="button" className="btn sm" onClick={() => onChange([...value, { id: `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: '', days: [], start: '', end: '' }])}>＋ {add}</button>
    </div>
  );
}

/** One question at a time. "Not set yet" is always an answer. */
export function Interview({ q, onDone, single }: { q: QuestionId; onDone: () => void; single?: boolean }) {
  const { shape, answer } = usePlanner();
  const i = QUESTIONS.findIndex((x) => x.id === q);
  const [jobStart, setJobStart] = useState(shape.jobStart ?? '');
  const [work, setWork] = useState<Span>(shape.work ?? EMPTY);
  const [workDays, setWorkDays] = useState(shape.work?.days ?? [1, 2, 3, 4, 5]);
  const [meetings, setMeetings] = useState<Fixed[]>(shape.meetings ?? []);
  const [wd, setWd] = useState<Span>(shape.writeWeekday ?? EMPTY);
  const [we, setWe] = useState<Span>(shape.writeWeekend ?? EMPTY);
  const [family, setFamily] = useState<Fixed[]>(shape.family ?? []);
  const [screens, setScreens] = useState(shape.screensOff ?? '');
  const [builds, setBuilds] = useState<number | undefined>(shape.builds);
  const [planAt, setPlanAt] = useState(shape.planAt ?? '');

  const whole = (f: Fixed) => validSpan(f) && f.days.length > 0;
  const okSpan = (s: Span) => !started(s) || validSpan(s);
  const [ready, patch, blank]: [boolean, Partial<WeekShape>, Partial<WeekShape>] = (() => {
    switch (q) {
      case 'work': return [
        okSpan(work) && meetings.every(whole) && Boolean(jobStart || (validSpan(work) && workDays.length) || meetings.length),
        { jobStart: jobStart || undefined, work: validSpan(work) && workDays.length ? { ...work, days: workDays } : undefined, meetings: meetings.length ? meetings : undefined },
        { jobStart: undefined, work: undefined, meetings: undefined }];
      case 'writing': return [okSpan(wd) && okSpan(we) && (validSpan(wd) || validSpan(we)), { writeWeekday: validSpan(wd) ? wd : undefined, writeWeekend: validSpan(we) ? we : undefined }, { writeWeekday: undefined, writeWeekend: undefined }];
      case 'family': return [family.length > 0 && family.every(whole), { family }, { family: undefined }];
      case 'screens': return [Boolean(screens), { screensOff: screens }, { screensOff: undefined }];
      case 'builds': return [builds !== undefined, { builds }, { builds: undefined }];
      case 'when': return [Boolean(planAt), { planAt }, { planAt: undefined }];
    }
  })();
  const badTime = [work, wd, we, ...meetings, ...family].some((s) => s.start && s.end && !validSpan(s));
  const save = (p: Partial<WeekShape>) => { answer(q, p); onDone(); };

  return (
    <section className="panel pw-ask" aria-labelledby="pw-q">
      <div className="panel-h">
        <p className="panel-t">The shape of your week</p>
        {!single && <span className="pw-steps" role="img" aria-label={`Question ${i + 1} of ${QUESTIONS.length}`}>{QUESTIONS.map((x, k) => <i key={x.id} className={k < i ? 'past' : k === i ? 'on' : ''} />)}</span>}
      </div>
      <h2 id="pw-q" className="pw-q">{ASK[q].q}</h2>
      <p className="dim pw-note">{ASK[q].note}</p>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) save(patch); }}>
        {q === 'work' && <>
          <label className="field pw-narrow"><span>First day</span><input type="date" value={jobStart} onChange={(e) => setJobStart(e.target.value)} /></label>
          <SpanFields value={work} onChange={setWork} name="Work" />
          <DayChips value={workDays} onChange={setWorkDays} label="Working days" />
          <FixedList value={meetings} onChange={setMeetings} add="A fixed meeting" placeholder="Monday stand-up" />
        </>}
        {q === 'writing' && <>
          <p className="pw-sub">Weekdays</p><SpanFields value={wd} onChange={setWd} name="Weekday writing" />
          <p className="pw-sub">Weekends</p><SpanFields value={we} onChange={setWe} name="Weekend writing" />
        </>}
        {q === 'family' && <FixedList value={family} onChange={setFamily} add="Family time" placeholder="Dinner" />}
        {q === 'screens' && <label className="field pw-narrow"><span>Screens off</span><input type="time" value={screens} onChange={(e) => setScreens(e.target.value)} /></label>}
        {q === 'builds' && <div className="pw-nums" role="radiogroup" aria-label="Evenings a week">{[0, 1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={builds === n} className={builds === n ? 'on' : ''} onClick={() => setBuilds(n)}>{n || 'None'}</button>)}</div>}
        {q === 'when' && <label className="field pw-narrow"><span>Sunday at</span><input type="time" value={planAt} onChange={(e) => setPlanAt(e.target.value)} /></label>}
        {badTime && <p className="pw-warn" role="alert">The end time needs to come after the start.</p>}
        <div className="pw-acts">
          <button className="btn primary" disabled={!ready}>{single ? 'Save' : i === QUESTIONS.length - 1 ? 'Save and finish' : 'Save and go on'}</button>
          <button type="button" className="btn" onClick={() => save(blank)}>Not set yet</button>
          {single && <button type="button" className="btn ghost" onClick={onDone}>Cancel</button>}
        </div>
      </form>
    </section>
  );
}

/** The answers so far, each one a tap from changing. */
export function ShapePanel({ onEdit }: { onEdit: (q: QuestionId) => void }) {
  const shape = usePlanner((s) => s.shape);
  return (
    <section className="panel">
      <div className="panel-h"><p className="panel-t">The shape of your week</p></div>
      <ul className="pw-shape">
        {QUESTIONS.map((x) => {
          const line = answerLine(shape, x.id);
          return <li key={x.id}><button onClick={() => onEdit(x.id)} aria-label={`${x.short}: ${line}. Change`}><span className="mono">{x.short}</span><b className={line === 'not set' ? 'unset' : ''}>{line}</b></button></li>;
        })}
      </ul>
    </section>
  );
}
