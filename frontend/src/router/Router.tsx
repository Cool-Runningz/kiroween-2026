import { lazy, Suspense, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import LiveRegion from "../components/LiveRegion";
import Screen, { MAIN_ID, ShellContext } from "../components/Screen";
import { messageFor } from "../lib/errorMessages";
import Desk from "../screens/Desk";
import DiskEditor from "../screens/DiskEditor";
import Landing from "../screens/Landing";
import MyDisks from "../screens/MyDisks";
import { getPreview } from "../api/sharing";
import RecipientFlow, { type PreviewSource } from "../screens/RecipientFlow";
import { useStore } from "../store";
import Link from "./Link";
import { hasNavigatedYet, navigate, usePathname } from "./navigation";
import { matchRoute, routeNeedsToken, routePaths, screenTitles } from "./routes";
import { clearUnauthorized, useUnauthorized } from "./unauthorized";

const buttonClass =
  "inline-block bg-mustard px-4 py-2 font-display text-ink shadow-[3px_3px_0_var(--color-ink)]";

// Only referenced under import.meta.env.DEV, so the dev page is dropped from production builds.
const DevPage = import.meta.env.DEV ? lazy(() => import("../dev/DevPage")) : null;
const DEV_PATH = "/dev";

function NotFound() {
  return (
    <Screen title={screenTitles.notFound}>
      <p className="mt-4">
        <Link to={routePaths.landing()} className="underline">
          Back to the start
        </Link>
      </p>
    </Screen>
  );
}

function UnauthorizedAlert() {
  const forget = useStore((s) => s.forget);
  const back = () => {
    forget();
    clearUnauthorized();
    navigate(routePaths.landing());
  };
  return (
    <div role="alert" className="on-paper mt-4 max-w-prose bg-paper p-4 text-ink shadow-[3px_3px_0_var(--color-ink)]">
      <p>{messageFor("UNAUTHORIZED")}</p>
      <p className="mt-3">
        <button type="button" onClick={back} className={buttonClass}>
          Back to the start
        </button>
      </p>
    </div>
  );
}

/**
 * `/disks/:diskId/preview`: the recipient screens with the creator-authenticated preview source.
 * The Management_Token is read from the creator store when the request is made. It is not copied
 * into the recipient store and never appears in a URL.
 */
function PreviewRoute({ diskId }: { diskId: string }) {
  const [preview] = useState<PreviewSource>(() => ({
    kind: "preview",
    diskId,
    load: () => getPreview(diskId, useStore.getState().managementToken ?? ""),
  }));
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  return <RecipientFlow preview={preview} />;
}

/** Keeps recipient pages out of search indexes while the flow is mounted. */
function SharedRoute() {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  return <RecipientFlow />;
}

function renderRoute(pathname: string, hasToken: boolean): ReactNode {
  if (import.meta.env.DEV && DevPage && pathname === DEV_PATH) {
    return (
      <Suspense fallback={null}>
        <DevPage />
      </Suspense>
    );
  }
  const route = matchRoute(pathname);
  if (routeNeedsToken(route.name) && !hasToken) {
    return (
      <Landing notice="To see your disks, open your private link, or start a new disk. This browser doesn't have access to any yet." />
    );
  }
  switch (route.name) {
    case "landing":
      return <Landing />;
    case "disks":
      return <MyDisks />;
    case "diskNew":
      return <DiskEditor />;
    case "diskEdit":
      return <DiskEditor diskId={route.params.diskId} />;
    case "disk":
      return <Desk diskId={route.params.diskId!} />;
    case "diskPreview":
      return <PreviewRoute diskId={route.params.diskId!} />;
    case "shared":
      return <SharedRoute />;
    default:
      return <NotFound />;
  }
}

export default function Router() {
  const pathname = usePathname();
  const hasToken = useStore((s) => s.managementToken !== null);
  const unauthorized = useUnauthorized();
  const [announcement, setAnnouncement] = useState("");

  // A new screen clears the old screen's 401 alert.
  useEffect(() => {
    clearUnauthorized();
  }, [pathname]);

  // Politely announce the new screen after in-app navigation (not the first load).
  useEffect(() => {
    if (!hasNavigatedYet()) return;
    const name = import.meta.env.DEV && pathname === DEV_PATH ? "Dev test page" : screenTitles[matchRoute(pathname).name];
    setAnnouncement(`${name} page`);
  }, [pathname]);

  const banner = useMemo(() => (unauthorized ? <UnauthorizedAlert /> : null), [unauthorized]);

  const skip = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    document.getElementById(MAIN_ID)?.focus();
  };

  return (
    <ShellContext.Provider value={{ banner }}>
      <a
        href={`#${MAIN_ID}`}
        onClick={skip}
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-paper focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>
      <LiveRegion message={announcement} />
      {/* Keyed by path so each screen mounts fresh and moves focus to its h1. */}
      <div key={pathname}>{renderRoute(pathname, hasToken)}</div>
    </ShellContext.Provider>
  );
}
