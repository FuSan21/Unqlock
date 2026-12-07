import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Hint } from './Hint';
import { Unavailable } from './Unavailable';

// The ids a control names in aria-describedby: its own and its hint's.
const describedBy = (...ids: (string | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

interface ToggleProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type'> {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  // A switch tile on the home menu; otherwise a settings row with a checkbox.
  tile?: boolean;
  // Why the toggle is unavailable, shown on hover and focus.
  reason?: string;
  // A short explanation, shown in a tooltip beside the label.
  help?: string;
}

// A labelled checkbox row, or a switch tile.
export function Toggle({ label, checked, onChange, tile, reason = '', help, disabled, ...input }: ToggleProps) {
  const name = typeof label === 'string' ? label : String(input['aria-label'] ?? '');
  const helpId = useId();
  return (
    <label className={tile ? 'switch-tile' : undefined}>
      <span>{label}{help && <Hint id={helpId} label={name} text={help} />}</span>
      <Unavailable reason={reason} label={name}>
        <input type="checkbox" role={tile ? 'switch' : undefined} checked={checked} disabled={Boolean(reason) || disabled} onChange={event => onChange(event.target.checked)} {...input}
          // A hint inside the label would otherwise join the switch's name.
          {...(help && name && !input['aria-label'] ? { 'aria-label':name } : {})}
          aria-describedby={describedBy(input['aria-describedby'], help && helpId)} />
      </Unavailable>
    </label>
  );
}

export type Option<T extends string> = readonly [value: T, text: string];

interface SegmentedProps<T extends string> {
  // Radio group name, unique in the popup.
  name: string;
  // Visible legend above the switches.
  legend: string;
  // Prefix of each switch's accessible name: "<label>: <option>".
  label: string;
  // Overrides an option's accessible name.
  optionLabel?: (value: T, text: string) => string;
  options: readonly Option<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
  describedBy?: string;
  reason?: string;
  // A short explanation, shown in a tooltip beside the legend.
  help?: string;
  // Extra attributes for each radio, such as data hooks.
  inputProps?: (value: T) => Record<string, string>;
  className?: string;
}

// Side-by-side switches for one choice, like the canvas row layout.
export function Segmented<T extends string>({ name, legend, label, optionLabel = (_value, text) => label + ': ' + text, options, value, onChange, describedBy: described, reason = '', help, inputProps, className = 'row-section' }: SegmentedProps<T>) {
  const helpId = useId();
  const legendId = useId();
  return (
    // The group is named by the legend's text alone, not the hint inside it.
    <fieldset className={className} aria-labelledby={help ? legendId : undefined} aria-describedby={describedBy(described, help && helpId)}>
      <legend><span id={legendId}>{legend}</span>{help && <Hint id={helpId} label={label} text={help} />}</legend>
      <div className="segments">
        {options.map(([option, text]) => (
          <Unavailable key={option} as="label" reason={reason} label={optionLabel(option, text)}>
            <input type="radio" name={name} value={option} checked={value === option} disabled={Boolean(reason)} aria-label={optionLabel(option, text)} onChange={() => onChange(option)} {...inputProps?.(option)} />
            <span>{text}</span>
          </Unavailable>
        ))}
      </div>
    </fieldset>
  );
}

interface SelectProps<T extends string> extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> {
  id: string;
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  // Inline puts the label and select on one row; stacked puts the label above.
  inline?: boolean;
  reason?: string;
  // A short explanation, shown in a tooltip beside the label.
  help?: string;
}

export function Select<T extends string>({ id, label, options, value, onChange, inline, reason = '', help, ...select }: SelectProps<T>) {
  const helpId = useId();
  const hint = help && <Hint id={helpId} label={label} text={help} />;
  const control = (
    <Unavailable reason={reason} label={label}>
      <select id={id} value={value} disabled={Boolean(reason)} onChange={event => onChange(event.target.value as T)} {...(inline || help ? { 'aria-label': label } : {})} {...select}
        aria-describedby={describedBy(select['aria-describedby'], help && helpId)}>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </Unavailable>
  );
  if (inline) return <label><span>{label}{hint}</span>{control}</label>;
  return <><label htmlFor={id}>{label}{hint}</label>{control}</>;
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: string;
  reason?: string;
  ref?: Ref<HTMLInputElement>;
}

// A stacked label and text input.
export function TextField({ id, label, reason = '', disabled, ...input }: TextFieldProps) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <Unavailable reason={reason} label={label}>
        <input id={id} type="text" autoComplete="off" {...input} disabled={Boolean(reason) || disabled} />
      </Unavailable>
    </>
  );
}

interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  id: string;
  label: string;
  reason?: string;
}

// A stacked label and multi-line text box.
export function TextArea({ id, label, reason = '', disabled, ...textarea }: TextAreaProps) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <Unavailable reason={reason} label={label}>
        <textarea id={id} {...textarea} disabled={Boolean(reason) || disabled} />
      </Unavailable>
    </>
  );
}
