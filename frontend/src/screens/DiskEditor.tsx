import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { createDisk, getDisk, updateDisk, type DiskMetadataInput, type PublicDisk } from "../api/disks";
import Btn from "../components/Btn";
import Field from "../components/Field";
import FirstDiskNotice from "../components/FirstDiskNotice";
import Floppy from "../components/Floppy";
import LiveRegion from "../components/LiveRegion";
import RadioGroup, { type RadioOption } from "../components/RadioGroup";
import Screen, { ScreenHeading } from "../components/Screen";
import {
  buildColors,
  CURATED_COLORS,
  CURATED_LABEL_STYLES,
  DEFAULT_COLOR,
  DEFAULT_LABEL_STYLE,
  isGhostEdition,
  labelStyleFromBackend,
  PLASTIC_HEX,
  plasticFromColors,
  toBackendLabelStyle,
  type CuratedColor,
  type CuratedLabelStyle,
} from "../lib/diskOptions";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { validateCreatorLabel, validateDiskName } from "../lib/validation";
import Link from "../router/Link";
import { navigate } from "../router/navigation";
import { routePaths } from "../router/routes";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";

// Disk Editor frame (sBtAkRAJiUC7vLncS5dcQs), Look step only, with the Mobile Editor frame
// (tC6Gn8FPENL1nKu6RJcDyK) as the base for touch sizes. The Fill step arrives in task 15.4;
// the Send step is Phase 5. The label line is omitted (Open Decision 9).

/** Steps shown to the creator. Becomes tabs automatically once there is more than one. */
const STEPS: string[] = ["Look"];

const COLOR_LABELS: Record<CuratedColor, string> = {
  tomato: "Tomato",
  blue: "Blue",
  mustard: "Mustard",
  black: "Black",
  green: "Green",
  grape: "Grape",
};
const STYLE_LABELS: Record<CuratedLabelStyle, string> = {
  plain: "Plain",
  handwritten: "Handwritten",
  typed: "Typed",
  stickers: "Stickers",
};
const COLOR_OPTIONS: RadioOption<CuratedColor>[] = CURATED_COLORS.map((c) => ({
  value: c,
  label: COLOR_LABELS[c],
  swatch: PLASTIC_HEX[c],
}));
const STYLE_OPTIONS: RadioOption<CuratedLabelStyle>[] = CURATED_LABEL_STYLES.map((s) => ({
  value: s,
  label: STYLE_LABELS[s],
}));

interface Values {
  name: string;
  creatorLabel: string;
  color: CuratedColor;
  style: CuratedLabelStyle;
  ghost: boolean;
}

const BLANK: Values = {
  name: "",
  creatorLabel: "",
  color: DEFAULT_COLOR,
  style: DEFAULT_LABEL_STYLE,
  ghost: false,
};

function valuesOf(disk: PublicDisk): Values {
  return {
    name: disk.name,
    creatorLabel: disk.creatorLabel,
    color: plasticFromColors(disk.colors),
    style: labelStyleFromBackend(disk.labelStyle),
    ghost: isGhostEdition(disk.colors),
  };
}

function sameValues(a: Values, b: Values): boolean {
  return (
    a.name === b.name &&
    a.creatorLabel === b.creatorLabel &&
    a.color === b.color &&
    a.style === b.style &&
    a.ghost === b.ghost
  );
}

function errorCodeOf(error: unknown): string {
  return error instanceof ApiError ? error.code : NETWORK_ERROR;
}

const mono = "font-mono text-xs uppercase tracking-widest";

export default function DiskEditor({ diskId: initialDiskId }: { diskId?: string }) {
  const token = useStore((s) => s.managementToken);
  const setToken = useStore((s) => s.setToken);

  const diskId = initialDiskId;
  const [values, setValues] = useState<Values>(BLANK);
  /** What the Backend last confirmed, to tell "Saved" from "Not saved yet" after edits. */
  const [confirmed, setConfirmed] = useState<Values | null>(null);
  const [savedAt, setSavedAt] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(initialDiskId !== undefined);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; creatorLabel?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [step, setStep] = useState(STEPS[0]);
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  /** Set after the first createDisk issued a token: show the notice before the Sleeve. */
  const [noticeDiskId, setNoticeDiskId] = useState<string | null>(null);

  const editing = diskId !== undefined;

  // Load an existing disk.
  useEffect(() => {
    if (initialDiskId === undefined || !token) return;
    let cancelled = false;
    setLoading(true);
    setAnnouncement("Loading your disk");
    getDisk(initialDiskId, token)
      .then((disk) => {
        if (cancelled) return;
        const loaded = valuesOf(disk);
        setValues(loaded);
        setConfirmed(loaded);
        setSavedAt(disk.savedAt);
        setAnnouncement("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setAnnouncement("");
        if (!handleUnauthorized(error)) setFormError(errorCodeOf(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialDiskId, token]);

  // Move focus to the first field with an error after a failed submit.
  useEffect(() => {
    if (focusTick > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusTick]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (key === "name" || key === "creatorLabel") setFieldErrors((e) => ({ ...e, [key]: undefined }));
  };

  const dirty = confirmed === null || !sameValues(values, confirmed);
  const status = savedAt && !dirty ? "Saved" : "Not saved yet";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || loading) return;
    setFormError(null);

    const nameCheck = validateDiskName(values.name);
    const labelCheck = validateCreatorLabel(values.creatorLabel);
    const errors = {
      name: nameCheck.ok ? undefined : nameCheck.message,
      creatorLabel: labelCheck.ok ? undefined : labelCheck.message,
    };
    setFieldErrors(errors);
    if (errors.name || errors.creatorLabel) {
      setFocusTick((n) => n + 1);
      return;
    }

    const input: DiskMetadataInput = {
      name: values.name.trim(),
      creatorLabel: values.creatorLabel.trim(),
      colors: buildColors(values.color, values.ghost),
      labelStyle: toBackendLabelStyle(values.style),
    };

    setSubmitting(true);
    setAnnouncement(editing ? "Updating the disk" : "Creating the disk");
    try {
      let disk: PublicDisk;
      if (diskId !== undefined && token) {
        disk = await updateDisk(diskId, input, token);
        setAnnouncement("Look updated. Name and look changes reach recipients after you Save the disk.");
      } else {
        // The first createDisk returns a management token once. Keep it in the store only.
        const created = await createDisk(input, token ?? undefined);
        const { managementToken: issued, ...rest } = created;
        disk = rest;
        if (issued) {
          setToken(issued, false);
          setNoticeDiskId(disk.diskId);
          setAnnouncement("");
        } else {
          navigate(routePaths.disk(disk.diskId));
          return;
        }
      }
      setConfirmed(valuesOf(disk));
      setSavedAt(disk.savedAt);
    } catch (error) {
      setAnnouncement("");
      if (!handleUnauthorized(error)) setFormError(errorCodeOf(error));
    } finally {
      setSubmitting(false);
    }
  };

  const limitReached = formError === "DISK_LIMIT_REACHED";
  const busy = submitting || loading;

  return (
    <Screen
      title={editing ? "Edit disk" : "New disk"}
      customHeading
      className="grid min-h-screen w-full text-ink lg:grid-cols-[1fr_520px]"
    >
      <LiveRegion message={announcement} />

      {/* The bench: the disk stays in view while you edit. */}
      <section className="desk-felt relative flex flex-col items-center px-5 pb-8 pt-6 text-paper lg:justify-center lg:px-10 lg:py-10">
        <span className="self-start font-display text-xl font-extrabold tracking-tight">Floppygram</span>
        <p aria-hidden="true" className="mt-2 self-start font-hand text-3xl text-mustard">
          this is what they will open
        </p>
        <div
          className="mt-4 lg:mt-8"
          style={{ transform: "rotate(-6deg)", filter: "drop-shadow(0 20px 20px rgba(0,0,0,.5))" }}
        >
          <Floppy
            size={470}
            className="h-auto w-40 sm:w-72 lg:w-[420px]"
            color={PLASTIC_HEX[values.color]}
            labelStyle={values.style}
            title={values.name}
            subtitle={values.creatorLabel}
            ghost={values.ghost}
          />
        </div>
        <div className="mt-8 w-full max-w-[420px] bg-paper p-4 text-ink shadow-lg">
          <p className={mono}>
            <span className="font-bold">{status}</span>
          </p>
          <p className="mt-2 text-sm">
            Changes to the name and look reach recipients only after you Save the disk.
          </p>
        </div>
      </section>

      {/* The paper panel. No overflow clipping: the page scrolls. */}
      <div className="flex flex-col bg-paper">
        {STEPS.length > 1 ? (
          <div role="tablist" aria-label="Steps" className="flex border-b-2 border-ink font-display text-xl font-extrabold">
            {STEPS.map((s, i) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={s === step}
                onClick={() => setStep(s)}
                className={`min-h-11 flex-1 border-r-2 border-ink px-3 py-3 last:border-r-0 ${s === step ? "bg-ink text-paper" : ""}`}
              >
                <span className="mr-2 font-mono text-sm font-normal">0{i + 1}</span>
                {s}
              </button>
            ))}
          </div>
        ) : (
          <ol aria-label="Steps" className="flex border-b-2 border-ink font-display text-xl font-extrabold">
            {STEPS.map((s, i) => (
              <li key={s} aria-current="step" className="flex-1 bg-ink px-5 py-4 text-paper">
                <span className="mr-2 font-mono text-sm font-normal">0{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        )}

        {noticeDiskId !== null ? (
          <FirstDiskNotice onContinue={() => navigate(routePaths.disk(noticeDiskId))} />
        ) : (
        <form ref={formRef} onSubmit={submit} noValidate className="flex-1 space-y-6 p-5 lg:p-8">
          <ScreenHeading className="font-display text-xl font-extrabold">{editing ? "Edit disk" : "New disk"}</ScreenHeading>
          <h2 className="font-display text-4xl font-extrabold leading-none tracking-tight lg:text-5xl">Dress the disk.</h2>

          {formError && !limitReached && (
            <div role="alert" className="border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
              {messageFor(formError)}
            </div>
          )}
          {limitReached && (
            <div role="alert" className="border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
              <p>{messageFor("DISK_LIMIT_REACHED")}</p>
              <p className="mt-2">
                <Link to={routePaths.disks()} className="inline-flex min-h-11 items-center underline underline-offset-4">
                  Go to My Disks
                </Link>
              </p>
            </div>
          )}

          <Field
            label="Disk name"
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            error={fieldErrors.name}
            hint="1 to 50 characters"
            autoComplete="off"
            disabled={loading}
            required
          />
          <Field
            label="From"
            value={values.creatorLabel}
            onChange={(e) => set("creatorLabel", e.target.value)}
            error={fieldErrors.creatorLabel}
            hint="Optional, up to 50 characters"
            autoComplete="off"
            disabled={loading}
          />

          <RadioGroup
            label="Plastic color"
            options={COLOR_OPTIONS}
            value={values.color}
            onChange={(c) => set("color", c)}
          />
          <RadioGroup
            label="Label style"
            options={STYLE_OPTIONS}
            value={values.style}
            onChange={(s) => set("style", s)}
          />

          <label className={`flex min-h-11 items-center gap-3 ${mono}`}>
            <input
              type="checkbox"
              checked={values.ghost}
              onChange={(e) => set("ghost", e.target.checked)}
              className="h-6 w-6 accent-[#2b2118]"
            />
            <span aria-hidden="true">👻</span>
            Ghost Edition sticker
          </label>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t-2 border-ink pt-5">
            <Link to={routePaths.disks()} className={`inline-flex min-h-11 items-center underline underline-offset-4 ${mono}`}>
              ← My disks
            </Link>
            <Btn type="submit" variant="primary" disabled={busy} className="min-h-11">
              {submitting ? "Working…" : editing ? "Update look" : "Create disk"}
            </Btn>
          </div>
        </form>
        )}
      </div>
    </Screen>
  );
}
