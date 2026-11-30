import { useEffect, useState } from "react";
import { messageFor } from "../lib/errorMessages";
import { subscribeUploadNotices } from "../lib/uploadController";
import Link from "../router/Link";
import { routePaths } from "../router/routes";
import Notice from "./Notice";

interface Item {
  id: number;
  level: "alert" | "status";
  message: string;
}

const STALE_TEXT = messageFor("STALE_WRITE");
const NOT_FOUND_TEXT = messageFor("NOT_FOUND");

/**
 * Problems adding photos (a file that is too big, the wrong type, would not fit, an item limit, or a
 * step still finishing), shown beside the add controls until the creator dismisses them. The
 * stale-disk message is left to the banner so it is not announced twice. Each notice is its own live
 * region (alert, or polite status for "still finishing"), so it is announced once.
 */
export default function AddNotices({ className = "", clearKey = 0 }: { className?: string; clearKey?: number }) {
  const [items, setItems] = useState<Item[]>([]);

  // A new action or a successful Save makes earlier notices stale.
  useEffect(() => setItems([]), [clearKey]);

  useEffect(() => {
    let next = 0;
    return subscribeUploadNotices((notice) => {
      if (notice.level === "status" && !notice.shown) return;
      if (notice.message === STALE_TEXT) return;
      setItems((list) =>
        list.some((i) => i.message === notice.message)
          ? list
          : [...list, { id: (next += 1), level: notice.level, message: notice.message }],
      );
    });
  }, []);

  if (items.length === 0) return null;
  return (
    <div className={`flex flex-col gap-2 ${className}`.trim()}>
      {items.map((item) => (
        <Notice
          key={item.id}
          level={item.level}
          onDismiss={() => setItems((list) => list.filter((i) => i.id !== item.id))}
          action={
            item.message === NOT_FOUND_TEXT ? (
              <Link to={routePaths.disks()} className="min-h-8 shrink-0 px-1 font-mono text-xs uppercase tracking-widest underline underline-offset-4">
                Back to My Disks
              </Link>
            ) : undefined
          }
        >
          {item.message}
        </Notice>
      ))}
    </div>
  );
}
