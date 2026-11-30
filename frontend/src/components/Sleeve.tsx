/**
 * Empty kraft sleeve ported from shared/hybrid.tsx (`Sleeve` with `empty`).
 * Decorative: the surrounding heading and text carry the meaning. The sleeve
 * with a disk rising out of it is added with the Sleeve screen.
 */
export default function Sleeve() {
  return (
    <div aria-hidden="true" className="relative h-[250px] w-[460px] max-w-full">
      <div
        className="absolute inset-x-0 bottom-0 flex h-[170px] items-end justify-center bg-kraft pb-6 shadow-[0_24px_36px_rgba(0,0,0,.45)]"
        style={{ clipPath: "polygon(0 22%, 18% 22%, 24% 0, 76% 0, 82% 22%, 100% 22%, 100% 100%, 0 100%)" }}
      >
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink/70">Nothing in here</p>
      </div>
    </div>
  );
}
