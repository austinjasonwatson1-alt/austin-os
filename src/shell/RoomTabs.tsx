import { useEffect, useRef } from 'react';
import { setOf } from './navLogic';
import { go } from './router';
import '../styles/roomtabs.css';

/** One room, several views: the strip at the top of each view in a family (see ROOM_SETS). */
export function RoomTabs({ route }: { route: string }) {
  const r = route.split('?')[0];
  const set = setOf(r);
  const strip = useRef<HTMLDivElement>(null);
  // On a phone the strip scrolls sideways: bring the open tab into view.
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('.lb-tab.on');
    const box = strip.current;
    if (el && box && box.scrollWidth > box.clientWidth) box.scrollLeft = el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2;
  }, [r]);
  if (!set) return null;
  return (
    <nav className="lookback rise" aria-label={set.label}>
      <span className="lb-title mono">{set.label}</span>
      <div className="lb-tabs" role="tablist" ref={strip}>
        {set.tabs.map((t) => (
          <button key={t.path} role="tab" aria-selected={r === t.path} className={r === t.path ? 'lb-tab on' : 'lb-tab'} onClick={() => go(t.path)}>
            <span aria-hidden>{t.glyph}</span>{t.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
