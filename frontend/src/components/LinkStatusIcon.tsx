/**
 * A small chain icon for a disk's link status: joined links when the link is on, two separate
 * pieces when it is off. Decoration only; the words "Shared" and "Link off" carry the meaning.
 */
export default function LinkStatusIcon({ on, className = "" }: { on: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {on ? (
        <>
          <path d="M6.6 9.4l2.8-2.8" />
          <path d="M5.2 8.2L3.9 9.5a2.6 2.6 0 003.7 3.7l1.3-1.3" />
          <path d="M10.8 7.8l1.3-1.3a2.6 2.6 0 00-3.7-3.7L7.1 4.1" />
        </>
      ) : (
        <>
          <path d="M5.2 8.2L3.9 9.5a2.6 2.6 0 003.7 3.7l1.3-1.3" />
          <path d="M10.8 7.8l1.3-1.3a2.6 2.6 0 00-3.7-3.7L7.1 4.1" />
          <path d="M2 2l12 12" />
        </>
      )}
    </svg>
  );
}
