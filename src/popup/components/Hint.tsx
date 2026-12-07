import { useEffect, useId, useRef, type FocusEvent } from 'react';
import { placeTip } from './Unavailable';

// How long a pointer rests on a control, or keyboard focus stays on it, before its explanation shows.
export const helpDelay = 1000;

// A short explanation for a control, shown in a tooltip once the pointer has rested on `hover`'s element for a
// second, or keyboard focus on `focus`'s element. The control names `id` in aria-describedby, so a screen reader
// reads it without waiting. Pressing hides it, so it never covers what is being clicked. Without text it does nothing.
export function useHelp(text?: string) {
  const id = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hide = () => {
    clearTimeout(timer.current);
    tip.current?.removeAttribute('data-open');
  };
  const show = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!tip.current || !anchor.current?.isConnected) return;
      tip.current.setAttribute('data-open', '');
      placeTip(anchor.current, tip.current);
    }, helpDelay);
  };
  if (!text) return { id:undefined, hover:{}, focus:{}, tip:null };
  return {
    id,
    hover:{ ref:(element: HTMLElement | null) => { anchor.current = element; }, onMouseEnter:show, onMouseLeave:hide, onMouseDown:hide },
    // Only keyboard focus; a click focuses the control too, and has already hidden the tip.
    focus:{ onFocus:(event: FocusEvent<HTMLElement>) => { if (event.currentTarget.matches(':focus-visible')) show(); }, onBlur:hide },
    tip:<span ref={tip} id={id} className="hint-tip" role="tooltip">{text}</span>
  };
}
