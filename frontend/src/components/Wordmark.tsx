import Link from "../router/Link";
import { routePaths } from "../router/routes";
import { APP_NAME } from "./Screen";

/** The Floppygram wordmark. Always links to the landing page. For use on the felt desk surface. */
export default function Wordmark({ className = "" }: { className?: string }) {
  return (
    <Link
      to={routePaths.landing()}
      className={`inline-flex min-h-11 items-center font-display text-3xl font-extrabold tracking-tight text-paper hover:underline hover:decoration-mustard hover:decoration-2 hover:underline-offset-4 lg:text-4xl ${className}`}
    >
      {APP_NAME}
    </Link>
  );
}
