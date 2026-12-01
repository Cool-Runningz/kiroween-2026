import type { ReactNode } from "react";
import Link from "../router/Link";

export type BtnVariant = "primary" | "paper" | "ghost" | "danger";

interface BtnProps {
  children: ReactNode;
  /** Defaults to "paper" (cream, for dark surfaces). */
  variant?: BtnVariant;
  /** Renders a router link instead of a button. */
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
}

// Flat, square-cornered, hard offset shadow, no gradients (ported from reference/hybrid.tsx).
const base =
  "inline-block px-6 py-3 font-mono text-xs font-medium uppercase tracking-widest motion-safe:transition-[background-color,color,box-shadow,transform] disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<BtnVariant, string> = {
  primary:
    "bg-[#a8321c] text-white shadow-[4px_4px_0_#2b2118] motion-safe:hover:translate-x-[2px] motion-safe:hover:translate-y-[2px] hover:shadow-[2px_2px_0_#2b2118]",
  paper:
    "bg-paper text-ink shadow-[4px_4px_0_#e6a92b] motion-safe:hover:translate-x-[2px] motion-safe:hover:translate-y-[2px] hover:shadow-[2px_2px_0_#e6a92b]",
  ghost: "border-2 border-current bg-transparent hover:bg-ink hover:text-paper",
  danger: "bg-ink text-paper shadow-[4px_4px_0_#d8452a]",
};

export default function Btn({
  children,
  variant = "paper",
  to,
  onClick,
  disabled,
  type = "button",
  className = "",
  ariaLabel,
  ariaDescribedBy,
}: BtnProps) {
  const classes = `${base} ${variants[variant]} ${className}`.trim();
  if (to !== undefined) {
    return (
      <Link to={to} className={classes} aria-label={ariaLabel}>
        {children}
      </Link>
    );
  }
  return (
    <button type={type} aria-label={ariaLabel} aria-describedby={ariaDescribedBy} disabled={disabled} onClick={onClick} className={classes}>
      {children}
    </button>
  );
}
