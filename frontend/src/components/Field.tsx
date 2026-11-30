import { useId } from "react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

// Underlined control from the Disk Editor frame (sBtAkRAJiUC7vLncS5dcQs): mono uppercase label,
// Fraunces value, ink bottom border that turns tomato on focus.
const control =
  "mt-1 w-full border-b-2 border-ink bg-transparent py-1 font-display text-2xl outline-none focus:border-tomato aria-[invalid=true]:border-tomato";

interface CommonProps {
  label: string;
  /** Helper text, linked with aria-describedby. */
  hint?: string;
  /** Error text, linked with aria-describedby and announced when it appears. */
  error?: string;
  className?: string;
}

type FieldProps = CommonProps &
  (
    | ({ as?: "input" } & Omit<InputHTMLAttributes<HTMLInputElement>, "className">)
    | ({ as: "textarea" } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className">)
    | ({ as: "select"; children: ReactNode } & Omit<SelectHTMLAttributes<HTMLSelectElement>, "className">)
  );

/** A labeled input, textarea or select. */
export default function Field(props: FieldProps) {
  const uid = useId();
  const { label, hint, error, className = "" } = props;
  const inputId = `${uid}-control`;
  const hintId = `${uid}-hint`;
  const errorId = `${uid}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  const shared = {
    id: inputId,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : undefined,
  } as const;

  let control_: ReactNode;
  if (props.as === "textarea") {
    const { as: _as, label: _l, hint: _h, error: _e, className: _c, ...rest } = props;
    control_ = <textarea rows={6} {...rest} {...shared} className={`${control} resize-y`} />;
  } else if (props.as === "select") {
    const { as: _as, label: _l, hint: _h, error: _e, className: _c, children, ...rest } = props;
    control_ = (
      <select {...rest} {...shared} className={control}>
        {children}
      </select>
    );
  } else {
    const { as: _as, label: _l, hint: _h, error: _e, className: _c, ...rest } = props;
    control_ = <input {...rest} {...shared} className={control} />;
  }

  return (
    <div className={`block ${className}`.trim()}>
      <label htmlFor={inputId} className="font-mono text-xs uppercase tracking-widest">
        {label}
      </label>
      {control_}
      {hint && (
        <p id={hintId} className="mt-1 font-mono text-[11px] uppercase tracking-widest text-ink/70">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 border-l-4 border-tomato bg-tomato/10 px-3 py-1 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
