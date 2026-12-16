import { useEffect, useRef, useState } from 'react';
import { useAutoBackup } from '../core/autoBackup';
import { buildBackupPayload } from '../core/autoBackupLogic';
import { todayISO } from '../core/dates';
import { backupHealth, exportFiles } from '../core/exportLogic';
import { planRestore, type RestorePlan } from '../core/restoreLogic';
import { dumpAll, kvGet, kvSet, SYS_PREFIX } from '../core/storage';
import { DESCRIBERS } from './RestoreBackup';
import { go } from './router';
import { useCloud } from './cloud';
import '../styles/safety.css';

const DRILL = SYS_PREFIX + 'backupDrill';
/** When a copy was last saved by hand on this device (share sheet or download). */
const COPY = SYS_PREFIX + 'backupCopy';
interface Drill { at: string; ok: boolean; file: string; summary: string }

/** Everything as plain files in one zip: CSV, Markdown, the photos, and the full backup. */
export async function downloadEverything() {
  const dump = await dumpAll();
  const backup = JSON.stringify(buildBackupPayload(dump, new Date()));
  const files = exportFiles(dump, backup, todayISO());
  // The zip library only loads when it's needed.
  const { strToU8, zipSync } = await import('fflate');
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [`austin-os-${todayISO()}/${k}`, typeof v === 'string' ? strToU8(v) : v])), { level: 6 });
  const url = URL.createObjectURL(new Blob([new Uint8Array(zip)], { type: "application/zip" }));
  const a = document.createElement('a');
  a.href = url; a.download = `austin-os-${todayISO()}.zip`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return Object.keys(files).length;
}

/**
 * Save the full backup as one file. On an iPhone this opens the share sheet ("Save to Files" → iCloud Drive);
 * elsewhere it downloads. Resolves true once a copy was actually handed over (a cancelled share is not one).
 */
export async function saveBackupCopy(): Promise<boolean> {
  const dump = await dumpAll();
  const name = `austin-os-backup-${todayISO()}.json`;
  const blob = new Blob([JSON.stringify(buildBackupPayload(dump, new Date()))], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Austin OS backup' }); }
    catch (e) { if ((e as Error)?.name === 'AbortError') return false; throw e; }
  } else {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  await kvSet(COPY, new Date().toISOString());
  window.dispatchEvent(new Event('austin:backup-copy'));
  return true;
}

export function useHealth() {
  const ab = useAutoBackup();
  const cloud = useCloud();
  const [drill, setDrill] = useState<Drill | null>(null);
  const [copy, setCopy] = useState<string | null>(null);
  useEffect(() => {
    void ab.start(); void cloud.start();
    void kvGet<Drill>(DRILL).then((d) => setDrill(d ?? null));
    const read = () => void kvGet<string>(COPY).then((c) => setCopy(c ?? null));
    read();
    window.addEventListener('austin:backup-copy', read);
    return () => window.removeEventListener('austin:backup-copy', read);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const h = backupHealth({ fileName: ab.fileName, permission: ab.permission, lastWriteAt: ab.lastWriteAt, lastDrill: drill?.ok ? drill.at : null, now: Date.now(), supported: ab.supported, lastCopy: copy, lastCloud: cloud.lastSync });
  return { ab, drill, setDrill, h, copy };
}

/** The full panel (Settings): how safe things are, a restore test, and the plain-file export. */
export function DataSafety() {
  const { ab, drill, setDrill, h, copy } = useHealth();
  const [busy, setBusy] = useState<'' | 'drill' | 'zip' | 'save'>('');
  const [saveErr, setSaveErr] = useState('');
  const [plan, setPlan] = useState<RestorePlan | { error: string } | null>(null);
  const [zipped, setZipped] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const check = async (text: string, name: string) => {
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch { /* handled below */ }
    const p = parsed === null ? { error: 'That file isn’t readable as a backup (it may be damaged or not a backup at all).' } : planRestore(await dumpAll(), parsed, DESCRIBERS);
    setPlan(p);
    const ok = !('error' in p);
    const summary = ok ? `${p.items.length} areas, from ${p.exportedAt ? new Date(p.exportedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'an unknown date'}` : p.error;
    const d: Drill = { at: new Date().toISOString(), ok, file: name, summary };
    await kvSet(DRILL, d); setDrill(d);
  };
  const drillAuto = async () => {
    setBusy('drill');
    try { const f = await ab.readFile(); if (f) await check(f.text, f.name); else file.current?.click(); } finally { setBusy(''); }
  };

  return (
    <section id="set-safety" className={`panel cloud safety lvl-${h.level}`}>
      <div className="panel-h"><p className="panel-t">Your data, kept safe</p><span className={`safe-dot ${h.level}`} aria-hidden /></div>
      <div className="safe-head">
        <span className={`safe-seal ${h.level}`} aria-hidden>{h.level === 'ok' ? '✓' : '!'}</span>
        <div><p className="safe-t">{h.title}</p><p className="safe-d">{h.detail}</p></div>
      </div>
      <div className="safe-actions">
        <button className={h.action === 'save' || h.action === 'choose' ? 'btn primary sm' : 'btn sm'} disabled={busy === 'save'} onClick={async () => { setBusy('save'); setSaveErr(''); try { await saveBackupCopy(); } catch (e) { setSaveErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(''); } }}>{busy === 'save' ? 'Packing…' : ab.supported ? 'Save a copy now' : 'Save a copy to iCloud Drive'}</button>
        {ab.supported && !ab.fileName && <button className={h.action === 'choose' ? 'btn sm' : 'btn sm'} onClick={() => void ab.choose()}>Keep a backup file up to date</button>}
        {h.action === 'reconnect' && ab.fileName && <button className="btn primary sm" onClick={() => void ab.reconnect()}>Let it keep backing up</button>}
        {ab.fileName && <button className={h.action === 'drill' ? 'btn primary sm' : 'btn sm'} disabled={busy === 'drill'} onClick={() => void drillAuto()}>{busy === 'drill' ? 'Opening the backup…' : 'Test that my backup opens'}</button>}
        {!ab.fileName && <button className="btn sm" onClick={() => file.current?.click()}>Test a backup file</button>}
        <button className="btn sm" disabled={busy === 'zip'} onClick={async () => { setBusy('zip'); try { setZipped(await downloadEverything()); } finally { setBusy(''); } }}>{busy === 'zip' ? 'Packing…' : 'Download everything as files'}</button>
        <input ref={file} type="file" hidden accept=".json,application/json" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await check(await f.text(), f.name); }} />
      </div>
      {!ab.supported && <p className="mono faint safe-note">On iPhone: tap “Save a copy to iCloud Drive”, then “Save to Files” → iCloud Drive. Do it weekly (The Day reminds you), or turn on cloud sync below for copies that keep themselves.</p>}
      {copy && <p className="mono faint safe-note">Last copy saved {new Date(copy).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.</p>}
      {saveErr && <p className="safe-bad">Couldn’t save the copy: {saveErr}</p>}
      {zipped !== null && <p className="mono g-good safe-note">A zip with {zipped} files is in your downloads: spreadsheets (CSV), your chapters and notes (Markdown), your photos, and the full backup. Every file opens without Austin OS.</p>}
      {plan && ('error' in plan ? <p className="safe-bad">{plan.error}</p> : (
        <div className="safe-plan">
          <p className="mono g-good">✓ The backup opens. {drill?.file}: {plan.items.length} areas, written {plan.exportedAt ? new Date(plan.exportedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'at an unknown time'}. Nothing was changed.</p>
          <ul>{plan.items.slice(0, 40).map((i) => <li key={i.key}><span>{i.name}</span><span className="mono faint">{i.file}</span></li>)}</ul>
        </div>
      ))}
      {!plan && drill && <p className="mono faint safe-note">Last test: {new Date(drill.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · {drill.ok ? `opened fine (${drill.summary})` : `failed: ${drill.summary}`}</p>}
    </section>
  );
}

/** A one-line nudge on Home, only when something needs doing. */
export function SafetyNudge() {
  const { h } = useHealth();
  if (h.level === 'ok') return null;
  return (
    <button className={`safety-nudge ${h.level}`} onClick={() => { if (h.action === 'save') void saveBackupCopy().catch(() => go('/settings')); else go('/settings'); }}>
      <span className={`safe-seal ${h.level}`} aria-hidden>!</span>
      <span><b>{h.title}</b><span className="dim"> · {h.detail.split('. ')[0]}.</span></span>
      <span aria-hidden>→</span>
    </button>
  );
}
