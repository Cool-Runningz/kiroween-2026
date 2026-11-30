import type { ReactNode } from "react";

export interface NoticeProps {
  /** `alert` for problems (assertive), `status` for "still finishing" (polite). */
  level: "alert" | "status";
  children: ReactNode;
  /** When set, a Dismiss button is shown. The notice stays until this is called or its owner removes it. */
  onDismiss?: () => void;
  /** An action beside the message, for example a link back to My Disks. */
  action?: ReactNode;
  className?: string;
}

/**
 * A visible message that sits beside the control or file it concerns. The element is its own live
 * region (role alert or status), so mounting it announces the text once. The text always comes from
 * `messageFor`; nothing here shows Backend text, status codes or response bodies.
 */
export default function Notice({ level, children, onDismiss, action, className = "" }: NoticeProps) {
  return (
    <div
      role={level}
      className={`flex items-start gap-3 border-l-4 border-tomato bg-paper px-3 py-2 text-sm text-ink shadow-[3px_3px_0_#2b2118] ${className}`.trim()}
    >
      <p className="min-w-0 flex-1 break-words">{children}</p>
      {action}
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-8 shrink-0 px-1 font-mono text-xs uppercase tracking-widest underline underline-offset-4"
        >
          Dismiss<span className="sr-only"> message</span>
        </button>
      ) : null}
    </div>
  );
}
