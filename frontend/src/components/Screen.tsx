import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from "react";
import { hasNavigatedYet } from "../router/navigation";

/** Things the shell injects into whichever screen is showing (for example the 401 alert). */
export const ShellContext = createContext<{ banner: ReactNode }>({ banner: null });

const HeadingRefContext = createContext<RefObject<HTMLHeadingElement | null> | null>(null);

export const MAIN_ID = "main-content";
export const APP_NAME = "Floppygram";

interface ScreenProps {
  /** Screen name: used in the document title and the navigation announcement. */
  title: string;
  /** Text of the single h1. Defaults to `title`. */
  heading?: string;
  children?: ReactNode;
  /** Classes for the `main` element. Defaults to the plain felt page. */
  className?: string;
  /** The screen places its own h1 with `<ScreenHeading>` (exactly once) for a custom layout. */
  customHeading?: boolean;
}

const HEADING_CLASS = "font-display text-3xl";

/** The screen's one h1. Receives focus after in-app navigation. Use only inside `<Screen customHeading>`. */
export function ScreenHeading({ children, className = HEADING_CLASS }: { children: ReactNode; className?: string }) {
  const ref = useContext(HeadingRefContext);
  return (
    <h1 ref={ref} tabIndex={-1} className={className}>
      {children}
    </h1>
  );
}

/**
 * Shared layout for every screen: one `main` landmark, one `h1`, a document title.
 * After an in-app navigation (not the first page load) focus moves to the h1.
 */
export default function Screen({ title, heading, children, className = "min-h-screen bg-felt p-6 text-paper", customHeading = false }: ScreenProps) {
  const h1 = useRef<HTMLHeadingElement>(null);
  const { banner } = useContext(ShellContext);

  useEffect(() => {
    document.title = title === APP_NAME ? APP_NAME : `${title} · ${APP_NAME}`;
  }, [title]);

  useEffect(() => {
    if (hasNavigatedYet()) h1.current?.focus();
  }, []);

  return (
    <HeadingRefContext.Provider value={h1}>
      <main id={MAIN_ID} tabIndex={-1} className={className}>
        {customHeading ? null : <ScreenHeading>{heading ?? title}</ScreenHeading>}
        {banner}
        {children}
      </main>
    </HeadingRefContext.Provider>
  );
}
