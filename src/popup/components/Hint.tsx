import { useRef } from 'react';
import { placeTip } from './Unavailable';

interface HintProps {
  // The tooltip's id, which the control it explains also names in aria-describedby.
  id: string;
  // The control's name, read out as "About <label>".
  label: string;
  text: string;
}

// A small info icon beside a control's label that shows a short explanation on hover and keyboard focus,
// in place of a note under the control. Inside a label, a click on it does not toggle the control.
export function Hint({ id, label, text }: HintProps) {
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const place = () => placeTip(button.current, tip.current);
  return (
    <span className="hint">
      <button ref={button} type="button" aria-label={'About ' + label} aria-describedby={id} onMouseEnter={place} onFocus={place}
        onClick={event => { event.preventDefault(); place(); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
      </button>
      <span ref={tip} id={id} className="hint-tip" role="tooltip">{text}</span>
    </span>
  );
}
