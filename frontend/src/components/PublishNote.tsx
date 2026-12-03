export type PublishNoteState = "scratch" | "unpublished" | "published";

const COPY: Record<PublishNoteState, { label: string; text: string }> = {
  scratch: { label: "Scratch pad", text: "Nobody can open this floppy until you publish it." },
  unpublished: { label: "Unpublished changes", text: "Recipients still see the last published version until you publish." },
  published: { label: "Published", text: "Recipients see this version." },
};

/**
 * Says in plain words where the disk stands: edits are kept on the creator's scratch pad and only
 * recipients' view changes when they publish. Real text (not decoration), so screen readers get it.
 * The top bar status line is the live region, so this note is not one.
 */
export default function PublishNote({ state, className = "" }: { state: PublishNoteState; className?: string }) {
  const { label, text } = COPY[state];
  return (
    <section aria-label="Publishing" className={`max-w-[17rem] text-paper ${className}`}>
      <p className="font-mono text-xs uppercase tracking-widest">{label}</p>
      <p className="mt-1 text-base leading-snug">{text}</p>
    </section>
  );
}
