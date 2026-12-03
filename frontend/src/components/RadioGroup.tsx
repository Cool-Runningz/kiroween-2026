import { useId, useRef, type KeyboardEvent } from "react";

export interface RadioOption<T extends string> {
  value: T;
  label: string;
  /** Color chip drawn before the label (plastic colors). */
  swatch?: string;
}

interface RadioGroupProps<T extends string> {
  /** Visible group label, also the group's accessible name. */
  label: string;
  options: readonly RadioOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

const PREV = new Set(["ArrowLeft", "ArrowUp"]);
const NEXT = new Set(["ArrowRight", "ArrowDown"]);

/**
 * A `role="radiogroup"` with the standard keyboard behavior: only the checked
 * option is in the Tab order (roving tabindex); arrow keys move focus and check
 * the next or previous option, wrapping at the ends; Home and End jump to the
 * first and last. Targets are at least 44 px tall. The checked option shows a
 * border and a check mark, not color alone.
 */
export default function RadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "",
}: RadioGroupProps<T>) {
  const labelId = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const moveTo = (index: number) => {
    const next = options[(index + options.length) % options.length];
    if (!next) return;
    onChange(next.value);
    buttons.current[options.indexOf(next)]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (PREV.has(event.key)) moveTo(index - 1);
    else if (NEXT.has(event.key)) moveTo(index + 1);
    else if (event.key === "Home") moveTo(0);
    else if (event.key === "End") moveTo(options.length - 1);
    else return;
    event.preventDefault();
  };

  return (
    <div role="radiogroup" aria-labelledby={labelId} className={className}>
      <p id={labelId} className="font-mono text-sm font-semibold uppercase tracking-widest">
        {label}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        {options.map((option, index) => {
          const checked = option.value === value;
          return (
            <button
              key={option.value}
              ref={(el) => {
                buttons.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => onChange(option.value)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`flex min-h-11 min-w-11 items-center gap-2 border-2 py-1.5 pl-1.5 pr-3 font-mono text-xs uppercase tracking-wider ${
                checked ? "border-ink bg-white" : "border-transparent bg-ink/5"
              }`}
            >
              {option.swatch && (
                <span aria-hidden="true" className="h-6 w-6 border border-ink/30" style={{ background: option.swatch }} />
              )}
              {option.label}
              {checked && <span aria-hidden="true">✓</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
