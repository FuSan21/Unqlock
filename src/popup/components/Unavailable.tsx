import { useId, useRef, type ElementType, type KeyboardEvent, type ReactNode } from 'react';

interface UnavailableProps {
  // Why the control is disabled; empty when it is available.
  reason: string;
  // The control's name, read out as "Why <label> is unavailable".
  label: string;
  children: ReactNode;
  // Segmented options use their own label as the wrapper; other controls get a span.
  as?: ElementType;
  className?: string;
  // Hover handlers for an explanation that uses the wrapper as its target, such as a segmented option's.
  hover?: { ref?: (element: HTMLElement | null) => void; onMouseEnter?: () => void; onMouseLeave?: () => void; onMouseDown?: () => void };
  // What a click, Enter or Space on the unavailable control does, such as asking for the access it needs.
  onActivate?: () => void;
}

// Places a fixed tooltip above its anchor, or below it when there is no room, kept inside the popup.
export function placeTip(anchor: HTMLElement | null, tip: HTMLElement | null) {
  requestAnimationFrame(() => {
    if (!anchor || !tip) return;
    const viewport = Math.min(innerWidth, document.body.clientWidth);
    tip.style.width = Math.min(240, viewport - 24) + 'px';
    const rect = anchor.getBoundingClientRect();
    tip.style.left = Math.max(12, Math.min(rect.left, viewport - tip.offsetWidth - 12)) + 'px';
    const above = rect.top - tip.offsetHeight - 6;
    tip.style.top = Math.max(8, above >= 8 ? above : Math.min(rect.bottom + 6, innerHeight - tip.offsetHeight - 8)) + 'px';
  });
}

// Wraps a control that can be disabled with a reason. The wrapper takes focus and shows the reason
// as a tooltip, because a disabled control can neither be focused nor show its own title.
// Once a control has had a reason, it keeps the wrapper, so it never remounts and loses focus.
export function Unavailable({ reason, label, children, as: Tag = 'span', className, hover = {}, onActivate }: UnavailableProps) {
  const hintId = useId();
  const wrapper = useRef<HTMLElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  const wrapped = useRef(false);
  if (reason) wrapped.current = true;
  if (!wrapped.current && Tag === 'span') return <>{children}</>;
  const place = () => placeTip(wrapper.current, hint.current);
  const classes = [className, wrapped.current && 'disabled-explanation', reason && 'has-reason', reason && onActivate && 'activates'].filter(Boolean).join(' ') || undefined;
  const activate = reason && onActivate ? onActivate : undefined;
  return (
    <Tag
      ref={(element: HTMLElement | null) => { wrapper.current = element; hover.ref?.(element); }}
      className={classes}
      tabIndex={reason ? 0 : undefined}
      aria-describedby={reason ? hintId : undefined}
      aria-label={reason ? 'Why ' + label + ' is unavailable' : undefined}
      onMouseEnter={() => { if (wrapped.current) place(); hover.onMouseEnter?.(); }}
      onMouseLeave={hover.onMouseLeave}
      onMouseDown={hover.onMouseDown}
      onFocus={wrapped.current ? place : undefined}
      onClick={activate}
      onKeyDown={activate && ((event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); } })}
    >
      {children}
      {/* Referenced descriptions remain available without becoming part of a parent label's name. */}
      {wrapped.current && <span ref={hint} id={hintId} className="disabled-hint" role="tooltip" aria-hidden="true">{reason}</span>}
    </Tag>
  );
}
