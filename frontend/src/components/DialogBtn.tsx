import type { ReactNode, Ref } from "react";

// Ported from docs/design/reference/dialogs.tsx. Buttons for cream paper panels.
// The primary uses #a8321c, not the tomato of Btn: white on #a8321c is 6.7:1 (tomato is 4.4:1).
// Motion is guarded with motion-safe so reduced-motion users get no hover transform.

interface DialogBtnProps {
  children: ReactNode;
  variant?: "primary" | "ghost";
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  /** For dialogs that give this button the first focus. */
  buttonRef?: Ref<HTMLButtonElement>;
}

export default function DialogBtn({
  children,
  variant = "primary",
  onClick,
  disabled,
  type = "button",
  className = "",
  buttonRef,
}: DialogBtnProps) {
  const v =
    variant === "primary"
      ? "bg-[#a8321c] text-white shadow-[4px_4px_0_#2b2118] motion-safe:enabled:hover:translate-x-[2px] motion-safe:enabled:hover:translate-y-[2px] enabled:hover:shadow-[2px_2px_0_#2b2118]"
      : "border-2 border-ink bg-transparent text-ink enabled:hover:bg-ink enabled:hover:text-paper";
  return (
    <button
      ref={buttonRef}
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 px-6 py-2.5 font-mono text-xs font-medium uppercase tracking-widest motion-safe:transition-[background-color,color,box-shadow,transform] disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`.trim()}
    >
      {children}
    </button>
  );
}
