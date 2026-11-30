import type { ReactNode } from "react";
import Link from "../router/Link";

interface BtnProps {
  children: ReactNode;
  /** Renders a router link instead of a button. */
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}

// Flat, square-cornered, hard offset shadow. Only the "paper" variant exists so far;
// add the others (primary, ghost, danger) when a screen needs them.
const base =
  "inline-block bg-paper px-6 py-3 font-mono text-xs font-medium uppercase tracking-widest text-ink shadow-[4px_4px_0_#e6a92b] transition hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_#e6a92b] disabled:cursor-not-allowed disabled:opacity-50";

export default function Btn({ children, to, onClick, disabled, type = "button", className = "" }: BtnProps) {
  const classes = `${base} ${className}`.trim();
  if (to !== undefined) {
    return (
      <Link to={to} className={classes}>
        {children}
      </Link>
    );
  }
  return (
    <button type={type} disabled={disabled} onClick={onClick} className={classes}>
      {children}
    </button>
  );
}
