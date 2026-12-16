import { useEffect, useRef } from 'react';
import { create } from 'zustand';

interface Ask { text: string; yes: string; no: string; danger?: boolean; resolve: (ok: boolean) => void }
const useAsk = create<{ ask: Ask | null }>(() => ({ ask: null }));

/**
 * A question in the house's own style instead of the browser's grey box.
 * Resolves true on the yes button, false on cancel, Escape or a click outside.
 */
export function askConfirm(text: string, opts: { yes?: string; no?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    useAsk.getState().ask?.resolve(false);
    useAsk.setState({ ask: { text, yes: opts.yes ?? 'Yes', no: opts.no ?? 'Cancel', danger: opts.danger, resolve } });
  });
}

/** Mounted once in App. */
export function ConfirmHost() {
  const ask = useAsk((s) => s.ask);
  const ref = useRef<HTMLDialogElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ask && !d.open) { d.showModal(); yesRef.current?.focus(); }
    if (!ask && d.open) d.close();
  }, [ask]);
  const done = (ok: boolean) => { const a = useAsk.getState().ask; useAsk.setState({ ask: null }); a?.resolve(ok); };
  const [first, ...rest] = (ask?.text ?? '').split('\n\n');
  return (
    <dialog ref={ref} className="sheet confirm-sheet" aria-labelledby="confirm-t" onCancel={(e) => { e.preventDefault(); done(false); }}
      onClick={(e) => { if (e.target === ref.current) done(false); }}>
      <p id="confirm-t" className="confirm-t">{first}</p>
      {rest.map((p, i) => <p key={i} className="confirm-d">{p}</p>)}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={() => done(false)}>{ask?.no ?? 'Cancel'}</button>
        <button ref={yesRef} className={ask?.danger ? 'btn danger' : 'btn primary'} onClick={() => done(true)}>{ask?.yes ?? 'Yes'}</button>
      </div>
    </dialog>
  );
}
