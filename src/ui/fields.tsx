import { useEffect, useId, useState } from 'preact/hooks';
import { dateBounds } from '../model/dates.ts';
import type { FuzzyDate } from '../model/types.ts';

/** Tries to store a value and returns the reasons it was refused, if any. */
export type Commit<T> = (value: T) => string[];

function Errors({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <p class="error" role="alert">
      Not applied. {messages.join(' ')}
    </p>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onCommit: Commit<string>;
  multiline?: boolean;
}

/** Stores its text when the user leaves the field or presses Enter. Refused text stays visible. */
export function TextField({ label, value, onCommit, multiline = false }: TextFieldProps) {
  const id = useId();
  const [text, setText] = useState(value);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    setText(value);
    setErrors([]);
  }, [value]);

  const props = {
    id,
    value: text,
    onInput: (event: { currentTarget: { value: string } }) => setText(event.currentTarget.value),
    onChange: (event: { currentTarget: { value: string } }) => setErrors(onCommit(event.currentTarget.value.trim())),
  };
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {multiline ? <textarea rows={4} {...props} /> : <input type="text" autocomplete="off" {...props} />}
      <Errors messages={errors} />
    </div>
  );
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [value: T, label: string])[];
  onCommit: Commit<T>;
  hideLabel?: boolean;
}

export function SelectField<T extends string>({ label, value, options, onCommit, hideLabel }: SelectFieldProps<T>) {
  const id = useId();
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <div class="field">
      <label for={id} class={hideLabel ? 'visually-hidden' : ''}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const problems = onCommit(event.currentTarget.value as T);
          setErrors(problems);
          if (problems.length > 0) event.currentTarget.value = value;
        }}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
      <Errors messages={errors} />
    </div>
  );
}

interface DateParts {
  kind: FuzzyDate['kind'];
  first: string;
  second: string;
}

function toParts(date: FuzzyDate | undefined): DateParts {
  if (!date) return { kind: 'exact', first: '', second: '' };
  if (date.kind === 'range') return { kind: 'range', first: date.from, second: date.to };
  return { kind: date.kind, first: date.date, second: '' };
}

const DATE_KINDS: [FuzzyDate['kind'], string][] = [
  ['exact', 'On or in'],
  ['about', 'About'],
  ['before', 'Before'],
  ['after', 'After'],
  ['range', 'Between'],
];

interface DateFieldProps {
  label: string;
  value: FuzzyDate | undefined;
  onCommit: Commit<FuzzyDate | undefined>;
}

/** Clearing the text removes the date. */
export function DateField({ label, value, onCommit }: DateFieldProps) {
  const id = useId();
  const [parts, setParts] = useState(() => toParts(value));
  const [errors, setErrors] = useState<string[]>([]);
  const saved = JSON.stringify(value);
  useEffect(() => {
    setParts(toParts(value));
    setErrors([]);
  }, [saved]);

  const commit = (next: DateParts) => {
    setParts(next);
    const [first, second] = [next.first.trim(), next.second.trim()];
    if (first === '' && second === '') {
      setErrors(value ? onCommit(undefined) : []);
      return;
    }
    // A range is only complete once both ends are filled in.
    if (next.kind === 'range' && (first === '' || second === '')) return;
    const date: FuzzyDate =
      next.kind === 'range' ? { kind: 'range', from: first, to: second } : { kind: next.kind, date: first };
    setErrors(dateBounds(date) ? onCommit(date) : ['Write dates as 1950, 1950-06 or 1950-06-21.']);
  };

  return (
    <div class="field" role="group" aria-labelledby={id}>
      <span id={id} class="label">
        {label}
      </span>
      <div class="row">
        <select
          aria-label={`${label}: precision`}
          value={parts.kind}
          onChange={(event) => commit({ ...parts, kind: event.currentTarget.value as FuzzyDate['kind'] })}
        >
          {DATE_KINDS.map(([kind, text]) => (
            <option key={kind} value={kind}>
              {text}
            </option>
          ))}
        </select>
        <input
          type="text"
          autocomplete="off"
          aria-label={parts.kind === 'range' ? `${label}: from` : label}
          placeholder="1950-06-21"
          value={parts.first}
          onInput={(event) => setParts({ ...parts, first: event.currentTarget.value })}
          onChange={(event) => commit({ ...parts, first: event.currentTarget.value })}
        />
        {parts.kind === 'range' && (
          <input
            type="text"
            autocomplete="off"
            aria-label={`${label}: to`}
            placeholder="1952"
            value={parts.second}
            onInput={(event) => setParts({ ...parts, second: event.currentTarget.value })}
            onChange={(event) => commit({ ...parts, second: event.currentTarget.value })}
          />
        )}
      </div>
      <Errors messages={errors} />
    </div>
  );
}
