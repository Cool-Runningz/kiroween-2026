import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";

/** The accessible name is required: either a label string or the id of a visible heading. */
type Name = { label: string; labelledBy?: undefined } | { labelledBy: string; label?: undefined };

type ModalShellProps = Name & {
  children: ReactNode;
  /** Called on Esc and, when `dismissOnBackdrop` is true, on a click outside the panel. */
  onClose: () => void;
  /** "alertdialog" for destructive confirmations. Defaults to "dialog". */
  role?: "dialog" | "alertdialog";
  /** Element to focus on open (e.g. "Keep it"). Defaults to the first focusable control. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Id of an element to focus on close when the opener no longer exists (Req 7.11). */
  fallbackFocusId?: string;
  /** Click on the dim backdrop closes. Defaults to true for dialog, false for alertdialog. */
  dismissOnBackdrop?: boolean;
  /** "paper" is the cream panel; "none" lets the children draw their own surface (e.g. a Polaroid). */
  panel?: "paper" | "none";
  /** Panel width classes for the paper panel. */
  widthClass?: string;
  /** Rotation in degrees. Clamped to 1 for text content and to 2 otherwise. */
  rotate?: number;
  /** False only for content without long text, such as a photo. Defaults to true. */
  textual?: boolean;
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("hidden") && !el.closest("[inert]") && el.getAttribute("aria-hidden") !== "true",
  );
}

// Stack of open modals so only the topmost one reacts to Esc and Tab.
const stack: symbol[] = [];

// Scroll lock is reference counted so nested modals restore the original value once.
let lockCount = 0;
let savedOverflow = "";
function lockScroll() {
  if (lockCount++ === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
}
function unlockScroll() {
  if (--lockCount === 0) document.body.style.overflow = savedOverflow;
}

/**
 * Reusable dialog shell: portal to body, `aria-modal`, focus trap, Esc, focus return,
 * inert background and scroll lock. Mount it to open it and unmount it to close it.
 */
export default function ModalShell({
  children,
  onClose,
  role = "dialog",
  initialFocusRef,
  fallbackFocusId,
  dismissOnBackdrop,
  panel = "paper",
  widthClass = "w-[min(92vw,560px)]",
  rotate = 0,
  textual = true,
  label,
  labelledBy,
}: ModalShellProps) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(reduced);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  const fallbackRef = useRef(fallbackFocusId);
  const initialRef = useRef(initialFocusRef);
  onCloseRef.current = onClose;
  fallbackRef.current = fallbackFocusId;
  initialRef.current = initialFocusRef;

  const [host] = useState(() => {
    const el = document.createElement("div");
    el.setAttribute("data-modal-host", "");
    return el;
  });

  // Mount the portal host, hide the rest of the page, lock scroll, move focus in.
  useLayoutEffect(() => {
    openerRef.current = document.activeElement;
    document.body.appendChild(host);

    const touched: Array<{ el: Element; had: boolean }> = [];
    for (const child of Array.from(document.body.children)) {
      if (child === host || child.tagName === "SCRIPT") continue;
      touched.push({ el: child, had: child.hasAttribute("inert") });
      child.setAttribute("inert", "");
    }
    lockScroll();

    const dialog = dialogRef.current;
    const target =
      initialRef.current?.current ?? (dialog ? focusablesIn(dialog)[0] : undefined) ?? dialog;
    target?.focus();

    return () => {
      for (const { el, had } of touched) if (!had) el.removeAttribute("inert");
      unlockScroll();
      host.remove();
      const opener = openerRef.current;
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      } else if (fallbackRef.current) {
        document.getElementById(fallbackRef.current)?.focus();
      }
    };
  }, [host]);

  // Fade in unless the user prefers reduced motion.
  useEffect(() => {
    if (reduced) {
      setShown(true);
      return;
    }
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [reduced]);

  // Esc and the Tab trap, for the topmost modal only.
  useEffect(() => {
    const me = Symbol("modal");
    stack.push(me);
    const onKeyDown = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusablesIn(dialog);
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && dialog.contains(active);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const i = stack.indexOf(me);
      if (i >= 0) stack.splice(i, 1);
    };
  }, []);

  const maxRotate = textual ? 1 : 2;
  const deg = Math.max(-maxRotate, Math.min(maxRotate, rotate));
  const backdropCloses = dismissOnBackdrop ?? role === "dialog";
  const fade = reduced ? "" : `transition-opacity duration-150 ${shown ? "opacity-100" : "opacity-0"}`;
  const surface =
    panel === "paper" ? `on-paper ${widthClass} max-h-[90vh] overflow-y-auto bg-paper p-8 text-ink shadow-[0_30px_60px_rgba(0,0,0,.6)]` : "";

  return createPortal(
    <div
      className={`fixed inset-0 z-40 flex items-center justify-center bg-black/55 ${fade}`}
      onMouseDown={(e) => {
        if (backdropCloses && e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        role={role}
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`${surface} outline-none`}
        style={deg === 0 ? undefined : { transform: `rotate(${deg}deg)` }}
      >
        {children}
      </div>
    </div>,
    host,
  );
}
