import Btn from "../components/Btn";
import Crt from "../components/Crt";
import Floppy from "../components/Floppy";
import Polaroid from "../components/Polaroid";
import Screen, { APP_NAME, ScreenHeading } from "../components/Screen";
import Sticky from "../components/Sticky";
import Wordmark from "../components/Wordmark";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";
import Link from "../router/Link";
import { routePaths } from "../router/routes";
import { useStore } from "../store";

const HAND = "Caveat, cursive";
const STEPS = [
  { title: "Fill it", body: "Add photos, a letter and a few links.", rotate: -2 },
  { title: "Label it", body: "Pick a color and write the label.", rotate: 1.5 },
  { title: "Hand it over", body: "Send one private link.", rotate: -1 },
];

/** Static stand-ins for the frame's sample photos. No network requests. */
function DockArt() {
  return (
    <svg viewBox="0 0 160 120" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
      <rect width="160" height="120" fill="#f1d9b0" />
      <circle cx="118" cy="36" r="14" fill="#f6ecd9" />
      <rect y="62" width="160" height="58" fill="#7fa3a8" />
      <rect x="20" y="70" width="140" height="8" fill="#8a6a45" />
      <rect x="28" y="78" width="6" height="30" fill="#6b4f32" />
      <rect x="70" y="78" width="6" height="30" fill="#6b4f32" />
    </svg>
  );
}

function PancakesArt() {
  return (
    <svg viewBox="0 0 160 120" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
      <rect width="160" height="120" fill="#e9d2a2" />
      <ellipse cx="80" cy="84" rx="52" ry="14" fill="#f6ecd9" />
      <ellipse cx="80" cy="74" rx="40" ry="10" fill="#b9793a" />
      <ellipse cx="80" cy="66" rx="38" ry="10" fill="#c98a45" />
      <ellipse cx="80" cy="58" rx="34" ry="9" fill="#a8672d" />
      <rect x="72" y="50" width="16" height="6" fill="#f7e27a" />
    </svg>
  );
}

export default function Landing({ notice }: { notice?: string }) {
  const reduced = usePrefersReducedMotion();
  // Boolean only: the token itself never reaches this component.
  const hasDisks = useStore((s) => s.managementToken !== null);
  return (
    <Screen
      title={APP_NAME}
      customHeading
      className="desk-felt relative flex min-h-screen w-full flex-col overflow-hidden text-paper lg:flex-row"
    >
      <header className="relative z-20 flex items-center justify-between px-6 py-7 lg:absolute lg:inset-x-0 lg:top-0 lg:px-12">
        <Wordmark />
        {hasDisks && (
          <nav aria-label="Main">
            <Link
              to={routePaths.disks()}
              className="inline-flex min-h-11 items-center bg-paper px-3 font-mono text-xs font-semibold uppercase tracking-widest text-ink motion-safe:transition hover:bg-mustard"
            >
              My floppies
            </Link>
          </nav>
        )}
      </header>

      <section className="relative z-10 flex flex-col justify-center px-6 pb-12 pt-6 lg:w-[52%] lg:pl-16 lg:pb-12 lg:pr-4 lg:pt-24">
        {notice && (
          <p className="mb-6 max-w-md bg-paper p-4 text-ink shadow-[3px_3px_0_var(--color-ink)]">{notice}</p>
        )}
        <p className="mb-4 font-hand text-4xl text-mustard" style={{ transform: "rotate(-2deg)" }}>
          a little gift, saved to disk
        </p>
        <ScreenHeading className="font-display text-6xl font-extrabold leading-[0.88] tracking-[-0.035em] lg:text-[88px]">
          Give someone a floppy.
        </ScreenHeading>
        <p className="mt-8 max-w-md text-xl leading-snug text-paper/90">
          Fill a floppy with photos, a letter and a few links. Send one private link. They slide it in and open it like a present.
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-6">
          <Btn to={routePaths.diskNew()} className="!px-9 !py-4 !text-sm">
            Make a floppy disk
          </Btn>
          <span className="font-hand text-3xl text-paper/85">no account required</span>
        </div>
        <ol aria-label="How it works" className="mt-14 flex flex-wrap gap-x-5 gap-y-6">
          {STEPS.map((step, i) => (
            <li
              key={step.title}
              className="w-40 border-t-[6px] border-tomato bg-paper px-4 pb-4 pt-3 text-ink shadow-[4px_4px_0_rgba(0,0,0,.35)]"
              style={{ transform: `rotate(${step.rotate}deg)` }}
            >
              <b className="block font-display text-5xl font-extrabold leading-none">0{i + 1}</b>
              <span className="mt-2 block font-display text-xl font-extrabold leading-tight">{step.title}</span>
              <span className="mt-1 block text-sm leading-snug text-ink/80">{step.body}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* Decoration only: the desk collage is hidden from assistive tech and on small screens. */}
      <section className="relative hidden flex-1 lg:block" aria-hidden="true">
        <Polaroid art={<DockArt />} caption="The dock, 6:40am" width={210} rotate={-8} className="absolute" style={{ left: 40, top: 90 }} />
        <Polaroid art={<PancakesArt />} caption="Burnt, but ours" width={190} rotate={7} className="absolute" style={{ left: 330, top: 120 }} />
        <div className="absolute left-[50px] top-[300px]" style={{ transform: "rotate(-10deg)", filter: "drop-shadow(0 18px 22px rgba(0,0,0,.5))" }}>
          <Floppy size={340} color="#d8452a" font={HAND} title="SUMMER_90" subtitle="for Maya" />
        </div>
        <Crt width={250} diskName="SUMMER_90" className="absolute bottom-16 right-8">
          <p className="glow text-[20px] leading-[1.1]">
            A:\SUMMER_90
            <br />
            <span className="text-phos-dim">8 ITEMS</span>
            <br />
            DISK READY<span className={reduced ? undefined : "blink"}>█</span>
          </p>
        </Crt>
        <Sticky rotate={5} width={190} className="absolute right-12 top-24">
          open the photos last ♥
        </Sticky>
      </section>
    </Screen>
  );
}
