import { useEffect, useRef, useState } from 'react';
import { rise } from '../../shell/lamp';
import { go } from '../../shell/router';
import { useDrafts } from '../drafts/store';
import { useManuscripts } from '../manuscripts/store';
import type { Ask } from './logic';
import { Reply } from './Reply';
import { useKeeper } from './store';
import '../../styles/cabin.css';
import '../../styles/keeper.css';
import { askConfirm } from '../../shell/Confirm';

const PRESETS: { kind: Ask; label: string; you: string }[] = [
  { kind: 'letter', label: 'This week’s letter', you: 'Write me this week’s letter.' },
  { kind: 'morning', label: 'Today’s note', you: 'Where do I stand today?' },
  { kind: 'week', label: 'Look at my weeks', you: 'What patterns do you see in my weeks?' },
  { kind: 'craft', label: 'Craft help on a chapter', you: '' },
  { kind: 'query', label: 'Critique my query letter', you: 'Here’s my query letter.' },
];

/** The Keeper: ask the mentor who has read the whole homestead. */
export default function KeeperPage() {
  const k = useKeeper();
  const mss = useManuscripts();
  const drafts = useDrafts();
  useEffect(() => { void k.load(); void mss.load(); void drafts.load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const turns = k.chat;
  const busy = k.live !== null;
  const end = useRef<HTMLDivElement>(null);
  // Follow the reply as it's written, but only while the bottom is in view (don't yank someone reading back).
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight + 160) el.scrollIntoView({ block: 'end', behavior: 'auto' });
  }, [k.live, turns.length]);
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<Ask>('free');
  const [chapter, setChapter] = useState('');
  const [letter, setLetter] = useState('');

  const run = (kind: Ask, you: string, extra: Parameters<typeof k.ask>[1] = {}) => k.send(kind, you, extra);
  const chapters = mss.manuscripts.flatMap((m) => m.chapters.map((c, i) => ({ key: `${m.id}/${c.id}`, label: `${m.title} · ${i + 1}. ${c.title}`, title: c.title })));

  if (!k.loaded) return null;
  return (
    <div className="home keeper">
      <section className="keeper-hero rise" style={rise(0)}>
        <div className="keeper-lantern" aria-hidden><i /></div>
        <div>
          <div className="page-eyebrow">The Keeper</div>
          <h1 className="hero-title">The <em>Keeper.</em></h1>
          <p className="hero-line">A mentor who lives in the cabin and has read the whole homestead: the book and the ledger, and the rest of the life around it. Ask about the work, the week, or anything at all. Tap the microphone to talk.</p>
        </div>
      </section>

      {!k.enabled ? (
        <section className="panel keeper-off rise" style={rise(1)}>
          <p>The Keeper is resting. Wake it with your own Anthropic API key (console.anthropic.com → API keys). The key stays on this phone or computer, never in backups or sync; typical use costs cents a day.</p>
          <WakeKey />
          <button className="linkish" onClick={() => { go('/settings'); setTimeout(() => document.getElementById('set-keeper')?.scrollIntoView({ block: 'start' }), 400); }}>Choose what it may read →</button>
        </section>
      ) : (
        <>
          <div className="keeper-presets rise" style={rise(1)}>
            {PRESETS.map((p) => (
              <button key={p.kind} className={mode === p.kind ? 'kp on' : 'kp'} disabled={busy}
                onClick={() => (p.kind === 'craft' || p.kind === 'query' ? setMode(p.kind) : void run(p.kind, p.you))}>{p.label}</button>
            ))}
          </div>

          {mode === 'craft' && (
            <div className="panel keeper-form">
              <label className="field"><span>Which chapter?</span>
                <select value={chapter} onChange={(e) => setChapter(e.target.value)}>
                  <option value="">Choose a chapter</option>
                  {chapters.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </label>
              <p className="mono faint" style={{ fontSize: 11 }}>{k.allow.chapterText ? 'The chapter’s text will be sent with the question.' : 'Only the chapter’s title, status and word count are shared (allow chapter text in Settings for line-level help).'}</p>
              <button className="btn primary sm" disabled={!chapter || busy} onClick={() => {
                const c = chapters.find((x) => x.key === chapter)!;
                setMode('free');
                void run('craft', `Help me with “${c.title}”.`, { chapterTitle: c.title, chapterText: drafts.drafts[chapter]?.text });
              }}>Ask</button>
            </div>
          )}
          {mode === 'query' && (
            <div className="panel keeper-form">
              <label className="field"><span>Your query letter</span><textarea className="ruled" rows={10} value={letter} onChange={(e) => setLetter(e.target.value)} /></label>
              <button className="btn primary sm" disabled={!letter.trim() || busy} onClick={() => { setMode('free'); void run('query', 'Here’s my query letter. Be honest.', { query: letter }); }}>Critique it</button>
            </div>
          )}

          <section className="convo">
            {turns.length === 0 && <p className="dim" style={{ textAlign: 'center' }}>Pick one above, or ask in your own words below. Follow-up questions remember what was said.</p>}
            {turns.map((t, i) => (
              <div key={i} className={`turn ${t.who}${t.failed ? ' failed' : ''}`}>
                <span className="mono">{t.who === 'you' ? 'You' : 'The Keeper'}</span>
                {t.who === 'keeper' && !t.failed ? <Reply text={t.text} /> : <p>{t.text}</p>}
              </div>
            ))}
            {busy && (k.live
              ? <div className="turn keeper writing" aria-live="polite"><span className="mono">The Keeper · writing</span><Reply text={k.live} /></div>
              : <div className="turn keeper thinking"><span className="mono">The Keeper · thinking</span><p><i /><i /><i /></p></div>)}
            <div ref={end} />
          </section>
          {turns.length > 0 && !busy && (
            <div className="keeper-new"><button className="btn ghost sm" onClick={async () => { if (await askConfirm('Start a new conversation?\n\nThis one will be cleared from this device.', { yes: 'Start fresh' })) void k.newChat(); }}>New conversation</button></div>
          )}

          <form className="keeper-ask" onSubmit={(e) => { e.preventDefault(); if (q.trim()) { const v = q; setQ(''); void run('free', v, { question: v }); } }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask the Keeper…" aria-label="Ask the Keeper" disabled={busy} />
            <Mic onText={(t) => setQ((cur) => (cur ? `${cur} ${t}` : t))} disabled={busy} />
            <button className="btn primary" disabled={!q.trim() || busy}>Ask</button>
          </form>
          <p className="mono faint keeper-foot">Reads: {Object.entries(k.allow).filter(([, v]) => v).map(([n]) => n).join(', ') || 'nothing'} · change in Settings</p>
        </>
      )}
    </div>
  );
}

/** Talk instead of type: the browser's own speech recognition (Safari and Chrome), nothing extra sent anywhere by us. */
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void };
function Mic({ onText, disabled }: { onText: (t: string) => void; disabled?: boolean }) {
  const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const SR = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  const [on, setOn] = useState(false);
  const rec = useRef<Rec | null>(null);
  if (!SR) return null;
  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    const r = new SR(); r.lang = navigator.language || 'en-US'; r.interimResults = false; r.continuous = false;
    r.onresult = (e) => { const t = Array.from(e.results).map((x) => x[0].transcript).join(' ').trim(); if (t) onText(t); };
    r.onend = () => setOn(false); r.onerror = () => setOn(false);
    rec.current = r; setOn(true); r.start();
  };
  return <button type="button" className={on ? 'keeper-mic on' : 'keeper-mic'} onClick={toggle} disabled={disabled} aria-label={on ? 'Stop listening' : 'Speak your question'} aria-pressed={on}><i aria-hidden /></button>;
}

/** Take the key right here, so waking the Keeper is one step, not a trip to Settings. */
function WakeKey() {
  const k = useKeeper();
  const [key, setKey] = useState('');
  return (
    <form className="keeper-key" onSubmit={(e) => { e.preventDefault(); if (key.trim().length >= 20) { void k.setKey(key); setKey(''); } }}>
      <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" aria-label="Anthropic API key" autoComplete="off" />
      <button className="btn primary" disabled={key.trim().length < 20}>Wake the Keeper</button>
    </form>
  );
}
