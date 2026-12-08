import type { InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { useHelp } from './Hint';
import { Unavailable } from './Unavailable';

// The ids a control names in aria-describedby: its own and its explanation's.
const describedBy = (...ids: (string | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

interface ToggleProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type'> {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  // A switch tile on the home menu; otherwise a settings row with a checkbox.
  tile?: boolean;
  // Why the toggle is unavailable, shown on hover and focus.
  reason?: string;
  // A short explanation, shown after hovering the row or focusing the switch for a second.
  help?: string;
  // What clicking the unavailable switch does, such as asking for the access it needs.
  activate?: () => void;
}

// A labelled checkbox row, or a switch tile.
export function Toggle({ label, checked, onChange, tile, reason = '', help, activate, disabled, ...input }: ToggleProps) {
  const name = typeof label === 'string' ? label : String(input['aria-label'] ?? '');
  // A disabled toggle explains why instead.
  const explain = useHelp(reason ? undefined : help);
  return (
    <label className={tile ? 'switch-tile' : undefined} {...explain.hover}>
      <span>{label}</span>
      <Unavailable reason={reason} label={name} onActivate={activate}>
        <input type="checkbox" role={tile ? 'switch' : undefined} checked={checked} disabled={Boolean(reason) || disabled} onChange={event => onChange(event.target.checked)} {...input}
          // The explanation sits inside the label, which would otherwise add it to the switch's name.
          {...(explain.id && name && !input['aria-label'] ? { 'aria-label':name } : {})}
          {...explain.focus} aria-describedby={describedBy(input['aria-describedby'], explain.id)} />
      </Unavailable>
      {explain.tip}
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
  // A short explanation of the whole choice, shown after hovering it for a second.
  help?: string;
  // What each option does, shown after hovering that option or focusing it for a second. With these, `help`
  // shows on the legend only.
  optionHelp?: Partial<Record<T, string>>;
  // Extra attributes for each radio, such as data hooks.
  inputProps?: (value: T) => Record<string, string>;
  className?: string;
}

interface SegmentOptionProps<T extends string> {
  name: string;
  option: T;
  text: string;
  label: string;
  checked: boolean;
  reason: string;
  help?: string;
  onChange: (value: T) => void;
  extra?: Record<string, string>;
}

function SegmentOption<T extends string>({ name, option, text, label, checked, reason, help, onChange, extra }: SegmentOptionProps<T>) {
  const explain = useHelp(reason ? undefined : help);
  return (
    <Unavailable as="label" reason={reason} label={label} hover={explain.hover}>
      <input type="radio" name={name} value={option} checked={checked} disabled={Boolean(reason)} aria-label={label} onChange={() => onChange(option)} {...extra}
        {...explain.focus} aria-describedby={explain.id} />
      <span>{text}</span>
      {explain.tip}
    </Unavailable>
  );
}

// Side-by-side switches for one choice, like the canvas row layout.
export function Segmented<T extends string>({ name, legend, label, optionLabel = (_value, text) => label + ': ' + text, options, value, onChange, describedBy: described, reason = '', help, optionHelp, inputProps, className = 'row-section' }: SegmentedProps<T>) {
  const explain = useHelp(reason ? undefined : help);
  // Without per-option explanations the whole choice is the target; with them, its legend.
  const whole = !optionHelp;
  return (
    <fieldset className={className} aria-describedby={describedBy(described, explain.id)} {...(whole ? explain.hover : {})}>
      <legend {...(whole ? {} : explain.hover)}>{legend}</legend>
      <div className="segments">
        {options.map(([option, text]) => (
          <SegmentOption key={option} name={name} option={option} text={text} label={optionLabel(option, text)} checked={value === option} reason={reason}
            help={optionHelp?.[option]} onChange={onChange} extra={inputProps?.(option)} />
        ))}
      </div>
      {explain.tip}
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
  // A short explanation, shown after hovering the label or the select, or focusing it, for a second.
  help?: string;
}

export function Select<T extends string>({ id, label, options, value, onChange, inline, reason = '', help, ...select }: SelectProps<T>) {
  const explain = useHelp(reason ? undefined : help);
  const control = (
    <Unavailable reason={reason} label={label}>
      <select id={id} value={value} disabled={Boolean(reason)} onChange={event => onChange(event.target.value as T)} {...(inline ? { 'aria-label': label } : {})} {...select}
        {...explain.focus} aria-describedby={describedBy(select['aria-describedby'], explain.id)}>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </Unavailable>
  );
  if (inline) return <label {...explain.hover}><span>{label}</span>{control}{explain.tip}</label>;
  return <><label htmlFor={id} {...explain.hover}>{label}</label>{control}{explain.tip}</>;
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
